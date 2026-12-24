// No "server-only" marker: the background worker (plain Node) sends team alerts too.
import type { RoleName } from "@prisma/client";
import { db } from "@/lib/db";
import {
  flattenTemplateParam,
  getApprovedTemplateNames,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  splitForWhatsApp,
  WHATSAPP_IS_LIVE,
  type WhatsAppSendResult,
} from "@/lib/whatsapp/client";
import { maskPhone, normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { keepPendingTeamMessage, noticeHeadline, takePendingTeamMessages } from "@/lib/whatsapp/team-pending";

/**
 * Who counts as "the team" on WhatsApp: site users with one of these roles
 * and a phone number saved on their profile. They get the booking updates
 * and may talk to the team assistant; any other number is ignored.
 * Cleaners are left out for now - the first version is for the people who
 * run bookings.
 */
export const WHATSAPP_TEAM_ROLES: RoleName[] = ["SUPER_ADMIN", "ADMIN", "MANAGER"];

export type WhatsAppTeamMember = {
  id: string;
  name: string;
  role: RoleName;
  phone: string;
  email: string;
};

export async function getWhatsAppTeam(): Promise<WhatsAppTeamMember[]> {
  const users = await db.user.findMany({
    where: { role: { in: WHATSAPP_TEAM_ROLES }, phone: { not: null } },
    select: { id: true, name: true, role: true, phone: true, email: true },
    orderBy: { createdAt: "asc" },
  });
  const seen = new Set<string>();
  const team: WhatsAppTeamMember[] = [];
  for (const user of users) {
    const phone = normalizeWhatsAppPhone(user.phone);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    team.push({ id: user.id, name: user.name, role: user.role, phone, email: (user.email ?? "").toLowerCase() });
  }
  return team;
}

export async function findTeamMemberByPhone(phone: string): Promise<WhatsAppTeamMember | null> {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  const team = await getWhatsAppTeam();
  return team.find((member) => member.phone === normalized) ?? null;
}

/** Meta allows free-form text for 24 hours after the person last wrote. A small margin avoids the edge. */
const WINDOW_MS = 24 * 60 * 60 * 1000 - 10 * 60 * 1000;

export async function isCustomerServiceWindowOpen(phone: string, now = new Date()): Promise<boolean> {
  const last = await db.whatsAppMessage.findFirst({
    where: { phone, direction: "INBOUND" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return Boolean(last && now.getTime() - last.createdAt.getTime() < WINDOW_MS);
}

export function teamTemplateName() {
  return process.env.WHATSAPP_TEAM_TEMPLATE?.trim() || "lks_team_update";
}

/** The short notice with a "Show update" button, used outside the 24-hour window once Meta approves it. */
export function teamNoticeTemplateName() {
  return process.env.WHATSAPP_TEAM_NOTICE_TEMPLATE?.trim() || "lks_team_notice";
}

/** The notice template's button, as the team member taps it. */
export const SHOW_UPDATE_BUTTON = "Show update";

export function teamTemplateLanguage() {
  return process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en";
}

async function record(
  member: Pick<WhatsAppTeamMember, "id" | "phone">,
  kind: "TEXT" | "TEMPLATE",
  body: string,
  result: WhatsAppSendResult,
) {
  // Before the number is connected nothing is sent, so nothing is stored either.
  if (result.status === "LOGGED") return;
  await db.whatsAppMessage.create({
    data: {
      waMessageId: result.waMessageId ?? null,
      phone: member.phone,
      userId: member.id,
      direction: "OUTBOUND",
      kind,
      body,
      status: result.status,
      error: result.error ?? null,
    },
  });
}

/**
 * Sends one message to one team member: plain text while their 24-hour
 * window is open, otherwise the approved team template with the text folded
 * onto one line.
 */
export async function sendToTeamMember(
  member: Pick<WhatsAppTeamMember, "id" | "phone">,
  text: string,
  options: { windowOpen?: boolean; keepText?: boolean } = {},
): Promise<WhatsAppSendResult> {
  const windowOpen = options.windowOpen ?? (await isCustomerServiceWindowOpen(member.phone));
  // A message carrying what a guest wrote is sent but not kept in the log.
  const kept = (body: string) => (options.keepText === false ? "[guest message passed on, not kept]" : body);

  if (windowOpen) {
    let last: WhatsAppSendResult = { status: "LOGGED" };
    for (const part of splitForWhatsApp(text)) {
      last = await sendWhatsAppText(member.phone, part);
      await record(member, "TEXT", kept(part), last);
      if (last.status === "FAILED") break;
    }
    if (last.status === "FAILED") {
      console.error(`[whatsapp] text to ${maskPhone(member.phone)} failed: ${last.error}`);
    }
    return last;
  }

  // Outside the window: a short notice with a button, and the full message waits until it's tapped,
  // so it arrives with its line breaks. Without the notice template or Redis, the old one-line template.
  const notice = teamNoticeTemplateName();
  const approved = await getApprovedTemplateNames();
  if (approved?.has(notice) && (await keepPendingTeamMessage(member.phone, { text, keepText: options.keepText !== false }))) {
    const headline = noticeHeadline(text);
    const sent = await sendWhatsAppTemplate(member.phone, notice, teamTemplateLanguage(), [flattenTemplateParam(headline, 60)]);
    await record(member, "TEMPLATE", kept(`Notice: ${headline}`), sent);
    if (sent.status === "FAILED") {
      console.error(`[whatsapp] notice to ${maskPhone(member.phone)} failed: ${sent.error}`);
    }
    return sent;
  }

  const param = flattenTemplateParam(text);
  const result = await sendWhatsAppTemplate(member.phone, teamTemplateName(), teamTemplateLanguage(), [param]);
  await record(member, "TEMPLATE", kept(param), result);
  if (result.status === "FAILED") {
    console.error(`[whatsapp] template to ${maskPhone(member.phone)} failed: ${result.error}`);
  }
  return result;
}

/** Sends the same text to everyone on the team, one at a time so one failure can't stop the rest. */
export async function sendToWhatsAppTeam(
  text: string,
  options: { excludeUserId?: string } = {},
): Promise<void> {
  if (!WHATSAPP_IS_LIVE) {
    console.info(`[whatsapp:not-configured] would have sent the team: ${text.slice(0, 200)}`);
    return;
  }
  const team = await getWhatsAppTeam();
  for (const member of team) {
    if (member.id === options.excludeUserId) continue;
    try {
      await sendToTeamMember(member, text);
    } catch (error) {
      console.error(`[whatsapp] send to ${maskPhone(member.phone)} threw`, error);
    }
  }
}

/**
 * A team member tapping "Show update" on a notice gets every full message
 * that was waiting for them. Returns false for any other message.
 */
export async function answerShowUpdate(member: Pick<WhatsAppTeamMember, "id" | "phone">, text: string | null): Promise<boolean> {
  if (text?.trim().toLowerCase() !== SHOW_UPDATE_BUTTON.toLowerCase()) return false;
  const waiting = await takePendingTeamMessages(member.phone);
  if (!waiting.length) {
    await sendToTeamMember(member, "You're all caught up, there's nothing new waiting for you right now. 🙂", { windowOpen: true });
    return true;
  }
  for (const item of waiting) {
    await sendToTeamMember(member, item.text, { windowOpen: true, keepText: item.keepText });
  }
  return true;
}
