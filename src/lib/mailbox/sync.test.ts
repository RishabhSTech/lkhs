import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { isPollDue, retrySkippedBookings, shouldPoll, upsertBookingFromEmail } from "./sync";
import type { ExtractedBookingInfo } from "./extract-booking-info";

/**
 * Runs against the real database, same rationale as
 * create-reservation.test.ts: the interesting behavior - never silently
 * overwriting a real double-booking - is enforced by the InventoryNight
 * unique constraint, which only exists in the database.
 */
describe("upsertBookingFromEmail", () => {
  const marker = `vitest-mailbox-sync-${Date.now()}`;
  let propertyId: string;
  let unitId: string;
  const propertyName = `${marker} Test Villa`;

  function extraction(overrides: Partial<ExtractedBookingInfo>): ExtractedBookingInfo {
    return {
      classification: "BOOKING_CONFIRMED",
      guestName: `${marker} Guest`,
      guestEmail: `${marker}@example.test`,
      guestPhone: null,
      checkIn: "2032-02-10",
      checkOut: "2032-02-13",
      guestsCount: 2,
      propertyHint: propertyName,
      externalReservationId: null,
      amountTotal: 9000,
      currency: "INR",
      messageBody: "Booking confirmed.",
      confidence: 0.95,
      ...overrides,
    };
  }

  function envelope() {
    return { from: "noreply@booking.com", subject: "Reservation confirmed", receivedAt: new Date() };
  }

  beforeAll(async () => {
    const property = await db.property.create({
      data: {
        slug: `${marker}-villa`,
        name: propertyName,
        description: "Fixture property for mailbox sync tests.",
        locationArea: "Test Area",
        addressLine: "1 Test Lane",
        maxGuests: 4,
        bedrooms: 2,
        bathrooms: 2,
        beds: 2,
        basePrice: 3000,
        units: { create: [{ name: "Unit A", maxGuests: 4, bedrooms: 2, bathrooms: 2, beds: 2 }] },
      },
      include: { units: true },
    });
    propertyId = property.id;
    unitId = property.units[0].id;
  });

  afterAll(async () => {
    if (!propertyId) return;
    await db.processedEmailMessage.deleteMany({ where: { emailMessageId: { startsWith: marker } } });
    await db.message.deleteMany({ where: { subject: { contains: marker } } });
    const reservations = await db.reservation.findMany({ where: { propertyId }, select: { guestId: true } });
    await db.reservation.deleteMany({ where: { propertyId } });
    await db.guest.deleteMany({ where: { id: { in: reservations.map((r) => r.guestId) } } });
    // Guests from bookings that failed or were deleted above.
    await db.guest.deleteMany({ where: { email: { startsWith: marker } } });
    await db.guest.deleteMany({ where: { name: { startsWith: marker } } });
    await db.notification.deleteMany({ where: { body: { contains: marker } } });
    await db.property.delete({ where: { id: propertyId } });
  });

  it("creates a confirmed reservation from a high-confidence booking email", async () => {
    const emailMessageId = `${marker}-msg-1`;
    await upsertBookingFromEmail({
      emailMessageId,
      envelope: envelope(),
      source: "BOOKING_COM",
      extraction: extraction({ externalReservationId: `${marker}-conf-1` }),
    });

    const reservation = await db.reservation.findFirst({
      where: { propertyId, source: "BOOKING_COM", externalReservationId: `${marker}-conf-1` },
    });
    expect(reservation?.status).toBe("CONFIRMED");
    expect(reservation?.checkOut).toEqual(parseISODate("2032-02-13"));

    const processed = await db.processedEmailMessage.findUnique({ where: { emailMessageId } });
    expect(processed?.status).toBe("PROCESSED");
    expect(processed?.reservationId).toBe(reservation?.id);
  });

  it("updates the same reservation on a later email instead of duplicating it (idempotent on confirmation number)", async () => {
    const secondMessageId = `${marker}-msg-2`;
    await upsertBookingFromEmail({
      emailMessageId: secondMessageId,
      envelope: envelope(),
      source: "BOOKING_COM",
      // Same confirmation number, later email extends the stay by a night.
      extraction: extraction({ externalReservationId: `${marker}-conf-1`, checkOut: "2032-02-14" }),
    });

    const matching = await db.reservation.findMany({
      where: { propertyId, source: "BOOKING_COM", externalReservationId: `${marker}-conf-1` },
    });
    expect(matching).toHaveLength(1);
    expect(matching[0].checkOut).toEqual(parseISODate("2032-02-14"));
  });

  it("files one guest for an OTA guest with no email or phone, however many emails arrive", async () => {
    const name = `${marker} Airbnb Person`;
    const noContact = { guestName: name, guestEmail: null, guestPhone: null };
    const send = (id: string, overrides: Partial<ExtractedBookingInfo>) =>
      upsertBookingFromEmail({
        emailMessageId: `${marker}-${id}`,
        envelope: envelope(),
        source: "AIRBNB",
        extraction: extraction({ ...noContact, ...overrides }),
      });

    await send("nc-1", { externalReservationId: `${marker}-nc-1`, checkIn: "2032-04-01", checkOut: "2032-04-03" });
    // Airbnb's follow-up emails about the same stay.
    await send("nc-2", { externalReservationId: `${marker}-nc-1`, checkIn: "2032-04-01", checkOut: "2032-04-03" });
    await send("nc-3", { externalReservationId: `${marker}-nc-1`, checkIn: "2032-04-01", checkOut: "2032-04-03" });
    // The same person books again later.
    await send("nc-4", { externalReservationId: `${marker}-nc-2`, checkIn: "2032-05-01", checkOut: "2032-05-02" });

    const guests = await db.guest.findMany({ where: { name } });
    expect(guests).toHaveLength(1);
    const bookings = await db.reservation.findMany({ where: { propertyId, source: "AIRBNB", guestId: guests[0].id } });
    expect(bookings.map((b) => b.externalReservationId).sort()).toEqual([`${marker}-nc-1`, `${marker}-nc-2`]);
  });

  it("never silently overwrites a genuine double-booking", async () => {
    const existingGuest = await db.guest.create({
      data: { name: `${marker} Direct Guest`, email: `${marker}-direct@example.test` },
    });
    const checkIn = parseISODate("2032-03-01");
    const checkOut = parseISODate("2032-03-04");
    const directReservation = await db.reservation.create({
      data: {
        code: `LK-${marker}-DIRECT`,
        propertyId,
        unitId,
        guestId: existingGuest.id,
        checkIn,
        checkOut,
        status: "CONFIRMED",
        source: "DIRECT",
        nightlyRate: 3000,
        nights: 3,
        subtotal: 9000,
        total: 9000,
      },
    });
    await db.inventoryNight.createMany({
      data: [checkIn, new Date(Date.UTC(2032, 2, 2)), new Date(Date.UTC(2032, 2, 3))].map((date) => ({
        unitId,
        date,
        reservationId: directReservation.id,
      })),
    });

    const emailMessageId = `${marker}-msg-conflict`;
    await upsertBookingFromEmail({
      emailMessageId,
      envelope: envelope(),
      source: "AIRBNB",
      extraction: extraction({
        externalReservationId: `${marker}-conf-conflict`,
        checkIn: "2032-03-01",
        checkOut: "2032-03-04",
        guestEmail: `${marker}-conflict@example.test`,
        guestName: `${marker} Conflicting Guest`,
      }),
    });

    // The overlapping Airbnb "booking" must not have been created.
    const airbnbReservation = await db.reservation.findFirst({
      where: { propertyId, source: "AIRBNB", externalReservationId: `${marker}-conf-conflict` },
    });
    expect(airbnbReservation).toBeNull();

    const stillJustOne = await db.reservation.count({ where: { unitId, checkIn, checkOut } });
    expect(stillJustOne).toBe(1);

    const processed = await db.processedEmailMessage.findUnique({ where: { emailMessageId } });
    expect(processed?.status).toBe("FAILED");
    expect(processed?.error).toMatch(/double-booking/i);

    // The raw email is preserved as a message rather than lost.
    const loggedMessage = await db.message.findFirst({ where: { subject: { contains: "manual reconciliation" } } });
    expect(loggedMessage).not.toBeNull();
  });
});

