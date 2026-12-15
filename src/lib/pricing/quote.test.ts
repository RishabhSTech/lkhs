import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { quoteProperty } from "./quote";

/**
 * Runs against the real database, like the booking tests: gap-night pricing
 * depends on InventoryNight rows, so it is checked end to end. Demand is
 * switched off here because it depends on the rest of the (shared) portfolio.
 */
describe("quoteProperty - dynamic pricing", () => {
  const marker = `vitest-dynamic-${Date.now()}`;
  let propertyId: string;

  async function load() {
    return db.property.findUniqueOrThrow({ where: { id: propertyId }, include: { pricingRules: true } });
  }

  beforeAll(async () => {
    const property = await db.property.create({
      data: {
        slug: marker,
        name: `Test property ${marker}`,
        description: "Fixture property created by the dynamic pricing test.",
        locationArea: "Test Area",
        addressLine: "1 Test Lane",
        maxGuests: 2,
        bedrooms: 1,
        bathrooms: 1,
        beds: 1,
        basePrice: 2000,
        units: { create: [{ name: "Unit A", maxGuests: 2, bedrooms: 1, bathrooms: 1, beds: 1 }] },
      },
      include: { units: true },
    });
    propertyId = property.id;
    const unitId = property.units[0].id;
    // Blocks on the 10th and 12th leave the 11th stranded.
    await db.inventoryNight.createMany({
      data: ["2031-05-10", "2031-05-12"].map((d) => ({ unitId, date: parseISODate(d), blockReason: "test" })),
    });
  });

  afterAll(async () => {
    if (propertyId) await db.property.delete({ where: { id: propertyId } });
  });

  it("charges the plain base rate while dynamic pricing is off", async () => {
    const quote = await quoteProperty(await load(), parseISODate("2031-05-11"), parseISODate("2031-05-12"));
    expect(quote.subtotal).toBe(2000);
  });

  it("discounts a stranded gap night and respects the price floor", async () => {
    await db.dynamicPricing.create({
      data: { propertyId, isEnabled: true, demandEnabled: false, gapMaxNights: 1, gapDiscount: 15 },
    });
    const gap = await quoteProperty(await load(), parseISODate("2031-05-11"), parseISODate("2031-05-12"));
    expect(gap.nights[0].price).toBe(1700);
    expect(gap.nights[0].appliedRules).toEqual(["Gap night -15%"]);

    const open = await quoteProperty(await load(), parseISODate("2031-05-20"), parseISODate("2031-05-21"));
    expect(open.nights[0].price).toBe(2000);

    await db.dynamicPricing.update({ where: { propertyId }, data: { minPrice: 1900 } });
    const floored = await quoteProperty(await load(), parseISODate("2031-05-11"), parseISODate("2031-05-12"));
    expect(floored.nights[0].price).toBe(1900);
  });
});
