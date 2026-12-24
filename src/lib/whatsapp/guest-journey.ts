// No "server-only" marker: the background worker (plain Node) runs this.
import { db } from "@/lib/db";
import { getMessageTemplates, flattenTemplateParam, sendWhatsAppTemplate } from "@/lib/whatsapp/client";
import { dayLabel, shortHomeName, shortTime } from "@/lib/whatsapp/digest-format";
import { JOURNEY_TEMPLATES, type JourneyStep } from "@/lib/whatsapp/guest-copy";
import { countTemplateBlanks, dueSteps, indiaClock, journeyParams, mapLink } from "@/lib/whatsapp/guest-journey-plan";
import { firstName } from "@/lib/whatsapp/guest-link";
import { maskPhone, normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { teamTemplateLanguage } from "@/lib/whatsapp/team";
import { parseISODate, toISODate } from "@/lib/dates";
import { operatingProperty } from "@/lib/property/back-office";

const MAX_ATTEMPTS = 3;

const CHECK_IN_PIECES = ["CHECK_IN", "LOCATION", "WIFI", "WIFI_NAME", "WIFI_PASSWORD", "HOUSE_CODE", "HOST_CONTACT", "GOOD_TO_KNOW"] as const;
type Saved = Partial<Record<(typeof CHECK_IN_PIECES)[number], string>>;

/** The home's saved pieces for the check-in message. */
async function savedPieces(propertyId: string): Promise<Saved> {
  const rows = await db.propertyGuestMessage.findMany({
    where: { propertyId, kind: { in: [...CHECK_IN_PIECES] } },
    select: { kind: true, body: true },
  });
  return Object.fromEntries(rows.map((r) => [r.kind, r.body])) as Saved;
}

/**
 * Sends each booking with a guest WhatsApp number the journey message it's
 * due for (see dueSteps). Runs every 15 minutes in the worker. A step goes
 * out once; a template Meta hasn't approved yet is skipped until it is.
 */
export async function runGuestJourney(now = new Date()): Promise<{ sent: number; failed: number }> {
  const { day, hour } = indiaClock(now);
  if (hour < 9 || hour >= 21) return { sent: 0, failed: 0 };
  const templates = await getMessageTemplates();
  if (!templates) return { sent: 0, failed: 0 };
  // Approved templates and how many blanks each takes, so a reworded template gets its values in the right places.
  const approved = new Map(
    templates
      .filter((t) => t.status === "APPROVED")
      .map((t) => [t.name, countTemplateBlanks(t.components.find((c) => c.type.toUpperCase() === "BODY")?.text)] as const),
  );

  const today = parseISODate(day);
  const bookings = await db.reservation.findMany({
    where: {
      status: "CONFIRMED",
      checkOut: { gt: today },
      guest: { phone: { not: null } },
      property: operatingProperty,
    },
    select: {
      id: true,
      code: true,
      checkIn: true,
      checkOut: true,
      adults: true,
      children: true,
      propertyId: true,
      guest: { select: { name: true, phone: true } },
      property: {
        select: { name: true, latitude: true, longitude: true, addressLine: true, city: true, checkOutBy: true, houseRules: true },
      },
    },
  });

  let sent = 0;
  let failed = 0;
  for (const b of bookings) {
    const phone = normalizeWhatsAppPhone(b.guest.phone);
    if (!phone) continue;
    const steps = dueSteps({ checkIn: toISODate(b.checkIn), checkOut: toISODate(b.checkOut), now });
    if (!steps.length) continue;
    const done = await db.guestJourneyMessage.findMany({ where: { reservationId: b.id }, select: { step: true, status: true, attempts: true } });

    for (const step of steps) {
      const prior = done.find((d) => d.step === step);
      if (prior && (prior.status === "SENT" || prior.attempts >= MAX_ATTEMPTS)) continue;
      const template = JOURNEY_TEMPLATES[step];
      if (!approved.has(template)) continue;

      const params = (await paramsFor(step, b, approved.get(template))).map((p) => flattenTemplateParam(p, 600));
      const result = await sendWhatsAppTemplate(phone, template, teamTemplateLanguage(), params);
      if (result.status === "LOGGED") continue;
      await db.guestJourneyMessage.upsert({
        where: { reservationId_step: { reservationId: b.id, step } },
        create: { reservationId: b.id, step, status: result.status, error: result.error ?? null },
        update: { status: result.status, error: result.error ?? null, attempts: { increment: 1 } },
      });
      await db.whatsAppMessage.create({
        data: {
          waMessageId: result.waMessageId ?? null,
          phone,
          direction: "OUTBOUND",
          kind: "GUEST_TEMPLATE",
          // The check-in message carries the Wi-Fi password and house code, so its values aren't kept in the log.
          body: (step === "CHECKIN_DETAILS" ? `${template} for ${b.code}` : `${template} for ${b.code}: ${params.join(" | ")}`).slice(0, 2000),
          status: result.status,
          error: result.error ?? null,
        },
      });
      if (result.status === "FAILED") {
        failed += 1;
        console.error(`[whatsapp] ${template} to ${maskPhone(phone)} for ${b.code} failed: ${result.error}`);
      } else {
        sent += 1;
      }
      // One message per booking per run, so a guest linked late doesn't get a burst.
      break;
    }
  }
  return { sent, failed };
}

type JourneyBooking = {
  code: string;
  checkIn: Date;
  checkOut: Date;
  adults: number;
  children: number;
  propertyId: string;
  guest: { name: string };
  property: {
    name: string;
    latitude: number | null;
    longitude: number | null;
    addressLine: string;
    city: string;
    checkOutBy: string | null;
    houseRules: string | null;
  };
};

async function paramsFor(step: JourneyStep, b: JourneyBooking, blanks?: number): Promise<string[]> {
  const saved: Saved = step === "CHECKIN_DETAILS" ? await savedPieces(b.propertyId) : {};
  return journeyParams(step, {
    name: firstName(b.guest.name),
    home: shortHomeName(b.property.name),
    arrives: dayLabel(toISODate(b.checkIn), true),
    leaves: dayLabel(toISODate(b.checkOut), true),
    guests: b.adults + b.children,
    code: b.code,
    checkout: shortTime(b.property.checkOutBy),
    mapLink: mapLink({ latitude: b.property.latitude, longitude: b.property.longitude, address: `${b.property.addressLine}, ${b.property.city}` }),
    location: saved.LOCATION,
    checkInSteps: saved.CHECK_IN,
    wifi: saved.WIFI,
    wifiName: saved.WIFI_NAME,
    wifiPassword: saved.WIFI_PASSWORD,
    houseCode: saved.HOUSE_CODE,
    hostContact: saved.HOST_CONTACT,
    goodToKnow: saved.GOOD_TO_KNOW,
  }, blanks);
}