describe("shouldPoll", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

  it("checks a connected mailbox every time", () => {
    expect(shouldPoll({ status: "CONNECTED", updatedAt: minutesAgo(1) }, now)).toBe(true);
  });

  it("retries a broken mailbox every half hour so it recovers on its own", () => {
    expect(shouldPoll({ status: "ERROR", updatedAt: minutesAgo(10) }, now)).toBe(false);
    expect(shouldPoll({ status: "ERROR", updatedAt: minutesAgo(30) }, now)).toBe(true);
    // The real case: marked broken by a network blip days ago.
    expect(shouldPoll({ status: "ERROR", updatedAt: minutesAgo(60 * 24 * 11) }, now)).toBe(true);
  });

  it("leaves a deliberately disconnected mailbox alone", () => {
    expect(shouldPoll({ status: "DISCONNECTED", updatedAt: minutesAgo(600) }, now)).toBe(false);
  });
});

describe("isPollDue", () => {
  const now = new Date("2026-12-16T10:00:00Z");
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
  const connected = { status: "CONNECTED", updatedAt: minutesAgo(1), pollLeaseUntil: null };

  it("checks a connected inbox every 5 minutes", () => {
    expect(isPollDue({ ...connected, lastSyncAt: minutesAgo(2) }, now)).toBe(false);
    expect(isPollDue({ ...connected, lastSyncAt: minutesAgo(5) }, now)).toBe(true);
    expect(isPollDue({ ...connected, lastSyncAt: null }, now)).toBe(true);
  });

  it("never starts a second check while one is running", () => {
    const running = { ...connected, lastSyncAt: minutesAgo(60), pollLeaseUntil: new Date(now.getTime() + 60_000) };
    expect(isPollDue(running, now)).toBe(false);
    // A check that died leaves an expired lock behind - that mustn't block forever.
    expect(isPollDue({ ...running, pollLeaseUntil: minutesAgo(1) }, now)).toBe(true);
  });

  it("retries a broken inbox every half hour", () => {
    const broken = { status: "ERROR", lastSyncAt: minutesAgo(60 * 24), pollLeaseUntil: null };
    expect(isPollDue({ ...broken, updatedAt: minutesAgo(5) }, now)).toBe(false);
    expect(isPollDue({ ...broken, updatedAt: minutesAgo(31) }, now)).toBe(true);
  });
});

