import { sendDailyDigest, sendMorningSummary } from "@/lib/whatsapp/digest";
import { runGuestJourney } from "@/lib/whatsapp/guest-journey";

/** Runs daily at 9 PM India time: tomorrow's check-ins (with money to collect) and check-outs, on WhatsApp. */
export async function processWhatsAppDigest() {
  await sendDailyDigest();
}

/** Runs daily at 8 AM India time: who arrives, stays on and leaves today, for the admins. */
export async function processMorningSummary() {
  await sendMorningSummary();
}

/** Runs every 15 minutes: the guests' automatic messages that are due. */
export async function processGuestJourney() {
  const { sent, failed } = await runGuestJourney();
  if (sent || failed) console.log(`[whatsapp] guest journey: ${sent} sent, ${failed} failed`);
}
