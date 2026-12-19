import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { finalPayout, withheldTax } from "./payout";

describe("withheldTax", () => {
  it("withholds 5% of an Airbnb amount", () => {
    expect(withheldTax("AIRBNB", 5248.96)).toBe(262.45);
    expect(finalPayout({ total: 5248.96, platformFee: 0, hostTax: withheldTax("AIRBNB", 5248.96), otherCharges: 0 })).toBeCloseTo(4986.51, 2);
  });

  it("withholds nothing for other sources or empty amounts", () => {
    expect(withheldTax("BOOKING_COM", 5000)).toBe(0);
    expect(withheldTax("AIRBNB", 0)).toBe(0);
  });
});

describe("finalPayout", () => {
  it("takes platform fee, host tax and other charges off the total", () => {
    expect(finalPayout({ total: 10_000, platformFee: 1_500, hostTax: 270, otherCharges: 30 })).toBe(8_200);
  });

  it("accepts Prisma decimals", () => {
    const d = (n: string) => new Prisma.Decimal(n);
    expect(finalPayout({ total: d("3540.25"), platformFee: d("0"), hostTax: d("0"), otherCharges: d("0") })).toBe(3540.25);
  });
});
