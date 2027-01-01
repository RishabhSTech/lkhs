import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { finalPayout, withheldTax } from "./payout";

describe("withheldTax", () => {
  it("withholds 5% of the stay price, not of what the host earns", () => {
    // Stay price 10,000 less the 15.5% service fee leaves the host 8,450.
    expect(withheldTax("AIRBNB", 8450)).toBe(500);
    expect(finalPayout({ total: 8450, platformFee: 0, hostTax: withheldTax("AIRBNB", 8450), otherCharges: 0 })).toBe(7950);
    expect(withheldTax("AIRBNB", 10140)).toBe(600);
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
