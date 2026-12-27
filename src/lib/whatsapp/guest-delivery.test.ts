import { beforeEach, describe, expect, it, vi } from "vitest";

const row = { id: "j1", step: "BOOKING_CONFIRMED", status: "SENT", reservationId: "r1", error: null as string | null };
const alerts: { to: string; text: string }[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    guestJourneyMessage: {
      findUnique: async ({ where }: { where: { waMessageId: string } }) => (where.waMessageId === "wamid.1" ? { ...row } : null),
      update: async ({ data }: { data: { status: string; error?: string } }) => Object.assign(row, data),
    },
    reservation: {
      findUnique: async () => ({ code: "LK-TEST", guest: { name: "Asha Rao", phone: "9876543210" }, property: { name: "The Gather Villa | 3BHK" } }),
    },
  },
}));
vi.mock("@/lib/whatsapp/digest", () => ({ getDigestMembers: async () => [{ id: "u1", phone: "911111111111" }] }));
vi.mock("@/lib/whatsapp/team", () => ({
  sendToTeamMember: async (m: { phone: string }, text: string) => {
    alerts.push({ to: m.phone, text });
    return { status: "SENT" };
  },
}));

const { recordJourneyDelivery } = await import("@/lib/whatsapp/guest-delivery");

describe("recordJourneyDelivery", () => {
  beforeEach(() => {
    Object.assign(row, { status: "SENT", error: null });
    alerts.splice(0, alerts.length);
  });

  it("ignores updates for messages that aren't a guest's automatic message", async () => {
    expect(await recordJourneyDelivery({ waMessageId: "wamid.other", status: "delivered" })).toBe(false);
  });

  it("keeps delivered and read, and never goes back from read", async () => {
    await recordJourneyDelivery({ waMessageId: "wamid.1", status: "read" });
    await recordJourneyDelivery({ waMessageId: "wamid.1", status: "delivered" });
    expect(row.status).toBe("READ");
    expect(alerts).toHaveLength(0);
  });

  it("tells the team when a message didn't arrive, with the reason in plain words", async () => {
    await recordJourneyDelivery({ waMessageId: "wamid.1", status: "failed", error: "131026 Message undeliverable" });
    expect(row.status).toBe("UNDELIVERED");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.text).toContain("Asha");
    expect(alerts[0]!.text).toContain("LK-TEST");
    expect(alerts[0]!.text).toContain("booking confirmation");
    expect(alerts[0]!.text).toContain("may not be on WhatsApp");
    await recordJourneyDelivery({ waMessageId: "wamid.1", status: "failed", error: "131026 Message undeliverable" });
    expect(alerts).toHaveLength(1);
  });
});
