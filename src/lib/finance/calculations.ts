import type {
  BookingSource,
  Prisma,
  Transaction,
  TransactionCategory,
  TransactionType,
} from "@prisma/client";
import { bucketKey, periodBuckets, type Period } from "@/lib/finance/period";

/**
 * Every figure here is derived from Transaction rows - nothing is read from a
 * stored total. Refundable security deposits are tracked as DEPOSIT_IN /
 * DEPOSIT_OUT and deliberately excluded from expenses and NOI.
 */

export type TxWithCategory = Transaction & { category: TransactionCategory };

/**
 * The exact fields `buildPL`/`buildCapitalPosition`/`buildMonthlySeries`
 * read off a transaction - `amount`, `type`, `date`,
 * `category.name`/`.isRefundableDeposit`. Deliberately a plain structural
 * type (not tied to any one Prisma query) rather than `TxWithCategory`, so a
 * caller can `select` just these fields instead of the full row; any wider
 * fetch - `TxWithCategory`, or a query using `PL_TRANSACTION_SELECT` below -
 * is still assignable here, so nothing already passing a full row needs to
 * change.
 */
type PLInput = {
  amount: Transaction["amount"];
  type: Transaction["type"];
  date: Transaction["date"];
  category: {
    name: TransactionCategory["name"];
    isRefundableDeposit: TransactionCategory["isRefundableDeposit"];
  };
};

/**
 * Prisma filter for the tax rows a booking posts. Expense lists leave them
 * out: reports already count them with the fees.
 */
export const withheldTaxEntries = {
  reservationId: { not: null },
  category: { name: "Host Tax" },
} satisfies Prisma.TransactionWhereInput;

/** `PLInput` plus `reservation.source`, the extra field `buildChannelProfitability` needs. */
type ChannelInput = PLInput & {
  reservation: { source: BookingSource } | null;
};

/**
 * A `select` covering every field any build*() function in this file reads,
 * for callers that want one query to feed several of them at once. Lighter
 * than `include: { category: true }`, which pulls every scalar on both
 * Transaction and TransactionCategory (description, paymentMethod,
 * recurringExpenseId, category.group, ...) for figures that only ever
 * reduce over a handful of fields.
 */
export const PL_TRANSACTION_SELECT = {
  amount: true,
  type: true,
  date: true,
  category: { select: { name: true, isRefundableDeposit: true } },
  reservation: { select: { source: true } },
} satisfies Prisma.TransactionSelect;

export type PLTransaction = Prisma.TransactionGetPayload<{
  select: typeof PL_TRANSACTION_SELECT;
}>;

/** The revenue category a booking's stay itself is posted under. */
export const STAY_REVENUE_CATEGORY = "Accommodation";

const REVENUE_TYPES: TransactionType[] = ["REVENUE"];
const FEE_TYPES: TransactionType[] = ["OTA_FEE", "PAYMENT_FEE"];
const EXPENSE_TYPES: TransactionType[] = ["EXPENSE"];
const INVESTMENT_TYPES: TransactionType[] = ["INVESTMENT"];

/** The expense category a booking site's withheld tax is posted under. */
export const HOST_TAX_CATEGORY = "Host Tax";

/**
 * Tax the booking site keeps back from a payout. It is stored as an expense,
 * but reports count it with the fees: it never reaches us.
 */
function isHostTax(t: PLInput): boolean {
  return t.type === "EXPENSE" && t.category.name === HOST_TAX_CATEGORY;
}

function isDeduction(t: PLInput): boolean {
  return FEE_TYPES.includes(t.type) || isHostTax(t);
}

function sum(txs: PLInput[]): number {
  return txs.reduce((total, t) => total + Number(t.amount), 0);
}

function byTypes(txs: PLInput[], types: TransactionType[]) {
  return txs.filter((t) => types.includes(t.type));
}

export type PLStatement = {
  grossRevenue: number;
  /** Gross revenue split by category - the stay itself vs extras (mattress, other flats...). */
  revenueByCategory: { name: string; amount: number }[];
  otaFees: number;
  paymentFees: number;
  /** Tax withheld from payouts by booking sites. */
  hostTax: number;
  /** What actually reaches us: gross less fees and withheld tax. */
  netRevenue: number;
  /** Running costs plus setup/investment spend - both come out of earnings. */
  operatingExpenses: number;
  /** The setup/investment part of `operatingExpenses`, shown so it can be called out. */
  setupCosts: number;
  expensesByCategory: { name: string; amount: number }[];
  netOperatingIncome: number;
  /** Refundable deposits - held, not earned/spent. Shown separately. */
  depositsHeld: number;
};

