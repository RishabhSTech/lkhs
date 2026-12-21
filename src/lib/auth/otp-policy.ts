// Pure rules for where a sign-in code may go and whether it may ever be
// shown on screen. Kept free of database and notification imports so they
// can be unit-tested directly (see otp-policy.test.ts).

/** No SMS/WhatsApp adapter exists yet: a code "sent" to a mobile number is
 * only written to the server log. Flip this once a real SMS provider is
 * wired into src/lib/notifications/provider.ts. */
export const SMS_IS_LIVE = false;

function looksLikeEmail(identifier: string) {
  return identifier.includes("@");
}

/** Whether a code for this identifier can actually reach its owner. */
export function canDeliverCodeTo(
  identifier: string,
  { emailLive, smsLive = SMS_IS_LIVE }: { emailLive: boolean; smsLive?: boolean },
) {
  return looksLikeEmail(identifier) ? emailLive : smsLive;
}

/** A sign-in code is only ever shown on screen outside production, as a
 * convenience for local development. In production an undelivered code
 * stays secret: showing it would let anyone who types someone else's
 * email or phone number sign in as them. */
export function mayRevealCode({ delivered, nodeEnv }: { delivered: boolean; nodeEnv: string | undefined }) {
  return !delivered && nodeEnv !== "production";
}
