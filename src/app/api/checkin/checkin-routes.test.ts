import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { makeShareToken } from "@/lib/checkin/share-token";
import { POST as addGuest } from "./[code]/guests/route";
import { DELETE as removeGuest, PATCH as fixGuest } from "./[code]/guests/[guestId]/route";
import { PUT as saveLead } from "./[code]/lead/route";

/**
 * The group check-in routes against a real database: the lead's booking-code
 * link can do everything, the share link can only add its own ID, and the
 * party can never grow past the booking's adult count.
 */
describe("group digital check-in", () => {
  const marker = `vitest-checkin-${Date.now()}`;
  let propertyId: string;
  let guestId: string;
  let reservationId: string;
  let code: string;
  let share: string;

  const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;
  const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api/checkin", {
      method,
      headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.${Date.now() % 250}.1`, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeAll(async () => {
    process.env.AUTH_SECRET ??= "vitest-only-auth-secret-not-for-real-use";
    const property = await db.property.create({
      data: {
        slug: marker,
        name: `Test property ${marker}`,
        description: "Fixture property created by the check-in route test.",
        locationArea: "Test Area",
        addressLine: "1 Test Lane",
        maxGuests: 6,
        bedrooms: 2,
        bathrooms: 1,
        beds: 2,
        basePrice: 2000,
        units: { create: [{ name: "Unit A", maxGuests: 6, bedrooms: 2, bathrooms: 1, beds: 2 }] },
      },
      include: { units: true },
    });
    propertyId = property.id;
    const guest = await db.guest.create({ data: { name: `Lead ${marker}` } });
    guestId = guest.id;
    code = `LK-T${Date.now().toString(36).toUpperCase()}`;
    const reservation = await db.reservation.create({
      data: {
        code,
        propertyId,
        unitId: property.units[0]!.id,
        guestId,
        checkIn: parseISODate("2031-05-10"),
        checkOut: parseISODate("2031-05-12"),
        adults: 3,
        children: 1,
        status: "CONFIRMED",
        nightlyRate: 2000,
        nights: 2,
        subtotal: 4000,
        total: 4000,
        reservationGuests: { create: [{ name: `Lead ${marker}`, isPrimary: true }] },
      },
    });
    reservationId = reservation.id;
    share = makeShareToken(reservationId);
  });

  afterAll(async () => {
    if (!propertyId) return;
    await db.reservation.deleteMany({ where: { propertyId } });
    await db.guest.deleteMany({ where: { id: guestId } });
    await db.property.delete({ where: { id: propertyId } });
  });

  it("lets the lead save their own details", async () => {
    const res = await saveLead(req("PUT", { name: "Asha Verma", idType: "AADHAAR", idNumber: "234567890123" }), ctx({ code }));
    expect(res.status).toBe(200);
    const lead = await db.reservationGuest.findFirst({ where: { reservationId, isPrimary: true } });
    expect(lead).toMatchObject({ name: "Asha Verma", idNumber: "2345 6789 0123" });
    expect(lead?.checkedInAt).toBeTruthy();
  });

  it("keeps the lead's number when they only fix their name", async () => {
    const res = await saveLead(req("PUT", { name: "Asha R Verma", idType: "AADHAAR", idNumber: "" }), ctx({ code }));
    expect(res.status).toBe(200);
    const lead = await db.reservationGuest.findFirst({ where: { reservationId, isPrimary: true } });
    expect(lead).toMatchObject({ name: "Asha R Verma", idNumber: "2345 6789 0123" });
  });

  it("won't let the share link change the lead's details", async () => {
    const res = await saveLead(req("PUT", { name: "Someone Else", idType: "PASSPORT", idNumber: "Z7654321" }), ctx({ code: share }));
    expect(res.status).toBe(403);
  });

  let sharedGuestId = "";
  let sharedEditToken = "";

  it("adds a group member from the share link and answers with a masked summary", async () => {
    const res = await addGuest(req("POST", { name: "Kabir Shah", idType: "PASSPORT", idNumber: "z1234567" }), ctx({ code: share }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.guest).toMatchObject({ name: "Kabir Shah", idType: "PASSPORT", maskedIdNumber: "•••• 4567" });
    expect(JSON.stringify(data)).not.toContain("Z1234567");
    sharedGuestId = data.guest.id;
    sharedEditToken = data.editToken;
  });

  it("refuses the same ID twice", async () => {
    const res = await addGuest(req("POST", { name: "Kabir Shah", idType: "PASSPORT", idNumber: "Z1234567" }), ctx({ code }));
    expect(res.status).toBe(409);
  });

  it("stops at the booking's adult count", async () => {
    const third = await addGuest(req("POST", { name: "Meera Iyer", idType: "VOTER_ID", idNumber: "ABC1234567" }), ctx({ code }));
    expect(third.status).toBe(200);
    const fourth = await addGuest(req("POST", { name: "Extra Person", idType: "PASSPORT", idNumber: "Y1234567" }), ctx({ code: share }));
    expect(fourth.status).toBe(409);
    expect(await db.reservationGuest.count({ where: { reservationId } })).toBe(3);
  });

  it("lets a group member fix only their own entry, with their edit token", async () => {
    const body = { name: "Kabir A Shah", idType: "PASSPORT" };
    const noToken = await fixGuest(req("PATCH", body), ctx({ code: share, guestId: sharedGuestId }));
    expect(noToken.status).toBe(404);
    const wrongToken = await fixGuest(req("PATCH", body, { "x-checkin-edit-token": "nope" }), ctx({ code: share, guestId: sharedGuestId }));
    expect(wrongToken.status).toBe(404);
    const ok = await fixGuest(
      req("PATCH", body, { "x-checkin-edit-token": sharedEditToken }),
      ctx({ code: share, guestId: sharedGuestId }),
    );
    expect(ok.status).toBe(200);
    const row = await db.reservationGuest.findUnique({ where: { id: sharedGuestId } });
    expect(row).toMatchObject({ name: "Kabir A Shah", idNumber: "Z1234567" });
  });

  it("lets the lead remove a group member, but not the share link without a token", async () => {
    const blocked = await removeGuest(req("DELETE"), ctx({ code: share, guestId: sharedGuestId }));
    expect(blocked.status).toBe(404);
    const removed = await removeGuest(req("DELETE"), ctx({ code, guestId: sharedGuestId }));
    expect(removed.status).toBe(200);
    expect(await db.reservationGuest.findUnique({ where: { id: sharedGuestId } })).toBeNull();
  });

  it("rejects a forged share link and a photo key from another booking", async () => {
    const forged = await addGuest(
      req("POST", { name: "Bad Actor", idType: "PASSPORT", idNumber: "X1234567" }),
      ctx({ code: `${reservationId}.AAAAAAAAAAAAAAAAAAAAAAAA` }),
    );
    expect(forged.status).toBe(404);
    const foreignKey = await addGuest(
      req("POST", {
        name: "Nisha Rao",
        idType: "PASSPORT",
        idNumber: "W1234567",
        idDocumentKey: "checkin/someotherbooking/0f8fad5b-d9cb-469f-a165-70867728950e.jpg",
      }),
      ctx({ code }),
    );
    expect(foreignKey.status).toBe(400);
  });

  it("refuses check-in on a booking that isn't confirmed", async () => {
    await db.reservation.update({ where: { id: reservationId }, data: { status: "CANCELLED" } });
    const res = await addGuest(req("POST", { name: "Late Person", idType: "PASSPORT", idNumber: "V1234567" }), ctx({ code: share }));
    expect(res.status).toBe(409);
    await db.reservation.update({ where: { id: reservationId }, data: { status: "CONFIRMED" } });
  });
});
