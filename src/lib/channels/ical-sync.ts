import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, eachNight, toISODate, toUTCDate } from "@/lib/dates";
import { quoteProperty } from "@/lib/pricing/quote";
import { alertTeam } from "@/lib/notifications/alert";
import { repostBookingFinancials } from "@/lib/booking/repost-financials";
import { checkOutForArrival, parseIcsEvents } from "@/lib/ical/parse";

/**
 * Booking.com's reservation emails give the arrival date but never the
 * check-out, so the email import holds only the arrival night and marks the
 * stay `checkOutPending`. This reads each property's Booking.com calendar
 * export (Extranet → Rates & availability → Sync calendars → Export) and sets
 * the real check-out on those stays.
 *
 * Deliberately narrow: the export marks booked and manually closed nights the
 * same way ("CLOSED - Not available"), so it is only used to complete stays we
 * already know about from an email, never to invent bookings or close nights.
 */

const SYNC_EVERY_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 15_000;

type RawData = Record<string, unknown>;

function rawDataOf(value: Prisma.JsonValue): RawData {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RawData) : {};
}

export async function syncChannelCalendars(now = new Date()) {
  const links = await db.channelProperty.findMany({
    where: {
      icalUrl: { not: null },
      channel: { code: "BOOKING_COM" },
      OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: new Date(now.getTime() - SYNC_EVERY_MS) } }],
    },
    include: {
      channel: true,
      property: { include: { pricingRules: { where: { isActive: true } } } },
    },
  });

  let updated = 0;
  for (const link of links) {
    const pending = await db.reservation.findMany({
      where: {
        propertyId: link.propertyId,
        source: "BOOKING_COM",
        status: "CONFIRMED",
        checkOut: { gte: addDays(toUTCDate(now), -1) },
        rawData: { path: ["checkOutPending"], equals: true },
      },
    });

    if (pending.length === 0) {
      await db.channelProperty.update({ where: { id: link.id }, data: { lastSyncAt: now } });
      continue;
    }

    let text: string;
    try {
      const res = await fetch(link.icalUrl!, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
      if (!text.includes("BEGIN:VCALENDAR")) throw new Error("the link did not return a calendar");
    } catch (error) {
      const reason = error instanceof Error ? error.message : "unknown error";
      await db.channelSyncLog.create({
        data: {
          channelPropertyId: link.id,
          direction: "PULL",
          status: "ERROR",
          message: `Could not read the ${link.channel.name} calendar link: ${reason}`,
          finishedAt: new Date(),
        },
      });
      await db.channelProperty.update({ where: { id: link.id }, data: { lastSyncAt: now, status: "ERROR" } });
      continue;
    }

    const events = parseIcsEvents(text);
    for (const reservation of pending) {
      if (await applyCheckOut(reservation, events, link.property, link.channel.name)) updated++;
    }

    await db.channelSyncLog.create({
      data: {
        channelPropertyId: link.id,
        direction: "PULL",
        status: "SUCCESS",
        message: `Read ${events.length} calendar entries.`,
        finishedAt: new Date(),
      },
    });
    await db.channelProperty.update({ where: { id: link.id }, data: { lastSyncAt: now, status: "CONNECTED" } });
  }
  return { links: links.length, updated };
}

async function applyCheckOut(
  reservation: Awaited<ReturnType<typeof db.reservation.findMany>>[number],
  events: ReturnType<typeof parseIcsEvents>,
  property: Parameters<typeof quoteProperty>[0] & { name: string },
  channelName: string,
): Promise<boolean> {
  const checkOut = checkOutForArrival(events, reservation.checkIn);
  if (!checkOut || checkOut <= reservation.checkIn) return false;

  const raw = rawDataOf(reservation.rawData);
  const nights = eachNight(reservation.checkIn, checkOut);
  const datesChanged = checkOut.getTime() !== reservation.checkOut.getTime();

  try {
    await db.$transaction(async (tx) => {
      if (datesChanged) {
        await tx.inventoryNight.deleteMany({ where: { reservationId: reservation.id } });
        await tx.inventoryNight.createMany({
          data: nights.map((date) => ({ unitId: reservation.unitId, date, reservationId: reservation.id })),
        });
      }
      const pricing =
        datesChanged && !reservation.hasCustomFinancials
          ? await quoteProperty(property, reservation.checkIn, checkOut)
          : null;
      const saved = await tx.reservation.update({
        where: { id: reservation.id },
        data: {
          checkOut,
          nights: nights.length,
          ...(pricing
            ? {
                nightlyRate: new Prisma.Decimal(pricing.averageNightlyRate),
                subtotal: new Prisma.Decimal(pricing.subtotal),
                cleaningFee: new Prisma.Decimal(pricing.cleaningFee),
                taxes: new Prisma.Decimal(pricing.taxes),
                discount: new Prisma.Decimal(pricing.discount),
                total: new Prisma.Decimal(pricing.total),
              }
            : {}),
          rawData: { ...raw, checkOutPending: false, checkOutFrom: "calendar" } as Prisma.InputJsonValue,
        },
      });
      await repostBookingFinancials(tx, saved);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Another stay already holds some of those nights. Say so once per
      // check-out date, not on every sync.
      const clash = toISODate(checkOut);
      if (raw.checkOutClash !== clash) {
        await db.reservation.update({
          where: { id: reservation.id },
          data: { rawData: { ...raw, checkOutClash: clash } as Prisma.InputJsonValue },
        });
        await alertTeam({
          type: "OTA_SYNC_FAILED",
          title: `Possible double-booking from ${channelName}`,
          body: `${reservation.code} at ${property.name} runs to ${clash} on ${channelName}, but another stay already holds some of those nights. Reconcile manually.`,
          severity: "CRITICAL",
          link: `/admin/reservations?code=${reservation.code}`,
        });
      }
      return false;
    }
    throw error;
  }

  if (datesChanged) {
    await alertTeam({
      type: "NEW_BOOKING",
      title: `${channelName} check-out filled in`,
      body: `${reservation.code} at ${property.name}: ${toISODate(reservation.checkIn)} to ${toISODate(checkOut)}, from the ${channelName} calendar.`,
      severity: "INFO",
      link: `/admin/reservations?code=${reservation.code}`,
    });
  }
  return true;
}
