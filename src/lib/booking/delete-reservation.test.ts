import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({ keys: [] as string[], prefixes: [] as string[] }));
vi.mock("@/lib/storage/s3", () => ({
  deletePrivateObject: async (key: string) => {
    storage.keys.push(key);
  },
  deletePrivatePrefix: async (prefix: string) => {
    storage.prefixes.push(prefix);
    return 0;
  },
}));

import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { deleteReservationCompletely, describeDeleteCounts, getReservationDeletePreview } from "./delete-reservation";

/**
 * Deleting a booking against a real database: every linked row goes with it,
 * history and processed emails stay (detached), and a copy lands in the log.
 */
describe("deleting a booking with everything linked to it", () => {
  const marker = `vitest-delete-${Date.now()}`;
  let propertyId: string;
  let unitId: string;
  let guestId: string;
  let reservationId: string;
  let otherReservationId: string;
  let categoryId: string;
  let createdCategory = false;
  let userId: string;
  let processedEmailId: string;
  const photoKey = () => `checkin/${reservationId}/0f8fad5b-d9cb-469f-a165-000000000001.jpg`;

  const booking = (code: string, checkIn: string, checkOut: string) => ({
    code,
    propertyId,
    unitId,
    guestId,
    checkIn: parseISODate(checkIn),
    checkOut: parseISODate(checkOut),
    adults: 2,
    status: "CANCELLED" as const,
    nightlyRate: 2000,
    nights: 2,
    subtotal: 4000,
    total: 4000,
  });

  beforeAll(async () => {
    const property = await db.property.create({
      data: {
        slug: marker,
        name: `Test property ${marker}`,
        description: "Fixture property created by the booking delete test.",
        locationArea: "Test Area",
        addressLine: "1 Test Lane",
        maxGuests: 4,
        bedrooms: 1,
        bathrooms: 1,
        beds: 1,
        basePrice: 2000,
        units: { create: [{ name: "Unit A", maxGuests: 4, bedrooms: 1, bathrooms: 1, beds: 1 }] },
      },
      include: { units: true },
    });
    propertyId = property.id;
    unitId = property.units[0]!.id;
    guestId = (await db.guest.create({ data: { name: `Guest ${marker}` } })).id;
    userId = (await db.user.create({ data: { name: `Admin ${marker}`, email: `${marker}@example.test` } })).id;

    const existingCategory = await db.transactionCategory.findFirst({ where: { group: "REVENUE" } });
    if (existingCategory) {
      categoryId = existingCategory.id;
    } else {
      categoryId = (await db.transactionCategory.create({ data: { name: `Revenue ${marker}`, group: "REVENUE" } })).id;
      createdCategory = true;
    }

    const reservation = await db.reservation.create({
      data: {
        ...booking(`LK-D${Date.now().toString(36).toUpperCase()}`, "2032-03-10", "2032-03-12"),
        reservationGuests: {
          create: [
            { name: "Lead", isPrimary: true, idType: "AADHAAR", idNumber: "2345 6789 0123", idDocumentKey: "placeholder" },
            { name: "Guest 2" },
          ],
        },
        payments: { create: [{ method: "UPI", amount: 4000 }] },
        transactions: {
          create: [
            { propertyId, categoryId, type: "REVENUE", amount: 4000, date: parseISODate("2032-03-01") },
            { propertyId, categoryId, type: "REVENUE", amount: 500, date: parseISODate("2032-03-01") },
          ],
        },
        messages: { create: [{ channel: "EMAIL", body: "Your booking is confirmed", guestId }] },
        cleaningTasks: { create: [{ propertyId, scheduledDate: parseISODate("2032-03-12") }] },
        nightsBlocked: {
          create: [
            { unitId, date: parseISODate("2032-03-10") },
            { unitId, date: parseISODate("2032-03-11") },
          ],
        },
      },
      include: { messages: true },
    });
    reservationId = reservation.id;
    await db.reservationGuest.updateMany({
      where: { reservationId, idDocumentKey: "placeholder" },
      data: { idDocumentKey: photoKey() },
    });
    await db.review.create({ data: { propertyId, guestId, reservationId, rating: 5, body: "Lovely stay" } });
    await db.guestJourneyMessage.create({ data: { reservationId, step: "BOOKING_CONFIRMED", status: "SENT" } });
    await db.auditLog.create({
      data: { userName: "test", action: "RESERVATION_CREATED", entityType: "Reservation", entityId: reservationId, reservationId, summary: "made" },
    });
    processedEmailId = (
      await db.processedEmailMessage.create({
        data: {
          emailMessageId: `<${marker}@mail.test>`,
          receivedAt: new Date(),
          fromAddress: "ota@example.test",
          subject: "New booking",
          classification: "BOOKING_CONFIRMED",
          status: "PROCESSED",
          reservationId,
          messageId: reservation.messages[0]!.id,
        },
      })
    ).id;

    // A second booking on the same property must be left alone.
    otherReservationId = (
      await db.reservation.create({
        data: {
          ...booking(`LK-E${Date.now().toString(36).toUpperCase()}`, "2032-04-10", "2032-04-12"),
          transactions: { create: [{ propertyId, categoryId, type: "REVENUE", amount: 4000, date: parseISODate("2032-04-01") }] },
        },
      })
    ).id;
  });

  afterAll(async () => {
    if (!propertyId) return;
    await db.processedEmailMessage.deleteMany({ where: { id: processedEmailId } });
    await db.auditLog.deleteMany({ where: { OR: [{ entityId: reservationId }, { userId }] } });
    await db.transaction.deleteMany({ where: { propertyId } });
    await db.reservation.deleteMany({ where: { propertyId } });
    await db.guest.deleteMany({ where: { id: guestId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.property.delete({ where: { id: propertyId } });
    if (createdCategory) await db.transactionCategory.delete({ where: { id: categoryId } });
  });

  it("counts what will go with the booking", async () => {
    const preview = await getReservationDeletePreview(reservationId);
    expect(preview?.counts).toEqual({
      transactions: 2,
      reviews: 1,
      checkinGuests: 2,
      idPhotos: 1,
      payments: 1,
      messages: 1,
      journeyMessages: 1,
      cleaningTasks: 1,
      nights: 2,
    });
    expect(describeDeleteCounts(preview!.counts)).toEqual([
      "2 finance entries",
      "its guest review",
      "2 check-in guests",
      "1 ID photo",
      "1 payment record",
      "1 guest message",
      "1 WhatsApp send record",
      "1 cleaning task",
    ]);
  });

  it("deletes the booking and every linked row in one go", async () => {
    const result = await deleteReservationCompletely(reservationId, { id: userId, name: "Admin" });
    expect(result?.counts.transactions).toBe(2);
    expect(result?.hadReview).toBe(true);

    expect(await db.reservation.findUnique({ where: { id: reservationId } })).toBeNull();
    expect(await db.transaction.count({ where: { reservationId } })).toBe(0);
    expect(await db.review.count({ where: { reservationId } })).toBe(0);
    expect(await db.reservationGuest.count({ where: { reservationId } })).toBe(0);
    expect(await db.reservationPayment.count({ where: { reservationId } })).toBe(0);
    expect(await db.message.count({ where: { reservationId } })).toBe(0);
    expect(await db.guestJourneyMessage.count({ where: { reservationId } })).toBe(0);
    expect(await db.cleaningTask.count({ where: { reservationId } })).toBe(0);
    expect(await db.inventoryNight.count({ where: { unitId, date: { lt: parseISODate("2032-04-01") } } })).toBe(0);
    // No finance entry is left behind with its booking link cleared.
    expect(await db.transaction.count({ where: { propertyId, reservationId: null } })).toBe(0);
  });

  it("removes the ID photos from storage", () => {
    expect(storage.keys).toContain(photoKey());
    expect(storage.prefixes).toContain(`checkin/${reservationId}/`);
  });

  it("keeps history and the processed email, detached", async () => {
    const created = await db.auditLog.findFirst({ where: { entityId: reservationId, action: "RESERVATION_CREATED" } });
    expect(created?.reservationId).toBeNull();
    const email = await db.processedEmailMessage.findUnique({ where: { id: processedEmailId } });
    expect(email).toMatchObject({ reservationId: null, messageId: null });
  });

  it("writes a copy of what was removed into the log, without ID numbers", async () => {
    const entry = await db.auditLog.findFirst({ where: { entityId: reservationId, action: "RESERVATION_DELETED" } });
    expect(entry?.summary).toContain("2 finance entries");
    const metadata = entry?.metadata as { backup: { transactions: unknown[]; review: unknown } } | null;
    expect(metadata?.backup.transactions).toHaveLength(2);
    expect(metadata?.backup.review).toBeTruthy();
    expect(JSON.stringify(metadata)).not.toContain("2345 6789 0123");
    expect(JSON.stringify(metadata)).not.toContain("checkin/");
  });

  it("leaves other bookings alone", async () => {
    expect(await db.reservation.findUnique({ where: { id: otherReservationId } })).not.toBeNull();
    expect(await db.transaction.count({ where: { reservationId: otherReservationId } })).toBe(1);
  });

  it("returns nothing for a booking that's already gone", async () => {
    expect(await deleteReservationCompletely(reservationId, { id: userId, name: "Admin" })).toBeNull();
  });
});
