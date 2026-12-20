import { parseISODate } from "@/lib/dates";

/**
 * Every report reads Transaction.date, so counting an expense in a different
 * month means moving `date` there and remembering when it was really paid in
 * `paidOn`. No count-in month (or the same month as the payment) leaves the
 * expense dated by the day it was paid.
 *
 * @param paidISO    YYYY-MM-DD the money actually left
 * @param countMonth YYYY-MM the books should count it in, if different
 */
export function resolveExpenseDates(
  paidISO: string,
  countMonth?: string | null,
): { date: Date; paidOn: Date | null } {
  const paid = parseISODate(paidISO);
  if (!countMonth || countMonth === paidISO.slice(0, 7)) return { date: paid, paidOn: null };
  return { date: parseISODate(`${countMonth}-01`), paidOn: paid };
}