export function buildPL(txs: PLInput[]): PLStatement {
  const revenueTxs = byTypes(txs, REVENUE_TYPES);
  const grossRevenue = sum(revenueTxs);
  const revenueGrouped = new Map<string, number>();
  for (const t of revenueTxs) {
    revenueGrouped.set(t.category.name, (revenueGrouped.get(t.category.name) ?? 0) + Number(t.amount));
  }
  const otaFees = sum(txs.filter((t) => t.type === "OTA_FEE"));
  const paymentFees = sum(txs.filter((t) => t.type === "PAYMENT_FEE"));
  const hostTax = sum(txs.filter(isHostTax));
  const netRevenue = grossRevenue - otaFees - paymentFees - hostTax;

  // Setup/investment spend is paid back out of earnings, so it counts as an
  // expense in the period it's booked. Deposits stay out (they're refundable).
  const expenseTxs = byTypes(txs, [...EXPENSE_TYPES, ...INVESTMENT_TYPES]).filter((t) => !isHostTax(t));
  const operatingExpenses = sum(expenseTxs);
  const setupCosts = sum(byTypes(txs, INVESTMENT_TYPES));

  const grouped = new Map<string, number>();
  for (const t of expenseTxs) {
    grouped.set(
      t.category.name,
      (grouped.get(t.category.name) ?? 0) + Number(t.amount),
    );
  }

  const depositsIn = sum(txs.filter((t) => t.type === "DEPOSIT_IN"));
  const depositsOut = sum(txs.filter((t) => t.type === "DEPOSIT_OUT"));

  return {
    grossRevenue,
    revenueByCategory: [...revenueGrouped.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount),
    otaFees,
    paymentFees,
    hostTax,
    netRevenue,
    operatingExpenses,
    setupCosts,
    expensesByCategory: [...grouped.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount),
    netOperatingIncome: netRevenue - operatingExpenses,
    depositsHeld: depositsIn - depositsOut,
  };
}

/** Everything taken out of a payout before it reaches us. */
export function totalFees(pl: Pick<PLStatement, "otaFees" | "paymentFees" | "hostTax">): number {
  return pl.otaFees + pl.paymentFees + pl.hostTax;
}

/** Fees and withheld tax plus running costs. */
export function totalCosts(
  pl: Pick<PLStatement, "otaFees" | "paymentFees" | "hostTax" | "operatingExpenses">,
): number {
  return totalFees(pl) + pl.operatingExpenses;
}

/** Revenue that is not the stay itself: mattresses, bookings passed to other flats, etc. */
export function extrasRevenue(pl: Pick<PLStatement, "revenueByCategory">): number {
  return pl.revenueByCategory
    .filter((c) => c.name !== STAY_REVENUE_CATEGORY)
    .reduce((total, c) => total + c.amount, 0);
}

export type CapitalPosition = {
  totalFundsDeployed: number;
  cumulativeNetEarnings: number;
  capitalRecoveredPercent: number;
  remainingToRecover: number;
  roiPercent: number;
};

/**
 * Funds deployed counts INVESTMENT plus refundable security deposits paid out
 * (cash is genuinely tied up), even though deposits are recoverable later.
 */
export function buildCapitalPosition(txs: PLInput[]): CapitalPosition {
  const investment = sum(byTypes(txs, INVESTMENT_TYPES));
  const refundableDeposits = sum(
    txs.filter((t) => t.type === "DEPOSIT_OUT" && t.category.isRefundableDeposit),
  );
  const totalFundsDeployed = investment + refundableDeposits;

  // Earnings before setup spend: setup now reduces NOI, so add it back here or
  // recovery would count the same money twice.
  const { netOperatingIncome, setupCosts } = buildPL(txs);
  const cumulativeNetEarnings = netOperatingIncome + setupCosts;

  const capitalRecoveredPercent =
    totalFundsDeployed > 0
      ? (cumulativeNetEarnings / totalFundsDeployed) * 100
      : 0;

  return {
    totalFundsDeployed,
    cumulativeNetEarnings,
    capitalRecoveredPercent: Math.max(0, capitalRecoveredPercent),
    // Nothing deployed means nothing to recover - a loss isn't capital.
    remainingToRecover:
      totalFundsDeployed > 0 ? Math.max(0, totalFundsDeployed - cumulativeNetEarnings) : 0,
    roiPercent: capitalRecoveredPercent,
  };
}

export type ChannelProfitability = {
  source: BookingSource;
  grossRevenue: number;
  fees: number;
  netRevenue: number;
  sharePercent: number;
};

