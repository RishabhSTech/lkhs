import { runMailboxPoll } from "@/lib/mailbox/sync";
import type { MailboxPollJob } from "@/lib/queue";

export async function processMailboxPoll(data: MailboxPollJob = {}) {
  const summary = await runMailboxPoll({ force: data.force });
  console.log(
    `[worker] mailbox-poll: ${summary.processed} processed, ${summary.failed} failed, ${summary.skipped} already seen`,
  );
}
