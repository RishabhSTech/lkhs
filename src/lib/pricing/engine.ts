import type { PricingRule } from "@prisma/client";
import { addDays, eachNight, isWeekendNight, parseISODate, toISODate, todayUTC } from "@/lib/dates";

export type NightPrice = {
  date: string;
  basePrice: number;
  price: number;
  appliedRules: string[];
};

export type QuoteInput = {
  basePrice: number;
  cleaningFee: number;
  checkIn: Date;
  checkOut: Date;
  rules: PricingRule[];
  /** Explicit per-date overrides keyed by ISO date; these win over rules. */
  dailyRateOverrides?: Record<string, number>;
  /** Automatic demand/gap adjustments, applied after rules. */
  dynamic?: DynamicPricingContext | null;
  taxRate?: number;
  /** Injectable "today" so tests are deterministic. */
  today?: Date;
};

/** Plain-number version of the DynamicPricing row (percentages as 15 = 15%). */
export type DynamicPricingConfig = {
  minPrice: number | null;
  maxPrice: number | null;
  demand: {
    highThreshold: number;
    highMarkup: number;
    lowThreshold: number;
    lowDiscount: number;
    lowWithinDays: number;
  } | null;
  gap: { maxNights: number; discount: number } | null;
};

export type DynamicPricingContext = {
  config: DynamicPricingConfig;
  /** % (0-100) of the other operating homes booked, keyed by ISO date. */
  demandByDate: Record<string, number>;
  /** ISO dates that sit in a short free run between two occupied nights. */
  gapNights: string[];
};

export const DEMAND_HIGH_LABEL = "High demand";
export const DEMAND_LOW_LABEL = "Quiet night";
export const GAP_NIGHT_LABEL = "Gap night";
export const FLOOR_LABEL = "Minimum price";
export const CEILING_LABEL = "Maximum price";

export type Quote = {
  nights: NightPrice[];
  nightCount: number;
  subtotal: number;
  averageNightlyRate: number;
  cleaningFee: number;
  discount: number;
  taxes: number;
  total: number;
};

const GST_RATE = 0.12;
const DAY_MS = 86_400_000;

/**
 * Free nights that are hard to sell because they are trapped between two
 * occupied nights, e.g. a single Tuesday between a weekend stay and a
 * Wednesday arrival. Only runs bounded on BOTH sides count, and only within
 * [from, to). `occupied` holds ISO dates of booked or blocked nights.
 */
export function findGapNights(
  occupied: Set<string>,
  from: Date,
  to: Date,
  maxNights: number,
): string[] {
  if (maxNights < 1) return [];
  const gaps: string[] = [];
  const fromISO = toISODate(from);
  const toISO = toISODate(to);
  // Look just past the window so runs that straddle its edges are measured whole.
  const scanFrom = addDays(from, -maxNights);
  const scanTo = addDays(to, maxNights);

  let run: string[] = [];
  let boundedBefore = false;
  for (let d = scanFrom; d <= scanTo; d = addDays(d, 1)) {
    const iso = toISODate(d);
    if (occupied.has(iso)) {
      if (boundedBefore && run.length > 0 && run.length <= maxNights) {
        for (const n of run) if (n >= fromISO && n < toISO) gaps.push(n);
      }
      run = [];
      boundedBefore = true;
    } else {
      run.push(iso);
      if (run.length > maxNights) boundedBefore = false;
    }
  }
  return gaps;
}

/** The demand/gap step for one night. Returns the new price and labels. */
export function applyDynamic(
  price: number,
  iso: string,
  today: Date,
  ctx: DynamicPricingContext,
  gapSet: Set<string>,
): { price: number; labels: string[] } {
  const { config } = ctx;
  const labels: string[] = [];
  let next = price;

  if (config.demand) {
    const occupancy = ctx.demandByDate[iso];
    const daysOut = Math.round((parseISODate(iso).getTime() - today.getTime()) / DAY_MS);
    if (occupancy !== undefined && occupancy >= config.demand.highThreshold && config.demand.highMarkup) {
      next += (next * config.demand.highMarkup) / 100;
      labels.push(`${DEMAND_HIGH_LABEL} +${config.demand.highMarkup}%`);
    } else if (
      occupancy !== undefined &&
      occupancy < config.demand.lowThreshold &&
      daysOut >= 0 &&
      daysOut <= config.demand.lowWithinDays &&
      config.demand.lowDiscount
    ) {
      next -= (next * config.demand.lowDiscount) / 100;
      labels.push(`${DEMAND_LOW_LABEL} -${config.demand.lowDiscount}%`);
    }
  }

  if (config.gap && config.gap.discount && gapSet.has(iso)) {
    next -= (next * config.gap.discount) / 100;
    labels.push(`${GAP_NIGHT_LABEL} -${config.gap.discount}%`);
  }

  if (config.minPrice != null && next < config.minPrice) {
    next = config.minPrice;
    labels.push(FLOOR_LABEL);
  } else if (config.maxPrice != null && next > config.maxPrice) {
    next = config.maxPrice;
    labels.push(CEILING_LABEL);
  }

  return { price: next, labels };
}

