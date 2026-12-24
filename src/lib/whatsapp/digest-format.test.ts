import { describe, expect, it } from "vitest";
import { digestRecipients, formatDailyDigest, formatMorningSummary, moneyLine, shortHomeName, shortTime } from "./digest-format";

describe("shortHomeName", () => {
  it("drops the listing extras", () => {
    expect(shortHomeName("LKS · Wow Villa 4BHK | Luxe Stay w/ Water Feature")).toBe("Wow Villa 4BHK");
    expect(shortHomeName("The Gather Villa | 3BHK | w Private Terrace")).toBe("The Gather Villa");
    expect(shortHomeName("Milano by LKS | Elegant 3BHK Retreat with Balcony")).toBe("Milano by LKS");
  });
});

describe("moneyLine", () => {
  it("says an OTA stay has nothing to collect", () => {
    expect(moneyLine({ paidOnline: true, via: "Airbnb" })).toBe("Paid through Airbnb, nothing to collect");
  });
  it("shows total, advance and what's left", () => {
    expect(moneyLine({ paidOnline: false, total: 12000, advance: 4000, toCollect: 8000 })).toBe(
      "Total ₹12,000 · advance ₹4,000 · *collect ₹8,000*",
    );
  });
});

describe("formatDailyDigest", () => {
  it("puts check-ins with money first, then check-outs, and adds up what to collect", () => {
    const text = formatDailyDigest({
      day: "2026-12-24",
      checkIns: [
        {
          home: "Blue House 2BHK",
          guest: "Asha",
          code: "LK-1",
          source: "Direct",
          nights: 2,
          guests: 4,
          balance: { paidOnline: false, total: 10000, advance: 3000, toCollect: 7000 },
        },
        { home: "Milano", guest: "Ravi", code: "LK-2", source: "Airbnb", nights: 1, guests: 2, balance: { paidOnline: true, via: "Airbnb" } },
      ],
      checkOuts: [{ home: "Wow Villa 4BHK", guest: "Neha", code: "LK-3", source: "Direct", nights: 3, guests: 6 }],
    });
    expect(text.split("\n")[0]).toBe("🌙 *Tomorrow's plan · Thu 24 Dec*");
    expect(text).toContain("1. *Blue House 2BHK*\n    👤 Asha · 4 guests · 2 nights\n    🔖 LK-1 · Direct\n    💰 Total ₹10,000");
    expect(text).toContain("*collect ₹7,000*");
    expect(text).toContain("💰 *To collect in all: ₹7,000*");
    expect(text).toContain("1. *Wow Villa 4BHK* · Neha · by 10 AM (LK-3)");
    expect(text.indexOf("CHECK-INS")).toBeLessThan(text.indexOf("CHECK-OUTS"));
  });

  it("says plainly when nothing is happening", () => {
    const text = formatDailyDigest({ day: "2026-12-24", checkIns: [], checkOuts: [] });
    expect(text).toContain("No check-ins tomorrow.");
    expect(text).toContain("No check-outs tomorrow.");
    expect(text).not.toContain("To collect");
  });
});

describe("digestRecipients", () => {
  it("reads login emails and WhatsApp numbers, once each", () => {
    expect(digestRecipients("Priya@Example.com, 98765 43210, +91 91234-56789,9876543210")).toEqual({
      emails: ["priya@example.com"],
      phones: ["919876543210", "919123456789"],
    });
  });
  it("means the whole team when unset", () => {
    expect(digestRecipients(undefined)).toBeNull();
    expect(digestRecipients("  , ")).toBeNull();
  });
});


describe("shortTime", () => {
  it("shortens a home's check-out time", () => {
    expect(shortTime("10:00 am")).toBe("10 AM");
    expect(shortTime("11:30 am")).toBe("11:30 AM");
    expect(shortTime(null)).toBe("10 AM");
  });
});

describe("formatMorningSummary", () => {
  it("lists arrivals, guests staying on and check-outs", () => {
    const text = formatMorningSummary({
      day: "2026-12-24",
      arriving: [{ home: "The Gather Villa", guest: "Shorya", code: "LK-A", source: "Direct", nights: 1, guests: 8 }],
      staying: [{ home: "Blue House", guest: "Nilay", code: "LK-B", night: 2, nights: 10, checkOut: "2027-01-02" }],
      leaving: [{ home: "The Gather Villa", guest: "Raahil", code: "LK-C", source: "Booking.com", nights: 1, guests: 1, checkOutBy: "11:00 am" }],
    });
    expect(text).toContain("☀️ *Good morning! Today at Lime Kraft Stays · Thu 24 Dec*");
    expect(text).toContain("*ARRIVING (1)*");
    expect(text).toContain("1. *Blue House* · Nilay · night 2 of 10 · leaves 2 Jan");
    expect(text).toContain("1. *The Gather Villa* · Raahil · by 11 AM (LK-C)");
  });
  it("says so when a day is empty", () => {
    const text = formatMorningSummary({ day: "2026-12-24", arriving: [], staying: [], leaving: [] });
    expect(text).toContain("Nobody arriving today.");
    expect(text).toContain("Nobody checking out today.");
  });
});
