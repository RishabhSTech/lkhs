import { parseISODate } from "@/lib/dates";

/** "The Gather Villa | 3BHK | w Private Terrace" -> "The Gather Villa", "LKS · Wow Villa 4BHK | ..." -> "Wow Villa 4BHK". */
export function shortHomeName(name: string): string {
  const first = name.split("|")[0].trim();
  return first.replace(/^LKS\s*[·\-:]\s*/i, "").trim() || name;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dayLabel(iso: string, withWeekday = false) {
  const d = parseISODate(iso);
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return withWeekday ? `${DAYS[d.getUTCDay()]} ${base}` : base;
}

export type DigestStay = { home: string; guest: string; code: string; source: string; nights: number; idsMissing?: number };

export type DigestData = {
  today: string;
  checkIns: DigestStay[];
  checkOuts: DigestStay[];
  /** Home name -> booked nights (YYYY-MM-DD) in the next 7 days. */
  bookedNights: { home: string; nights: string[] }[];
};

export function formatDailyDigest(data: DigestData): string {
  const lines = [`*Lime Kraft plan for ${dayLabel(data.today, true)}*`, ""];

  lines.push(data.checkIns.length ? "Check-ins today (from 2 PM):" : "No check-ins today.");
  for (const s of data.checkIns) {
    lines.push(
      `- ${s.home}: ${s.guest} (${s.code}, ${s.source}), ${s.nights} ${s.nights === 1 ? "night" : "nights"}${
        s.idsMissing ? `, ID missing for ${s.idsMissing}` : ""
      }`,
    );
  }
  lines.push("");
  lines.push(data.checkOuts.length ? "Check-outs today:" : "No check-outs today.");
  for (const s of data.checkOuts) lines.push(`- ${s.home}: ${s.guest} (${s.code})`);

  lines.push("", "Booked nights, next 7 days:");
  for (const h of data.bookedNights) {
    lines.push(`- ${h.home}: ${h.nights.length ? h.nights.map((n) => dayLabel(n)).join(", ") : "all free"}`);
  }
  lines.push("", "Reply here to ask about any booking or to add one.");
  return lines.join("\n");
}

