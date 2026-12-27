import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; reservationId: string; step: string; status: string; attempts: number; waMessageId: string | null; error: string | null; updatedAt: Date };
const rows: Row[] = [];
const sends: { to: string; name: string }[] = [];
const booking = {
  id: "r1",
  code: "LK-TEST",
  checkIn: new Date("2026-12-27T00:00:00Z"),
  checkOut: new Date("2026-12-28T00:00:00Z"),
  adults: 2,
  children: 0,
  propertyId: "p1",
  guest: { name: "Asha Rao", phone: "9876543210" },
  property: { name: "The Gather Villa | 3BHK", latitude: null, longitude: null, addressLine: "1 Road", city: "Indore", checkOutBy: "11:00", houseRules: null },
};

const match = (r: Row, where: Record<string, unknown>) =>
  Object.entries(where).every(([k, v]) => {
    if (k === "updatedAt") return r.updatedAt < (v as { lt: Date }).lt;
    return (r as Record<string, unknown>)[k] === v;
  });

vi.mock("@/lib/db", () => ({
  db: {
    reservation: { findMany: async () => [booking] },
    propertyGuestMessage: { findMany: async () => [] },
    guestJourneyMessage: {
      findMany: async ({ where }: { where: { reservationId: string } }) => rows.filter((r) => r.reservationId === where.reservationId).map((r) => ({ ...r })),
      create: async ({ data }: { data: { reservationId: string; step: string; status: string } }) => {
        if (rows.some((r) => r.reservationId === data.reservationId && r.step === data.step)) throw new Error("Unique constraint");
        const row = { id: String(rows.length + 1), attempts: 1, waMessageId: null, error: null, updatedAt: new Date(), ...data };
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: { status: string; attempts: { increment: number } } }) => {
        const hit = rows.filter((r) => match(r, where));
        for (const r of hit) {
          r.status = data.status;
          r.attempts += data.attempts.increment;
          r.updatedAt = new Date();
        }
        return { count: hit.length };
      },
      update: async ({ where, data }: { where: { reservationId_step: { reservationId: string; step: string } }; data: Partial<Row> }) => {
        const r = rows.find((x) => x.reservationId === where.reservationId_step.reservationId && x.step === where.reservationId_step.step)!;
        Object.assign(r, data, { updatedAt: new Date() });
        return r;
      },
      deleteMany: async () => ({ count: 0 }),
    },
  },
}));
vi.mock("@/lib/whatsapp/client", () => ({
  getMessageTemplates: async () =>
    ["lks_booking_confirmed_v2", "lks_checkin_details_v2", "lks_settled_in_v2", "lks_checkout_reminder_v2"].map((name) => ({
      name,
      status: "APPROVED",
      components: [{ type: "BODY", text: "Hi {{1}}" }],
    })),
  flattenTemplateParam: (p: string) => p,
  sendWhatsAppTemplate: async (to: string, name: string) => {
    sends.push({ to, name });
    await new Promise((r) => setTimeout(r, 5));
    return { status: "SENT", waMessageId: `wamid.${sends.length}` };
  },
}));
vi.mock("@/lib/whatsapp/team", () => ({ teamTemplateLanguage: () => "en" }));
vi.mock("@/lib/property/back-office", () => ({ operatingProperty: {} }));

const { runGuestJourney } = await import("@/lib/whatsapp/guest-journey");

// India is UTC+5:30: 16:33 UTC is 10:03 PM.
const at = (iso: string) => new Date(iso);

describe("runGuestJourney", () => {
  beforeEach(() => {
    rows.splice(0, rows.length);
    sends.splice(0, sends.length);
  });

  it("welcomes a one-night booking added at 10:03 PM: confirmation and check-in at once, then the check-out reminder", async () => {
    expect(await runGuestJourney(at("2026-12-27T16:33:00Z"))).toEqual({ sent: 2, failed: 0 });
    expect(sends.map((s) => s.name)).toEqual(["lks_booking_confirmed_v2", "lks_checkin_details_v2"]);
    expect(sends[0]!.to).toBe("919876543210");
    await runGuestJourney(at("2026-12-27T16:38:00Z"));
    expect(sends.map((s) => s.name).at(-1)).toBe("lks_checkout_reminder_v2");
    expect(await runGuestJourney(at("2026-12-27T16:43:00Z"))).toEqual({ sent: 0, failed: 0 });
  });

  it("sends the settled-in menu after 6 PM, then the reminder at 10 PM", async () => {
    await runGuestJourney(at("2026-12-27T12:45:00Z")); // 6:15 PM
    await runGuestJourney(at("2026-12-27T12:50:00Z"));
    expect(sends.map((s) => s.name)).toEqual(["lks_booking_confirmed_v2", "lks_checkin_details_v2", "lks_settled_in_v2"]);
    await runGuestJourney(at("2026-12-27T15:00:00Z")); // 8:30 PM
    expect(sends).toHaveLength(3);
    await runGuestJourney(at("2026-12-27T16:31:00Z")); // 10:01 PM
    expect(sends.map((s) => s.name).at(-1)).toBe("lks_checkout_reminder_v2");
  });

  it("sends each message once when the worker and a straight-away run overlap", async () => {
    await Promise.all([runGuestJourney(at("2026-12-27T16:33:00Z")), runGuestJourney(at("2026-12-27T16:33:00Z"), { reservationId: "r1" })]);
    expect(sends.map((s) => s.name).sort()).toEqual(["lks_booking_confirmed_v2", "lks_checkin_details_v2"]);
  });

  it("doesn't send again once Meta reports a message delivered, read or undelivered", async () => {
    await runGuestJourney(at("2026-12-27T16:33:00Z"));
    rows[0]!.status = "DELIVERED";
    rows[1]!.status = "UNDELIVERED";
    await runGuestJourney(at("2026-12-27T16:38:00Z"));
    expect(sends.map((s) => s.name)).toEqual(["lks_booking_confirmed_v2", "lks_checkin_details_v2", "lks_checkout_reminder_v2"]);
  });
});
