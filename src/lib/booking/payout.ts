/** Share of an Airbnb payout that Airbnb withholds as tax before paying the host. */
export const AIRBNB_WITHHELD_TAX_RATE = 0.05;

/**
 * The tax a platform withholds from a payout, to 2 decimals. Only Airbnb
 * withholds today; every other source returns 0.
 */
export function withheldTax(source: string, amount: number): number {
  if (source !== "AIRBNB" || !(amount > 0)) return 0;
  return Math.round(amount * AIRBNB_WITHHELD_TAX_RATE * 100) / 100;
}

/**
 * What the host actually receives for a booking: the booking total less the
 * platform fee, host tax and other charges recorded on it. The single
 * definition behind every "Final payout" in the back office.
 */
export function finalPayout(r: {
  total: number | { toString(): string };
  platformFee: number | { toString(): string };
  hostTax: number | { toString(): string };
  otherCharges: number | { toString(): string };
}): number {
  return Number(r.total) - Number(r.platformFee) - Number(r.hostTax) - Number(r.otherCharges);
}
