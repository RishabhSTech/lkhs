import { NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { guardApi } from "@/lib/auth/guards";
import { SETTINGS_ROLES } from "@/lib/auth/roles";
import { retrySkippedBookings, runMailboxPoll } from "@/lib/mailbox/sync";

// Re-reading a few weeks of booking emails parses each one again.
export const maxDuration = 300;

/** "Retry skipped bookings": sends Needs-review booking emails through the import again. */
export async function POST() {
  const auth = await guardApi(SETTINGS_ROLES);
  if ("error" in auth) return auth.error;
  const { user } = auth;

  const integration = await db.mailboxIntegration.findFirst({ orderBy: { createdAt: "desc" } });
  if (!integration || (integration.status !== "CONNECTED" && integration.status !== "ERROR")) {
    return NextResponse.json({ error: "Connect the mailbox first." }, { status: 400 });
  }

  const count = await retrySkippedBookings();
  if (count === 0) return NextResponse.json({ count });

  await db.auditLog.create({
    data: {
      userId: user.id,
      userName: user.name,
      action: "MAILBOX_RETRY_SKIPPED",
      entityType: "MailboxIntegration",
      entityId: integration.id,
      summary: `${user.name} sent ${count} skipped booking email${count === 1 ? "" : "s"} for a retry`,
    },
  });

  after(() =>
    runMailboxPoll({ force: true }).catch((error) => console.error("[mailbox] retry of skipped bookings failed", error)),
  );
  return NextResponse.json({ count });
}
