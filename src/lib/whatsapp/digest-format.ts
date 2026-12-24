import { parseISODate } from "@/lib/dates";
import { formatINR } from "@/lib/format";
import type { StayBalance } from "@/lib/booking/balance";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";

/** "The Gather Villa | 3BHK | w Private Terrace" -> "The Gather Villa", "LKS · Wow Villa 4BHK | ..." -> "Wow Villa 4BHK". */
export function shortHomeName(name: string): string {
  const first = name.split("|")[0].trim();
  return first.replace(/^LKS\s*[·\-:]\s*/i, "").trim() || name;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function dayLabel(iso: string, withWeekday = false) {
  const d = parseISODate(iso);
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return withWeekday ? `${DAYS[d.getUTCDay()]} ${base}` : base;
}

export type DigestStay = {
  home: string;
  guest: string;
  code: string;
  source: string;
  nights: number;
  guests: number;
  idsMissing?: number;
  balance?: StayBalance;
  /** The home's own check-out time as typed on the site ("10:00 am"), for check-out lines. */
  checkOutBy?: string | null;
};

export type DigestData = {
  /** The day the plan is for (tomorrow, when sent at 9 PM). */
  day: string;
  checkIns: DigestStay[];
  checkOuts: DigestStay[];
};

/** One line on money for an arriving guest: what we hold and what to take. */
export function moneyLine(b: StayBalance | undefined): string {
  if (!b) return "";
  if (b.paidOnline) return `Paid through ${b.via}, nothing to collect`;
  const parts = [
    `Total ${formatINR(b.total)}`,
    `advance ${formatINR(b.advance)}`,
    b.toCollect > 0 ? `*collect ${formatINR(b.toCollect)}*` : "fully paid",
  ];
  return `${parts.join(" · ")}${b.checkOta ? ` (check ${b.checkOta} in case it was paid online)` : ""}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One arriving booking as a short block: home in bold, then who, then money. */
function arrivalBlock(s: DigestStay, n: number): string[] {
  const lines = [
    `${n}. *${s.home}*`,
    `    👤 ${s.guest} · ${plural(s.guests, "guest", "guests")} · ${plural(s.nights, "night", "nights")}`,
    `    🔖 ${s.code} · ${s.source}`,
  ];
  if (s.idsMissing) lines.push(`    🪪 ID missing for ${s.idsMissing}`);
  const money = moneyLine(s.balance);
  if (money) lines.push(`    💰 ${money}`);
  return lines;
}

/** One leaving booking on one line. */
function departureLine(s: DigestStay, n: number): string {
  return `${n}. *${s.home}* · ${s.guest} · by ${shortTime(s.checkOutBy)} (${s.code})`;
}

function section(lines: string[], heading: string, empty: string, items: string[][]) {
  lines.push("", "━━━━━━━━━━━━", "");
  if (!items.length) {
    lines.push(empty);
    return;
  }
  lines.push(heading, "");
  items.forEach((block, i) => {
    lines.push(...block);
    if (i < items.length - 1) lines.push("");
  });
}

export function formatDailyDigest(data: DigestData): string {
  const lines = [`🌙 *Tomorrow's plan · ${dayLabel(data.day, true)}*`];

  section(lines, `🛬 *CHECK-INS (${data.checkIns.length})* · from 2 PM`, "🛬 No check-ins tomorrow.", data.checkIns.map((s, i) => arrivalBlock(s, i + 1)));

  const toCollect = data.checkIns.reduce((sum, s) => sum + (s.balance && !s.balance.paidOnline ? s.balance.toCollect : 0), 0);
  if (toCollect > 0) lines.push("", `💰 *To collect in all: ${formatINR(toCollect)}*`);

  section(lines, `🧳 *CHECK-OUTS (${data.checkOuts.length})*`, "🧳 No check-outs tomorrow.", data.checkOuts.map((s, i) => [departureLine(s, i + 1)]));

  lines.push("", "━━━━━━━━━━━━", "", "Have a good night, team! 🙌", "_Reply here to ask about a booking, add one, or record a payment._");
  return lines.join("\n");
}

/** "10:00 am" -> "10 AM", "11:30 am" -> "11:30 AM"; a missing time reads as the house default, 10 AM. */
export function shortTime(value: string | null | undefined): string {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\s*$/i.exec(value ?? "");
  if (!m) return value?.trim() || "10 AM";
  const minutes = m[2] && m[2] !== "00" ? `:${m[2]}` : "";
  return `${Number(m[1])}${minutes} ${m[3].toUpperCase()}M`;
}

export type MorningStayOn = { home: string; guest: string; code: string; night: number; nights: number; checkOut: string };

export type MorningData = {
  /** Today, the day the summary is for. */
  day: string;
  arriving: DigestStay[];
  staying: MorningStayOn[];
  leaving: DigestStay[];
};

/** The 8 AM message for the admins: who arrives, who stays on and who leaves today. */
export function formatMorningSummary(data: MorningData): string {
  const lines = [`☀️ *Good morning! Today at Lime Kraft Stays · ${dayLabel(data.day, true)}*`];

  section(lines, `🛬 *ARRIVING (${data.arriving.length})* · from 2 PM`, "🛬 Nobody arriving today.", data.arriving.map((s, i) => arrivalBlock(s, i + 1)));

  section(
    lines,
    `🛏️ *STAYING ON (${data.staying.length})*`,
    "🛏️ Nobody staying on.",
    data.staying.map((s, i) => [`${i + 1}. *${s.home}* · ${s.guest} · night ${s.night} of ${s.nights} · leaves ${dayLabel(s.checkOut)}`]),
  );

  section(lines, `🧳 *CHECKING OUT (${data.leaving.length})*`, "🧳 Nobody checking out today.", data.leaving.map((s, i) => [departureLine(s, i + 1)]));

  lines.push("", "━━━━━━━━━━━━", "", "Have a great day, team! 🙌", "_Reply here to ask about a booking or record a payment._");
  return lines.join("\n");
}

/**
 * WHATSAPP_DIGEST_TO lists who gets the evening plan: team members' site
 * login emails or WhatsApp numbers, comma-separated. Each must be a team
 * member, since only the team can talk to the assistant. Unset means the
 * whole team.
 */
export function digestRecipients(raw = process.env.WHATSAPP_DIGEST_TO): { emails: string[]; phones: string[] } | null {
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const part of (raw ?? "").split(/[,;]+/)) {
    const item = part.trim();
    if (!item) continue;
    if (item.includes("@")) {
      emails.add(item.toLowerCase());
      continue;
    }
    const phone = normalizeWhatsAppPhone(item);
    if (phone) phones.add(phone);
  }
  return emails.size || phones.size ? { emails: [...emails], phones: [...phones] } : null;
}
