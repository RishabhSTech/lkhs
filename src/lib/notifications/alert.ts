import type { NotificationSeverity, NotificationType } from "@prisma/client";
import { db } from "@/lib/db";
import { getNotificationProvider } from "@/lib/notifications/provider";
import { sendPushToTeam } from "@/lib/notifications/push";
import { absoluteUrl } from "@/lib/seo/site";
import { renderTeamAlertHtml } from "@/lib/notifications/templates";
import { formatAlertForWhatsApp, whatsappAlertTypes } from "@/lib/whatsapp/alert-format";
import { sendToWhatsAppTeam } from "@/lib/whatsapp/team";

export type TeamAlert = {
  type: NotificationType;
  title: string;
  body: string;
  severity?: NotificationSeverity;
  link?: string;
  /** Email subject override. Defaults to "New inquiry: <title>", which only
   * suits inquiries - booking alerts pass their own. */
  emailSubject?: string;
  /** Extra lines (dates, total, guest contact...) shown in the team email
   * only. The in-app notification and push keep the short `body`. */
  details?: string[];
  /** Leave this team member out of the WhatsApp copy - used when they
   * caused the alert from WhatsApp themselves and already got a reply. */
  skipWhatsAppUserId?: string;
};

/**
 * The one place a new inquiry (any channel - website, chat, or a manually
 * logged OTA message) becomes something a human actually notices: it writes
 * the in-app notification, pushes to every subscribed browser, emails a
 * backup address and, for booking alerts, messages the team on WhatsApp -
 * all fire immediately, none of them depend on someone having the admin
 * panel open.
 */
export async function alertTeam(alert: TeamAlert) {
  const notification = await db.notification.create({
    data: {
      type: alert.type,
      title: alert.title,
      body: alert.body,
      severity: alert.severity ?? "INFO",
      link: alert.link,
    },
  });

  const teamEmail = process.env.TEAM_ALERT_EMAIL;
  const emailBody = [alert.body, ...(alert.details ?? [])].join("\n");

  await Promise.all([
    sendPushToTeam({ title: alert.title, body: alert.body, link: alert.link, tag: notification.id }),
    teamEmail
      ? getNotificationProvider().send({
          channel: "EMAIL",
          to: teamEmail,
          subject: alert.emailSubject ?? `New inquiry: ${alert.title}`,
          body: `${emailBody}${alert.link ? `\n\nOpen: ${absoluteUrl(alert.link)}` : ""}`,
          html: renderTeamAlertHtml({
            title: alert.title,
            body: emailBody,
            severity: alert.severity ?? "INFO",
            link: alert.link,
          }),
        })
      : Promise.resolve(),
    whatsappAlertTypes().has(alert.type)
      ? sendToWhatsAppTeam(
          formatAlertForWhatsApp({
            title: alert.title,
            body: alert.body,
            details: alert.details,
            absoluteLink: alert.link ? absoluteUrl(alert.link) : undefined,
          }),
          { excludeUserId: alert.skipWhatsAppUserId },
        ).catch((error) => console.error("[whatsapp] team alert failed", error))
      : Promise.resolve(),
  ]);

  return notification;
}