function ruleApplies(
  rule: PricingRule,
  night: Date,
  nightCount: number,
  daysUntilCheckIn: number,
): boolean {
  if (!rule.isActive) return false;

  const withinWindow =
    (!rule.startDate || night >= new Date(rule.startDate)) &&
    (!rule.endDate || night <= new Date(rule.endDate));

  switch (rule.type) {
    case "WEEKEND":
      return isWeekendNight(night);
    case "FRIDAY":
      return night.getUTCDay() === 5;
    case "SATURDAY":
      return night.getUTCDay() === 6;
    case "HOLIDAY":
    case "HIGH_DEMAND":
    case "CUSTOM_RANGE":
      return Boolean(rule.startDate && rule.endDate) && withinWindow;
    case "LONG_STAY":
      return nightCount >= (rule.minNights ?? 7);
    case "LAST_MINUTE":
      return daysUntilCheckIn <= (rule.minNights ?? 3);
    default:
      return false;
  }
}

function applyAdjustment(price: number, rule: PricingRule): number {
  const value = Number(rule.adjustmentValue);
  return rule.adjustmentType === "PERCENT"
    ? price + (price * value) / 100
    : price + value;
}

/**
 * Prices each night independently: explicit DailyRate overrides win outright,
 * otherwise active rules stack in priority order on top of the base price,
 * then dynamic pricing (demand, gap nights) adjusts the result and the
 * min/max guardrails clamp it.
 */
export function buildQuote({
  basePrice,
  cleaningFee,
  checkIn,
  checkOut,
  rules,
  dailyRateOverrides = {},
  dynamic = null,
  taxRate = GST_RATE,
  today = todayUTC(),
}: QuoteInput): Quote {
  const nightDates = eachNight(checkIn, checkOut);
  const nightCount = nightDates.length;
  const daysUntilCheckIn = Math.max(
    0,
    Math.round((checkIn.getTime() - Date.now()) / 86_400_000),
  );

  const sortedRules = [...rules].sort((a, b) => b.priority - a.priority);
  const gapSet = new Set(dynamic?.gapNights ?? []);

  const nights: NightPrice[] = nightDates.map((night) => {
    const iso = toISODate(night);
    const override = dailyRateOverrides[iso];

    if (override !== undefined) {
      return {
        date: iso,
        basePrice,
        price: override,
        appliedRules: ["Custom rate"],
      };
    }

    let price = basePrice;
    const appliedRules: string[] = [];

    for (const rule of sortedRules) {
      if (ruleApplies(rule, night, nightCount, daysUntilCheckIn)) {
        price = applyAdjustment(price, rule);
        appliedRules.push(rule.name);
      }
    }

    if (dynamic) {
      const adjusted = applyDynamic(price, iso, today, dynamic, gapSet);
      price = adjusted.price;
      appliedRules.push(...adjusted.labels);
    }

    return { date: iso, basePrice, price: Math.round(price), appliedRules };
  });

  const grossSubtotal = nights.reduce((sum, n) => sum + n.price, 0);
  const undiscounted = nights.reduce(
    (sum, n) => sum + Math.max(n.price, n.basePrice),
    0,
  );
  const discount = Math.max(0, undiscounted - grossSubtotal);

  const taxes = Math.round((grossSubtotal + cleaningFee) * taxRate);
  const total = grossSubtotal + cleaningFee + taxes;

  return {
    nights,
    nightCount,
    subtotal: grossSubtotal,
    averageNightlyRate: nightCount ? Math.round(grossSubtotal / nightCount) : 0,
    cleaningFee,
    discount,
    taxes,
    total,
  };
}
