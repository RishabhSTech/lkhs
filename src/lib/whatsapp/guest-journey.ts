// No "server-only" marker: the background worker (plain Node) runs this.
import { db } from "@/lib/db";
import { getMessageTemplates, flattenTemplateParam, sendWhatsAppTemplate } from "@/lib/whatsapp/client";
import { dayLabel, shortHomeName, shortTime } from "@/lib/whatsapp/digest-format";
import { JOURNEY_TEMPLATES, NEXT_JOURNEY_TEMPLATES, type JourneyStep } from "@/lib/whatsapp/guest-copy";
import { countTemplateBlanks, dueSteps, goesWithNext, indiaClock, journeyParams, mapLink } from "@/lib/whatsapp/guest-journey-plan";
import { firstName } from "@/lib/whatsapp/guest-link";
import { maskPhone, normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { teamTemplateLanguage } from "@/lib/whatsapp/team";
import { parseISODate, toISODate } from "@/lib/dates";
import { operatingProperty } from "@/lib/property/back-office";

const MAX_ATTEMPTS = 3;
const SENDING = "SENDING";
/** A claim older than this is a run that stopped halfway, so the step can be taken again. */
const STALE_CLAIM_MS = 10 * 60_000;

/**
 * Marks a step as being sent. False when another run has it: a new step
 * whose row already exists, or a retry someone else picked up first.
 */
async function claimStep(
  reservationId: string,
  step: string,
  prior: { status: string; attempts: number } | undefined,
): Promise<boolean> {
  if (!prior) {
    try {
      await db.guestJourneyMessage.create({ data: { reservationId, step, status: SENDING } });
      return true;
    } catch {
      return false;
    }
  }
  const { count } = await db.guestJourneyMessage.updateMany({
    where: { reservationId, step, status: prior.status, attempts: prior.attempts },
    data: { status: SENDING, attempts: { increment: 1 } },
  });
  return count === 1;
}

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
 * due for (see dueSteps). Runs every 5 minutes in the worker, and for one
 * booking straight away when its guest number is added (on the site or by
 * the guest sending their booking code). A step goes
 * out once; a template Meta hasn't approved yet is skipped until it is.
 */
export async function runGuestJourney(
  now = new Date(),
  options: { reservationId?: string } = {},
): Promise<{ sent: number; failed: number }> {
  const { day } = indiaClock(now);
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
      ...(options.reservationId ? { id: options.reservationId } : {}),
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
    const done = await db.guestJourneyMessage.findMany({ where: { reservationId: b.id }, select: { step: true, status: true, attempts: true, updatedAt: true } });
    const staleBefore = new Date(Date.now() - STALE_CLAIM_MS);

    for (const step of steps) {
      const prior = done.find((d) => d.step === step);
      // Only a send Meta refused is tried again; anything it took (sent, delivered, read, or undelivered) is done.
      const stuck = prior?.status === SENDING && prior.updatedAt < staleBefore;
      if (prior && !stuck && (prior.status !== "FAILED" || prior.attempts >= MAX_ATTEMPTS)) continue;
      // The newer wording once Meta approves it, the first version until then.
      const template = [NEXT_JOURNEY_TEMPLATES[step], JOURNEY_TEMPLATES[step]].find((name) => approved.has(name));
      if (!template) continue;
      // Claim the step first, so the worker and a straight-away run can't both send it.
      // Another run holding it is sending this booking's messages, so leave the rest to that run.
      if (!(await claimStep(b.id, step, prior))) break;

      const params = (await paramsFor(step, b, approved.get(template))).map((p) => flattenTemplateParam(p, 600));
      const result = await sendWhatsAppTemplate(phone, template, teamTemplateLanguage(), params);
      if (result.status === "LOGGED") {
        await db.guestJourneyMessage.deleteMany({ where: { reservationId: b.id, step, status: SENDING } });
        continue;
      }
      await db.guestJourneyMessage.update({
        where: { reservationId_step: { reservationId: b.id, step } },
        data: { status: result.status, error: result.error ?? null, waMessageId: result.waMessageId ?? null },
      });
      if (result.status === "FAILED") {
        failed += 1;
        console.error(`[whatsapp] ${template} to ${maskPhone(phone)} for ${b.code} failed: ${result.error}`);
      } else {
        sent += 1;
      }
      // One message per booking per run, so a guest linked late doesn't get a burst;
      // the one exception is check-in details right after a same-day booking's confirmation.
      if (!goesWithNext(step)) break;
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
