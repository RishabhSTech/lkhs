import { describe, expect, it } from "vitest";
import { formatAlertForWhatsApp, whatsappAlertTypes } from "./alert-format";

describe("whatsappAlertTypes", () => {
  it("defaults to booking alerts and sync warnings", () => {
    expect([...whatsappAlertTypes(undefined)]).toEqual(["NEW_BOOKING", "OTA_SYNC_FAILED"]);
  });
  it("can be set from the environment", () => {
    expect([...whatsappAlertTypes(" new_booking , OTA_MESSAGE ")]).toEqual(["NEW_BOOKING", "OTA_MESSAGE"]);
  });
});

describe("formatAlertForWhatsApp", () => {
  it("keeps the details that have values and adds the link", () => {
    const text = formatAlertForWhatsApp({
      title: "New booking confirmed",
      body: "Asha booked Milano · LK-2026ABC123",
      details: ["", "Dates: 24 Dec 2026 → 26 Dec 2026 (2 nights)", "Email: -", "Phone: 9876543210"],
      absoluteLink: "https://www.limekraftstays.com/admin/reservations?code=LK-2026ABC123",
    });
    expect(text).toBe(
      [
        "🔔 *New booking confirmed*",
        "",
        "Asha booked Milano · LK-2026ABC123",
        "",
        "• Dates: 24 Dec 2026 → 26 Dec 2026 (2 nights)",
        "• Phone: 9876543210",
        "",
        "🔗 https://www.limekraftstays.com/admin/reservations?code=LK-2026ABC123",
      ].join("\n"),
    );
  });
});