/**
 * Attributes revenue and its fees to the booking channel via the linked
 * reservation. Transactions with no reservation (e.g. manual adjustments)
 * fall into OTHER.
 */
export function buildChannelProfitability(
  txs: ChannelInput[],
): ChannelProfitability[] {
  const map = new Map<BookingSource, { gross: number; fees: number }>();

  for (const t of txs) {
    const isRevenue = REVENUE_TYPES.includes(t.type);
    const isFee = isDeduction(t);
    if (!isRevenue && !isFee) continue;

    const source: BookingSource = t.reservation?.source ?? "OTHER";
    const entry = map.get(source) ?? { gross: 0, fees: 0 };
    if (isRevenue) entry.gross += Number(t.amount);
    else entry.fees += Number(t.amount);
    map.set(source, entry);
  }

  const rows = [...map.entries()].map(([source, { gross, fees }]) => ({
    source,
    grossRevenue: gross,
    fees,
    netRevenue: gross - fees,
    sharePercent: 0,
  }));

  const totalNet = rows.reduce((s, r) => s + r.netRevenue, 0);
  for (const row of rows) {
    row.sharePercent = totalNet > 0 ? (row.netRevenue / totalNet) * 100 : 0;
  }

  return rows.sort((a, b) => b.netRevenue - a.netRevenue);
}

export type BreakEven = {
  monthlyFixedCosts: number;
  variableCostRatio: number;
  breakEvenRevenue: number;
  currentRevenue: number;
  surplus: number;
};

/**
 * Fixed costs come from recurring expense totals; the variable ratio is the
 * share of gross revenue consumed by fees and withheld tax.
 */
export function buildBreakEven(
  txs: PLInput[],
  monthlyFixedCosts: number,
): BreakEven {
  const grossRevenue = sum(byTypes(txs, REVENUE_TYPES));
  const fees = sum(txs.filter(isDeduction));
  const variableCostRatio = grossRevenue > 0 ? fees / grossRevenue : 0;

  const breakEvenRevenue =
    variableCostRatio < 1 ? monthlyFixedCosts / (1 - variableCostRatio) : 0;

  return {
    monthlyFixedCosts,
    variableCostRatio,
    breakEvenRevenue,
    currentRevenue: grossRevenue,
    surplus: grossRevenue - breakEvenRevenue,
  };
}

export type MonthlySeriesPoint = {
  month: string;
  revenue: number;
  expenses: number;
  net: number;
};

export function buildMonthlySeries(
  txs: PLInput[],
  months: Date[],
): MonthlySeriesPoint[] {
  return months.map((monthStart) => {
    const y = monthStart.getUTCFullYear();
    const m = monthStart.getUTCMonth();
    const inMonth = txs.filter((t) => {
      const d = new Date(t.date);
      return d.getUTCFullYear() === y && d.getUTCMonth() === m;
    });

    const pl = buildPL(inMonth);
    return {
      month: monthStart.toISOString().slice(0, 7),
      revenue: pl.grossRevenue,
      expenses: totalCosts(pl),
      net: pl.netOperatingIncome,
    };
  });
}

/**
 * Revenue/expense/net per bucket across a reporting period - days for short
 * windows, months for long ones. `month` holds the bucket key ("2026-11-23"
 * or "2026-11") so the existing chart shape is unchanged.
 */
export function buildPeriodSeries(txs: PLInput[], period: Period): MonthlySeriesPoint[] {
  const byKey = new Map<string, PLInput[]>();
  for (const t of txs) {
    const key = bucketKey(new Date(t.date), period.bucket);
    const list = byKey.get(key);
    if (list) list.push(t);
    else byKey.set(key, [t]);
  }
  return periodBuckets(period).map((start) => {
    const key = bucketKey(start, period.bucket);
    const pl = buildPL(byKey.get(key) ?? []);
    return {
      month: key,
      revenue: pl.grossRevenue,
      expenses: totalCosts(pl),
      net: pl.netOperatingIncome,
    };
  });
}

export type BudgetVariance = {
  category: string;
  budget: number;
  actual: number;
  variance: number;
  isOverBudget: boolean;
};

export function buildBudgetVariance(
  txs: TxWithCategory[],
  budgets: { categoryId: string; categoryName: string; amount: number }[],
): BudgetVariance[] {
  return budgets.map((b) => {
    const actual = sum(
      txs.filter((t) => t.categoryId === b.categoryId && t.type === "EXPENSE"),
    );
    return {
      category: b.categoryName,
      budget: b.amount,
      actual,
      variance: b.amount - actual,
      isOverBudget: actual > b.amount,
    };
  });
}
