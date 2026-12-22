import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { operatingProperty } from "@/lib/property/back-office";
import { indiaToday } from "@/lib/whatsapp/assistant-helpers";
import { sendToWhatsAppTeam } from "@/lib/whatsapp/team";
import { formatDailyDigest, shortHomeName, type DigestData, type DigestStay } from "@/lib/whatsapp/digest-format";

const SOURCE_LABELS: Record<string, string> = {
  DIRECT: "Direct",
  AIRBNB: "Airbnb",
  BOOKING_COM: "Booking.com",
  AGODA: "Agoda",
  OTHER: "Other",
};

export async function buildDailyDigest(todayIso = indiaToday()): Promise<DigestData> {
  const today = parseISODate(todayIso);
  const weekEnd = addDays(today, 7);
  const live = { in: ["PENDING", "CONFIRMED", "COMPLETED"] as ("PENDING" | "CONFIRMED" | "COMPLETED")[] };
  const select = {
    code: true,
    nights: true,
    source: true,
    guest: { select: { name: true } },
    property: { select: { name: true } },
    reservationGuests: { select: { idNumber: true } },
  } as const;

  const [arriving, leaving, homes, nights] = await Promise.all([
    db.reservation.findMany({ where: { checkIn: today, status: live }, select, orderBy: { code: "asc" } }),
    db.reservation.findMany({ where: { checkOut: today, status: live }, select, orderBy: { code: "asc" } }),
    db.property.findMany({ where: { ...operatingProperty, status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.inventoryNight.findMany({
      where: { date: { gte: today, lt: weekEnd }, reservationId: { not: null } },
      select: { date: true, unit: { select: { propertyId: true } } },
      orderBy: { date: "asc" },
    }),
  ]);

  const toStay = (r: (typeof arriving)[number]): DigestStay => ({
    home: shortHomeName(r.property.name),
    guest: r.guest.name,
    code: r.code,
    source: SOURCE_LABELS[r.source] ?? r.source,
    nights: r.nights,
    idsMissing: r.reservationGuests.filter((g) => !g.idNumber).length,
  });

  return {
    today: todayIso,
    checkIns: arriving.map(toStay),
    checkOuts: leaving.map(toStay),
    bookedNights: homes.map((h) => ({
      home: shortHomeName(h.name),
      nights: [...new Set(nights.filter((n) => n.unit.propertyId === h.id).map((n) => toISODate(n.date)))],
    })),
  };
}

/** The 8 AM message to the team. Run by the worker; see scripts/worker.ts. */
export async function sendDailyDigest() {
  const data = await buildDailyDigest();
  await sendToWhatsAppTeam(formatDailyDigest(data));
}
