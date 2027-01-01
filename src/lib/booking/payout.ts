/**
 * India income tax Airbnb withholds from the guest's full stay price, not
 * from what the host earns. The rate depends on the tax details on the payout
 * account (airbnb.co.in/help/article/2883), so change it if those change.
 */
export const AIRBNB_WITHHELD_TAX_RATE = 0.05;
/** Airbnb's host service fee, used to get the stay price back from "You earn". */
export const AIRBNB_HOST_FEE_RATE = 0.155;

/**
 * The tax a platform withholds from a booking, to 2 decimals. `amount` is what
 * the host earns after the service fee ("You earn" in Airbnb's email). Only
 * Airbnb withholds today; every other source returns 0.
 */
export function withheldTax(source: string, amount: number): number {
  if (source !== "AIRBNB" || !(amount > 0)) return 0;
  const stayPrice = amount / (1 - AIRBNB_HOST_FEE_RATE);
  return Math.round(stayPrice * AIRBNB_WITHHELD_TAX_RATE * 100) / 100;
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
