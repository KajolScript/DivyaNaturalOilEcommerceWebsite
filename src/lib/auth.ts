import { DrizzleAdapter } from "@auth/drizzle-adapter";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { accounts, sessions, users, verificationTokens } from "@/lib/db/schema";
import { isProduction } from "@/lib/env";
import { rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation";

declare module "next-auth" {
  interface Session {
    user: { id: string; sv: number } & DefaultSession["user"];
  }
  interface User {
    sv?: number;
  }
}

// Hash compared against when the email does not exist, keeping response timing similar.
let dummyHash: string | undefined;
async function getDummyHash() {
  dummyHash ??= await bcrypt.hash("timing-equaliser-not-a-password", 12);
  return dummyHash;
}

export const { handlers, auth, signIn, signOut } = NextAuth(() => ({
  adapter: DrizzleAdapter(db(), {
    usersTable: users,
    accountsTable: accounts,
    sessionsTable: sessions,
    verificationTokensTable: verificationTokens,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any),
  // Credentials sign-in requires JWT sessions. Roles are NOT read from the token: every
  // protected request re-loads the user from the database (see lib/authz.ts).
  session: { strategy: "jwt", maxAge: 7 * 24 * 3600 },
  trustHost: true,
  useSecureCookies: isProduction(),
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = loginSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;
        try {
          await rateLimit("login", email, 10, 15 * 60);
        } catch {
          return null;
        }
        const user = await db().query.users.findFirst({ where: sql`lower(${users.email}) = ${email}` });
        const ok = await bcrypt.compare(password, user?.passwordHash ?? (await getDummyHash()));
        if (!user || !user.passwordHash || !ok || !user.isActive) return null;
        return { id: user.id, email: user.email, name: user.name, sv: user.sessionVersion };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
        token.sv = user.sv ?? 0;
      }
      return token;
    },
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.sv = typeof token.sv === "number" ? token.sv : 0;
      return session;
    },
  },
}));

