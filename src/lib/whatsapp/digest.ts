import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { stayBalance } from "@/lib/booking/balance";
import { operatingProperty } from "@/lib/property/back-office";
import { indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { getWhatsAppTeam, sendToTeamMember, sendToWhatsAppTeam, type WhatsAppTeamMember } from "@/lib/whatsapp/team";
import { digestRecipients, formatDailyDigest, shortHomeName, type DigestData, type DigestStay } from "@/lib/whatsapp/digest-format";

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
    property: { select: { name: true } },
    reservationGuests: { select: { idNumber: true } },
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
    idsMissing: r.reservationGuests.filter((g) => !g.idNumber).length,
    balance: withMoney ? stayBalance(r) : undefined,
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
