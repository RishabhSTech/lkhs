import "server-only";
import type { DynamicPricing, PricingRule } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, toISODate } from "@/lib/dates";
import {
  buildQuote,
  findGapNights,
  type DynamicPricingConfig,
  type DynamicPricingContext,
  type Quote,
} from "@/lib/pricing/engine";
import {
  DEFAULT_DYNAMIC_PRICING,
  type DynamicPricingSettings,
} from "@/lib/pricing/settings";

/** Plain-number settings for the admin editor, falling back to defaults. */
export function toEditorSettings(row: DynamicPricing | null | undefined): DynamicPricingSettings {
  if (!row) return DEFAULT_DYNAMIC_PRICING;
  return {
    isEnabled: row.isEnabled,
    minPrice: row.minPrice == null ? null : Number(row.minPrice),
    maxPrice: row.maxPrice == null ? null : Number(row.maxPrice),
    demandEnabled: row.demandEnabled,
    highDemandThreshold: row.highDemandThreshold,
    highDemandMarkup: Number(row.highDemandMarkup),
    lowDemandThreshold: row.lowDemandThreshold,
    lowDemandDiscount: Number(row.lowDemandDiscount),
    lowDemandWithinDays: row.lowDemandWithinDays,
    gapEnabled: row.gapEnabled,
    gapMaxNights: row.gapMaxNights,
    gapDiscount: Number(row.gapDiscount),
  };
}

export function toDynamicConfig(row: DynamicPricing): DynamicPricingConfig {
  return {
    minPrice: row.minPrice == null ? null : Number(row.minPrice),
    maxPrice: row.maxPrice == null ? null : Number(row.maxPrice),
    demand: row.demandEnabled
      ? {
          highThreshold: row.highDemandThreshold,
          highMarkup: Number(row.highDemandMarkup),
          lowThreshold: row.lowDemandThreshold,
          lowDiscount: Number(row.lowDemandDiscount),
          lowWithinDays: row.lowDemandWithinDays,
        }
      : null,
    gap: row.gapEnabled ? { maxNights: row.gapMaxNights, discount: Number(row.gapDiscount) } : null,
  };
}

/**
 * % of our other live, operating homes booked on each night in [from, to).
 * Used as the demand signal: when the rest of the portfolio fills up, the
 * remaining home can charge more.
 */
async function portfolioDemand(propertyId: string, from: Date, to: Date) {
  const otherUnits = {
    propertyId: { not: propertyId },
    property: { status: "ACTIVE" as const, excludeFromBackOffice: false },
  };
  const [unitCount, booked] = await Promise.all([
    db.unit.count({ where: otherUnits }),
    db.inventoryNight.groupBy({
      by: ["date"],
      where: { date: { gte: from, lt: to }, reservationId: { not: null }, unit: otherUnits },
      _count: { _all: true },
    }),
  ]);
  if (unitCount === 0) return {};
  return Object.fromEntries(
    booked.map((row) => [toISODate(row.date), Math.round((row._count._all / unitCount) * 100)]),
  );
}

/** Nights in [from, to) where every unit of this property is booked or blocked. */
async function occupiedNights(propertyId: string, from: Date, to: Date) {
  const [unitCount, nights] = await Promise.all([
    db.unit.count({ where: { propertyId } }),
    db.inventoryNight.groupBy({
      by: ["date"],
      where: { date: { gte: from, lt: to }, unit: { propertyId } },
      _count: { _all: true },
    }),
  ]);
  return new Set(
    nights.filter((n) => unitCount > 0 && n._count._all >= unitCount).map((n) => toISODate(n.date)),
  );
}

/** Signals for dynamic pricing over [from, to), or null when it is switched off. */
export async function loadDynamicContext(
  propertyId: string,
  from: Date,
  to: Date,
  settings?: DynamicPricing | null,
): Promise<DynamicPricingContext | null> {
  const row = settings !== undefined
    ? settings
    : await db.dynamicPricing.findUnique({ where: { propertyId } });
  if (!row?.isEnabled) return null;

  const config = toDynamicConfig(row);
  const gapReach = config.gap?.maxNights ?? 0;

  const [demandByDate, occupied] = await Promise.all([
    config.demand ? portfolioDemand(propertyId, from, to) : Promise.resolve({}),
    config.gap
      ? occupiedNights(propertyId, addDays(from, -gapReach - 1), addDays(to, gapReach + 1))
      : Promise.resolve(new Set<string>()),
  ]);

  return {
    config,
    demandByDate,
    gapNights: config.gap ? findGapNights(occupied, from, to, config.gap.maxNights) : [],
  };
}

type PricedProperty = {
  id: string;
  basePrice: unknown;
  cleaningFee: unknown;
  pricingRules: PricingRule[];
};

/**
 * The one way to price a stay: base rate, active rules, dynamic pricing and
 * per-date overrides, all loaded for [checkIn, checkOut).
 */
export async function quoteProperty(
  property: PricedProperty,
  checkIn: Date,
  checkOut: Date,
  options: { cleaningFee?: number } = {},
): Promise<Quote> {
  const [overrides, dynamic] = await Promise.all([
    db.dailyRate.findMany({ where: { propertyId: property.id, date: { gte: checkIn, lt: checkOut } } }),
    loadDynamicContext(property.id, checkIn, checkOut),
  ]);

  return buildQuote({
    basePrice: Number(property.basePrice),
    cleaningFee: options.cleaningFee ?? Number(property.cleaningFee),
    checkIn,
    checkOut,
    rules: property.pricingRules.filter((r) => r.isActive),
    dailyRateOverrides: Object.fromEntries(overrides.map((o) => [toISODate(o.date), Number(o.price)])),
    dynamic,
  });
}
