import { sendDailyDigest } from "@/lib/whatsapp/digest";

/** Runs daily at 8 AM India time: today's check-ins and check-outs and the week's booked nights, on WhatsApp. */
export async function processWhatsAppDigest() {
  await sendDailyDigest();
}
