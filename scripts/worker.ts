import "dotenv/config";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, type ChannelSyncJob, type ReservationExpiryJob } from "@/lib/queue";
import { processChannelSync } from "@/lib/queue/processors/channel-sync";
import { processReservationExpiry } from "@/lib/queue/processors/reservation-expiry";
import { processRecurringExpenseRollover } from "@/lib/queue/processors/recurring-expenses";
import { processMailboxPoll } from "@/lib/queue/processors/mailbox-poll";
import { processGuestJourney, processMorningSummary, processWhatsAppDigest } from "@/lib/queue/processors/whatsapp-digest";

/**
 * Consumer process for the queues defined in src/lib/queue/index.ts. The
 * Next.js app only ever enqueues - this is the process that actually does
 * the work. Run alongside the app (see docker-compose.yml's `worker`
 * service) with `npm run worker`.
 */

if (!process.env.REDIS_URL) {
  console.error("[worker] REDIS_URL is not set - nothing to consume, exiting.");
  process.exit(1);
}

const connection = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });

const channelSyncWorker = new Worker<ChannelSyncJob>(
  QUEUE_NAMES.channelSync,
  async (job) => processChannelSync(job.data),
  { connection },
);

const reservationExpiryWorker = new Worker<ReservationExpiryJob>(
  QUEUE_NAMES.reservationExpiry,
  async (job) => processReservationExpiry(job.data),
  { connection },
);

const recurringExpensesWorker = new Worker(
  QUEUE_NAMES.recurringExpenses,
  async () => processRecurringExpenseRollover(),
  { connection },
);

const mailboxPollWorker = new Worker(
  QUEUE_NAMES.mailboxPoll,
  async (job) => processMailboxPoll(job.data ?? {}),
  { connection },
);

const whatsappDigestWorker = new Worker(
  QUEUE_NAMES.whatsappDigest,
  async (job) =>
    job.name === "morning" ? processMorningSummary() : job.name === "journey" ? processGuestJourney() : processWhatsAppDigest(),
  { connection },
);

for (const worker of [
  channelSyncWorker,
  reservationExpiryWorker,
  recurringExpensesWorker,
  mailboxPollWorker,
  whatsappDigestWorker,
]) {
  worker.on("completed", (job) => {
    console.log(`[worker] ${job.queueName}#${job.id} completed`);
  });
  worker.on("failed", (job, err) => {
    console.error(`[worker] ${job?.queueName}#${job?.id} failed:`, err.message);
  });
}

/** Recurring expenses have no per-event trigger - they run on a schedule. */
const recurringExpensesQueue = new Queue(QUEUE_NAMES.recurringExpenses, { connection });
recurringExpensesQueue
  .upsertJobScheduler(
    "daily-rollover",
    { pattern: "0 2 * * *" }, // 02:00 server time, daily
    { name: "rollover" },
  )
  .catch((err) => {
    console.error("[worker] failed to schedule recurring-expense rollover:", err);
  });

/** Airbnb/Booking.com/Agoda have no messaging/reservation API for this
 * account - homestay@ inbox notification emails are polled instead. See
 * src/lib/mailbox/. */
const mailboxPollQueue = new Queue(QUEUE_NAMES.mailboxPoll, { connection });
mailboxPollQueue
  .upsertJobScheduler("mailbox-poll", { pattern: "*/5 * * * *" }, { name: "poll" })
  .catch((err) => {
    console.error("[worker] failed to schedule mailbox poll:", err);
  });

/** The team's 9 PM plan for the next day on WhatsApp. Sends nothing until WhatsApp is connected. */
const whatsappDigestQueue = new Queue(QUEUE_NAMES.whatsappDigest, { connection });
whatsappDigestQueue
  .upsertJobScheduler("daily-plan", { pattern: "0 21 * * *", tz: "Asia/Kolkata" }, { name: "digest" })
  .catch((err) => {
    console.error("[worker] failed to schedule the WhatsApp daily plan:", err);
  });
/** The admins' 8 AM summary of today's arrivals, guests staying on and check-outs. */
whatsappDigestQueue
  .upsertJobScheduler("morning-summary", { pattern: "0 8 * * *", tz: "Asia/Kolkata" }, { name: "morning" })
  .catch((err) => {
    console.error("[worker] failed to schedule the WhatsApp morning summary:", err);
  });
/** Guests' automatic WhatsApp messages (confirmation, check-in details, menu, check-out reminder). */
whatsappDigestQueue
  .upsertJobScheduler("guest-journey", { pattern: "*/15 * * * *", tz: "Asia/Kolkata" }, { name: "journey" })
  .catch((err) => {
    console.error("[worker] failed to schedule the guest WhatsApp messages:", err);
  });

console.log("[worker] listening on:", Object.values(QUEUE_NAMES).join(", "));

process.on("SIGTERM", async () => {
  await Promise.all([
    channelSyncWorker.close(),
    reservationExpiryWorker.close(),
    recurringExpensesWorker.close(),
    mailboxPollWorker.close(),
    whatsappDigestWorker.close(),
  ]);
  process.exit(0);
});
