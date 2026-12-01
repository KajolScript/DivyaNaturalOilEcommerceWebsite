import { assertMockAllowed, env, requireVars, type ServerEnv } from "@/lib/env";

export type EmailMessage = { to: string; subject: string; html: string; text: string; idempotencyKey: string };

export interface EmailSender {
  readonly mode: "live" | "mock";
  send(msg: EmailMessage): Promise<{ id: string }>;
}

export class EmailError extends Error {
  constructor(message: string, public retryable: boolean) {
    super(message);
    this.name = "EmailError";
  }
}

class ResendSender implements EmailSender {
  readonly mode = "live" as const;
  constructor(private readonly apiKey: string, private readonly from: string) {}
  async send(msg: EmailMessage) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": msg.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({ from: this.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) throw new EmailError(`Resend responded ${res.status}`, res.status >= 500 || res.status === 429);
    const j = (await res.json()) as { id?: string };
    return { id: j.id ?? "unknown" };
  }
}

/** Records emails in memory for tests / local development (EMAIL_MODE=mock only). */
export const sentMockEmails: EmailMessage[] = [];
class MockSender implements EmailSender {
  readonly mode = "mock" as const;
  async send(msg: EmailMessage) {
    sentMockEmails.push(msg);
    if (sentMockEmails.length > 200) sentMockEmails.shift();
    return { id: `mock_${sentMockEmails.length}` };
  }
}

export function emailSender(e: ServerEnv = env()): EmailSender {
  if (e.EMAIL_MODE === "mock") {
    assertMockAllowed(e, "Email");
    return new MockSender();
  }
  const c = requireVars(e, ["RESEND_API_KEY", "EMAIL_FROM"], "Resend email");
  return new ResendSender(c.RESEND_API_KEY, c.EMAIL_FROM);
}
