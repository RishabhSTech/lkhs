import { NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { guardApi } from "@/lib/auth/guards";
import { SETTINGS_ROLES } from "@/lib/auth/roles";
import { enqueueMailboxPoll } from "@/lib/queue";
import { runMailboxPoll } from "@/lib/mailbox/sync";

// A catch-up after a long outage parses many emails.
export const maxDuration = 300;

export async function POST() {
  const auth = await guardApi(SETTINGS_ROLES);
  if ("error" in auth) return auth.error;
  const { user } = auth;

  const integration = await db.mailboxIntegration.findFirst({ orderBy: { createdAt: "desc" } });
  // A broken (ERROR) mailbox may be retried by hand - that's how it gets
  // unstuck without waiting for the half-hourly retry.
  if (!integration || (integration.status !== "CONNECTED" && integration.status !== "ERROR")) {
    return NextResponse.json({ error: "Connect the mailbox before syncing." }, { status: 400 });
  }

  const job = await enqueueMailboxPoll({ force: true });

  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "MAILBOX_SYNC_REQUESTED",
      entityType: "MailboxIntegration",
      entityId: integration.id,
      summary: `${user.name} requested a manual mailbox sync`,
    },
  });

  if (!job) {
    // No background worker: check the inbox right here, after replying.
    after(() =>
      runMailboxPoll({ force: true }).catch((error) => console.error("[mailbox] sync-now failed", error)),
    );
  }

  return NextResponse.json({ queued: true });
}
