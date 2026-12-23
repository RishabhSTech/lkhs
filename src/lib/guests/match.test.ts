import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { findGuest, findOrCreateGuest, GuestConflictError, nameKey, normalizeEmail, phoneKey } from "./match";

describe("guest matching keys", () => {
  it("ignores case and spaces in emails", () => {
    expect(normalizeEmail("  Asha.K@Gmail.COM ")).toBe("asha.k@gmail.com");
    expect(normalizeEmail("  ")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it("compares phone numbers by their last 10 digits", () => {
    expect(phoneKey("+91 98765 43210")).toBe("9876543210");
    expect(phoneKey("098765-43210")).toBe("9876543210");
    expect(phoneKey("9876543210")).toBe("9876543210");
    expect(phoneKey("123")).toBeNull();
    expect(phoneKey(undefined)).toBeNull();
  });

  it("compares names without case or extra spaces, and never a placeholder", () => {
    expect(nameKey("  Joshita   NAG ")).toBe("joshita nag");
    expect(nameKey("Guest")).toBeNull();
    expect(nameKey("")).toBeNull();
  });
});

/** Runs against the real database, like the booking tests. */
describe("findOrCreateGuest", () => {
  const marker = `vitest-guest-match-${Date.now()}`;

  afterAll(async () => {
    await db.guest.deleteMany({ where: { name: { startsWith: marker } } });
  });

  it("reuses a guest whose email differs only in case", async () => {
    const first = await findOrCreateGuest(db, { name: `${marker} A`, email: `${marker}-a@example.test` });
    const again = await findOrCreateGuest(db, { name: `${marker} A`, email: `${marker.toUpperCase()}-A@Example.TEST` });
    expect(again.id).toBe(first.id);
  });

  it("reuses a guest whose phone number is written differently", async () => {
    const digits = String(Date.now()).slice(-10);
    const first = await findOrCreateGuest(db, { name: `${marker} B`, phone: digits });
    const again = await findOrCreateGuest(db, { name: `${marker} B`, phone: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` });
    expect(again.id).toBe(first.id);
  });

  it("matches by name only when there's no email or phone and the name is unique", async () => {
    const first = await findOrCreateGuest(db, { name: `${marker} C` });
    const again = await findOrCreateGuest(db, { name: `  ${marker}   c ` });
    expect(again.id).toBe(first.id);

    // A second person with the same name: no longer a safe guess.
    await db.guest.create({ data: { name: `${marker} C` } });
    const third = await findOrCreateGuest(db, { name: `${marker} C` });
    expect(third.id).not.toBe(first.id);
  });

  it("doesn't match on a name when an email is given", async () => {
    const byName = await findOrCreateGuest(db, { name: `${marker} D` });
    const withEmail = await findOrCreateGuest(db, { name: `${marker} D`, email: `${marker}-d@example.test` });
    expect(withEmail.id).not.toBe(byName.id);
  });

  it("refuses an email and phone that belong to two different guests", async () => {
    const digits = String(Date.now() + 7).slice(-10);
    await findOrCreateGuest(db, { name: `${marker} E1`, email: `${marker}-e@example.test` });
    await findOrCreateGuest(db, { name: `${marker} E2`, phone: digits });
    await expect(
      findGuest(db, { email: `${marker}-e@example.test`, phone: digits }),
    ).rejects.toBeInstanceOf(GuestConflictError);
    const byEmail = await findGuest(db, { email: `${marker}-e@example.test`, phone: digits }, { onConflict: "email" });
    expect(byEmail?.name).toBe(`${marker} E1`);
  });
});
