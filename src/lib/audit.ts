import { db, type DbOrTx } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";

export async function audit(
  entry: {
    action: string;
    entityType: string;
    entityId?: string | null;
    actorUserId?: string | null;
    actorType?: "user" | "system" | "webhook";
    data?: Record<string, unknown>;
  },
  tx: DbOrTx = db(),
) {
  await tx.insert(auditLogs).values({
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    actorUserId: entry.actorUserId ?? null,
    actorType: entry.actorType ?? (entry.actorUserId ? "user" : "system"),
    data: entry.data,
  });
}
