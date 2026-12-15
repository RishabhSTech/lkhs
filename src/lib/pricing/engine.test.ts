import { describe, expect, it } from "vitest";
import type { PricingRule } from "@prisma/client";
import { parseISODate } from "@/lib/dates";
import {
  buildQuote,
  findGapNights,
  type DynamicPricingConfig,
  type DynamicPricingContext,
} from "./engine";

const d = parseISODate;
const today = d("2027-01-04"); // a Monday

const config: DynamicPricingConfig = {
  minPrice: null,
  maxPrice: null,
  demand: { highThreshold: 60, highMarkup: 20, lowThreshold: 20, lowDiscount: 10, lowWithinDays: 14 },
  gap: { maxNights: 2, discount: 15 },
};

function ctx(overrides: Partial<DynamicPricingContext> = {}): DynamicPricingContext {
  return { config, demandByDate: {}, gapNights: [], ...overrides };
}

function quote(checkIn: string, checkOut: string, extra: Partial<Parameters<typeof buildQuote>[0]> = {}) {
  return buildQuote({
    basePrice: 10_000,
    cleaningFee: 0,
    checkIn: d(checkIn),
    checkOut: d(checkOut),
    rules: [],
    today,
    ...extra,
  });
}

describe("findGapNights", () => {
  it("finds a one-night gap between two occupied nights", () => {
    const occupied = new Set(["2027-01-10", "2027-01-12"]);
    expect(findGapNights(occupied, d("2027-01-01"), d("2027-01-31"), 2)).toEqual(["2027-01-11"]);
  });

  it("ignores free runs longer than the limit", () => {
    const occupied = new Set(["2027-01-10", "2027-01-14"]);
    expect(findGapNights(occupied, d("2027-01-01"), d("2027-01-31"), 2)).toEqual([]);
    expect(findGapNights(occupied, d("2027-01-01"), d("2027-01-31"), 3)).toEqual([
      "2027-01-11", "2027-01-12", "2027-01-13",
    ]);
  });

  it("ignores runs that are only bounded on one side", () => {
    const occupied = new Set(["2027-01-10"]);
    expect(findGapNights(occupied, d("2027-01-01"), d("2027-01-31"), 2)).toEqual([]);
  });

  it("measures runs that straddle the window edge but only returns nights inside it", () => {
    const occupied = new Set(["2027-01-09", "2027-01-12"]);
    expect(findGapNights(occupied, d("2027-01-11"), d("2027-01-20"), 2)).toEqual(["2027-01-11"]);
  });
});

describe("buildQuote with dynamic pricing", () => {
  it("is unchanged when dynamic pricing is off", () => {
    expect(quote("2027-01-05", "2027-01-07").subtotal).toBe(20_000);
  });

  it("marks up nights when the rest of the portfolio is busy", () => {
    const q = quote("2027-01-05", "2027-01-07", {
      dynamic: ctx({ demandByDate: { "2027-01-05": 75, "2027-01-06": 50 } }),
    });
    expect(q.nights.map((n) => n.price)).toEqual([12_000, 10_000]);
    expect(q.nights[0].appliedRules).toEqual(["High demand +20%"]);
  });

  it("only discounts quiet nights that are close in", () => {
    const q = quote("2027-01-05", "2027-01-06", { dynamic: ctx({ demandByDate: { "2027-01-05": 0 } }) });
    expect(q.nights[0].price).toBe(9_000);

    const far = quote("2027-03-01", "2027-03-02", { dynamic: ctx({ demandByDate: { "2027-03-01": 0 } }) });
    expect(far.nights[0].price).toBe(10_000);
  });

  it("discounts gap nights and reports it as a discount", () => {
    const q = quote("2027-01-05", "2027-01-06", { dynamic: ctx({ gapNights: ["2027-01-05"] }) });
    expect(q.nights[0].price).toBe(8_500);
    expect(q.discount).toBe(1_500);
  });

  it("clamps to the min and max guardrails", () => {
    const floor = quote("2027-01-05", "2027-01-06", {
      dynamic: ctx({ config: { ...config, minPrice: 9_500 }, gapNights: ["2027-01-05"] }),
    });
    expect(floor.nights[0].price).toBe(9_500);
    expect(floor.nights[0].appliedRules).toContain("Minimum price");

    const ceiling = quote("2027-01-05", "2027-01-06", {
      dynamic: ctx({ config: { ...config, maxPrice: 11_000 }, demandByDate: { "2027-01-05": 100 } }),
    });
    expect(ceiling.nights[0].price).toBe(11_000);
  });

  it("stacks on top of rules, and date overrides still win", () => {
    const weekend = {
      id: "r1", propertyId: "p", name: "Weekend", type: "SATURDAY", adjustmentType: "PERCENT",
      adjustmentValue: 10, startDate: null, endDate: null, minNights: null, priority: 0,
      isActive: true, createdAt: new Date(),
    } as unknown as PricingRule;
    const q = quote("2027-01-09", "2027-01-11", {
      rules: [weekend],
      dailyRateOverrides: { "2027-01-10": 7_000 },
      dynamic: ctx({ demandByDate: { "2027-01-09": 80, "2027-01-10": 80 } }),
    });
    expect(q.nights.map((n) => n.price)).toEqual([13_200, 7_000]);
  });
});
