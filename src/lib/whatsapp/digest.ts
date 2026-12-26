import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { stayBalance } from "@/lib/booking/balance";
import { operatingProperty } from "@/lib/property/back-office";
import { indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { getWhatsAppTeam, sendToTeamMember, sendToWhatsAppTeam, type WhatsAppTeamMember } from "@/lib/whatsapp/team";
import {
  digestRecipients,
  formatDailyDigest,
  formatMorningSummary,
  shortHomeName,
  type DigestData,
  type DigestStay,
  type MorningData,
} from "@/lib/whatsapp/digest-format";

const SOURCE_LABELS: Record<string, string> = {
  DIRECT: "Direct",
  AIRBNB: "Airbnb",
  BOOKING_COM: "Booking.com",
  AGODA: "Agoda",
  OTHER: "Other",
};

export async function buildDailyDigest(dayIso: string): Promise<DigestData> {
  const day = parseISODate(dayIso);
  const live = { in: ["PENDING", "CONFIRMED", "COMPLETED"] as ("PENDING" | "CONFIRMED" | "COMPLETED")[] };
  const select = {
    code: true,
    nights: true,
    source: true,
    adults: true,
    children: true,
    total: true,
    advancePaid: true,
    guest: { select: { name: true } },
    property: { select: { name: true, checkOutBy: true } },
    reservationGuests: { select: { idNumber: true, idDocumentKey: true } },
  } as const;

  const inOperation = { property: operatingProperty };
  const [arriving, leaving] = await Promise.all([
    db.reservation.findMany({ where: { checkIn: day, status: live, ...inOperation }, select, orderBy: { code: "asc" } }),
    db.reservation.findMany({ where: { checkOut: day, status: live, ...inOperation }, select, orderBy: { code: "asc" } }),
  ]);

  const toStay = (r: (typeof arriving)[number], withMoney: boolean): DigestStay => ({
    home: shortHomeName(r.property.name),
    guest: r.guest.name,
    code: r.code,
    source: SOURCE_LABELS[r.source] ?? r.source,
    nights: r.nights,
    guests: r.adults + r.children,
    idsMissing: r.reservationGuests.filter((g) => !g.idNumber && !g.idDocumentKey).length,
    balance: withMoney ? stayBalance(r) : undefined,
    checkOutBy: r.property.checkOutBy,
  });

  return {
    day: dayIso,
    checkIns: arriving.map((r) => toStay(r, true)),
    checkOuts: leaving.map((r) => toStay(r, false)),
  };
}

/** The 9 PM message: tomorrow's check-ins (with money to collect) and check-outs. Run by the worker. */
export async function sendDailyDigest() {
  const tomorrow = toISODate(addDays(parseISODate(indiaToday()), 1));
  const text = formatDailyDigest(await buildDailyDigest(tomorrow));
  const to = digestRecipients();
  if (!to) {
    await sendToWhatsAppTeam(text);
    return;
  }
  const members = await getDigestMembers();
  for (const member of members) {
    await sendToTeamMember(member, text).catch((error) => console.error("[whatsapp] digest send failed", error));
  }
}

/**
 * The team members named in WHATSAPP_DIGEST_TO (the 9 PM plan's people),
 * or the whole WhatsApp team when it's empty. Guest messages go to them too.
 */
export async function getDigestMembers(): Promise<WhatsAppTeamMember[]> {
  const team = await getWhatsAppTeam();
  const to = digestRecipients();
  if (!to) return team;
  const members = team.filter((m) => to.emails.includes(m.email) || to.phones.includes(m.phone));
  const missing = to.emails.length + to.phones.length - members.length;
  if (missing > 0) {
    console.warn(`[whatsapp] ${missing} of WHATSAPP_DIGEST_TO is not a team member with a phone, skipped`);
  }
  return members;
}

/** Today's arrivals (with money to collect), guests staying on, and check-outs. */
export async function buildMorningSummary(dayIso: string): Promise<MorningData> {
  const plan = await buildDailyDigest(dayIso);
  const day = parseISODate(dayIso);
  const stayingOn = await db.reservation.findMany({
    where: {
      checkIn: { lt: day },
      checkOut: { gt: day },
      status: { in: ["PENDING", "CONFIRMED", "COMPLETED"] },
      property: operatingProperty,
    },
    select: { code: true, nights: true, checkIn: true, checkOut: true, guest: { select: { name: true } }, property: { select: { name: true } } },
    orderBy: { checkOut: "asc" },
  });
  const DAY_MS = 24 * 60 * 60 * 1000;
  return {
    day: dayIso,
    arriving: plan.checkIns,
    leaving: plan.checkOuts,
    staying: stayingOn.map((r) => ({
      home: shortHomeName(r.property.name),
      guest: r.guest.name,
      code: r.code,
      night: Math.round((day.getTime() - r.checkIn.getTime()) / DAY_MS) + 1,
      nights: r.nights,
      checkOut: toISODate(r.checkOut),
    })),
  };
}

/** The 9 PM plan's people plus the owners: who gets the 8 AM summary. */
export async function getSummaryMembers(): Promise<WhatsAppTeamMember[]> {
  const [planPeople, team] = await Promise.all([getDigestMembers(), getWhatsAppTeam()]);
  const out = [...planPeople];
  for (const member of team) {
    if (member.role === "SUPER_ADMIN" && !out.some((m) => m.phone === member.phone)) out.push(member);
  }
  return out;
}

/** The 8 AM message for the admins. Run by the worker. */
export async function sendMorningSummary() {
  const text = formatMorningSummary(await buildMorningSummary(indiaToday()));
  for (const member of await getSummaryMembers()) {
    await sendToTeamMember(member, text).catch((error) => console.error("[whatsapp] morning summary send failed", error));
  }
}
