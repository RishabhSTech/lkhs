import { sendDailyDigest } from "@/lib/whatsapp/digest";

/** Runs daily at 9 PM India time: tomorrow's check-ins (with money to collect) and check-outs, on WhatsApp. */
export async function processWhatsAppDigest() {
  await sendDailyDigest();
}