describe("retrySkippedBookings", () => {
  const marker = `vitest-retry-${Date.now()}`;

  afterAll(async () => {
    await db.processedEmailMessage.deleteMany({ where: { emailMessageId: { startsWith: marker } } });
    await db.message.deleteMany({ where: { subject: { startsWith: marker } } });
  });

  it("sends skipped booking emails back through the import, leaving inquiries alone", async () => {
    const placeholder = await db.message.create({
      data: { channel: "OTA", source: "AIRBNB", direction: "INBOUND", subject: `${marker} booking`, body: "x", status: "DELIVERED" },
    });
    const base = { receivedAt: new Date(), fromAddress: "automated@airbnb.com", subject: "x", source: "AIRBNB" as const };
    await db.processedEmailMessage.create({
      data: { ...base, emailMessageId: `${marker}-booking`, classification: "BOOKING_CONFIRMED", status: "NEEDS_REVIEW", messageId: placeholder.id },
    });
    await db.processedEmailMessage.create({
      data: { ...base, emailMessageId: `${marker}-inquiry`, classification: "INQUIRY", status: "NEEDS_REVIEW" },
    });

    expect(await retrySkippedBookings()).toBeGreaterThanOrEqual(1);

    const booking = await db.processedEmailMessage.findUniqueOrThrow({ where: { emailMessageId: `${marker}-booking` } });
    expect(booking.status).toBe("FAILED");
    expect(booking.messageId).toBeNull();
    expect(await db.message.findUnique({ where: { id: placeholder.id } })).toBeNull();
    const inquiry = await db.processedEmailMessage.findUniqueOrThrow({ where: { emailMessageId: `${marker}-inquiry` } });
    expect(inquiry.status).toBe("NEEDS_REVIEW");
  });
});
