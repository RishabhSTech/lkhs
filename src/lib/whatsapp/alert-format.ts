import type { NotificationType } from "@prisma/client";

/**
 * Which team alerts also go out on WhatsApp. Bookings, cancellations and
 * check-out dates (NEW_BOOKING) plus the import and double-booking warnings
 * (OTA_SYNC_FAILED) by default; WHATSAPP_ALERT_TYPES (comma-separated) can
 * widen or narrow it, e.g. "NEW_BOOKING,OTA_SYNC_FAILED,OTA_MESSAGE".
 */
export const DEFAULT_WHATSAPP_ALERT_TYPES: NotificationType[] = ["NEW_BOOKING", "OTA_SYNC_FAILED"];

export function whatsappAlertTypes(raw = process.env.WHATSAPP_ALERT_TYPES): Set<string> {
  const listed = raw
    ?.split(",")
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  return new Set(listed?.length ? listed : DEFAULT_WHATSAPP_ALERT_TYPES);
}

/**
 * One alert as a WhatsApp message: the title in bold, the short body, then
 * the email's detail lines with empty values ("Email: -") left out, and a
 * link to the booking in the admin.
 */
export function formatAlertForWhatsApp(alert: {
  title: string;
  body: string;
  details?: string[];
  link?: string;
  absoluteLink?: string;
}): string {
  const details = (alert.details ?? [])
    .map((line) => line.trim())
    .filter((line) => line && !/:\s*-$/.test(line));
  return [
    `🔔 *${alert.title}*`,
    "",
    alert.body,
    ...(details.length ? ["", ...details.map((d) => `• ${d}`)] : []),
    ...(alert.absoluteLink ? ["", `🔗 ${alert.absoluteLink}`] : []),
  ].join("\n");
}

/**
 * The words of the team notice template (lks_team_notice) as submitted to
 * Meta: sent outside a team member's 24-hour window, with a "Show update"
 * button that brings the full, formatted message.
 */
export const TEAM_NOTICE_BODY =
  "🔔 Booking update for your Lime Kraft Stays property: *{{1}}*\n\nTap *Show update* below to see the full booking details.";
