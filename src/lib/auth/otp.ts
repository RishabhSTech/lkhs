import "server-only";
import { randomInt } from "node:crypto";
import { db } from "@/lib/db";
import { EMAIL_IS_LIVE, getNotificationProvider } from "@/lib/notifications/provider";
import { renderOtpEmailHtml } from "@/lib/notifications/templates";
import { canDeliverCodeTo, mayRevealCode } from "@/lib/auth/otp-policy";

const OTP_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

// Math.random() is not cryptographically secure - V8's PRNG state is
// predictable enough, given other outputs, to make guessing a sign-in code
// meaningfully easier than the 1-in-900000 the 6-digit space implies.
// crypto.randomInt is CSPRNG-backed and just as easy to call.
function generateCode() {
  return String(randomInt(100000, 1000000));
}

export function isEmail(identifier: string) {
  return identifier.includes("@");
}

/** Phones auto-capitalise the first letter and autofill can add a trailing
 * space - "Rishabh@x.com " must be the same account as "rishabh@x.com". */
export function normalizeIdentifier(identifier: string) {
  const trimmed = identifier.trim();
  return isEmail(trimmed) ? trimmed.toLowerCase() : trimmed;
}

export async function requestOtp(identifier: string) {
  const code = generateCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);

  await db.otpCode.create({
    data: { identifier, code, expiresAt },
  });

  const notifier = getNotificationProvider();
  const result = await notifier.send({
    channel: isEmail(identifier) ? "EMAIL" : "SMS",
    to: identifier,
    subject: "Your Lime Kraft sign-in code",
    body: `Your Lime Kraft verification code is ${code}. It expires in ${OTP_TTL_MINUTES} minutes.`,
    html: isEmail(identifier) ? renderOtpEmailHtml(code, OTP_TTL_MINUTES) : undefined,
    templateKey: "OTP",
  });

  // A code only ever comes back in the API response outside production, as
  // a local-development convenience. In production an undelivered code
  // stays secret - returning it would let anyone who types another person's
  // email or phone number sign in as them.
  const delivered = canDeliverCodeTo(identifier, { emailLive: EMAIL_IS_LIVE }) && result.status === "SENT";
  return {
    delivered,
    devCode: mayRevealCode({ delivered, nodeEnv: process.env.NODE_ENV }) ? code : null,
    expiresAt,
  };
}

/** False in production for any identifier we can't deliver a code to
 * (today: every mobile number, since there's no SMS provider). Outside
 * production everything is allowed so local sign-in keeps working. */
export function signInAllowedFor(identifier: string) {
  if (process.env.NODE_ENV !== "production") return true;
  return canDeliverCodeTo(identifier, { emailLive: EMAIL_IS_LIVE });
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "EXPIRED" | "INVALID" | "TOO_MANY_ATTEMPTS" };

export async function verifyOtp(
  identifier: string,
  code: string,
): Promise<VerifyResult> {
  const record = await db.otpCode.findFirst({
    where: { identifier, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!record) return { ok: false, reason: "INVALID" };
  if (record.attempts >= MAX_ATTEMPTS) {
    return { ok: false, reason: "TOO_MANY_ATTEMPTS" };
  }
  if (record.expiresAt < new Date()) return { ok: false, reason: "EXPIRED" };

  if (record.code !== code) {
    await db.otpCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    return { ok: false, reason: "INVALID" };
  }

  await db.otpCode.update({
    where: { id: record.id },
    data: { consumedAt: new Date() },
  });
  return { ok: true };
}

/** Finds or creates the user behind an identifier - no passwords involved.
 * Also claims any Guest rows created anonymously (e.g. a booking made before
 * this identifier had an account) so past trips show up immediately under
 * the new account rather than staying orphaned. */
export async function findOrCreateUser(
  identifier: string,
  name?: string,
  avatarUrl?: string | null,
) {
  identifier = normalizeIdentifier(identifier);
  // Case-insensitive so accounts saved before normalisation (or by an admin
  // typing "Name@Domain.com") still match.
  const where = isEmail(identifier)
    ? { email: { equals: identifier, mode: "insensitive" as const } }
    : { phone: identifier };

  const existing = await db.user.findFirst({ where, orderBy: { createdAt: "asc" } });
  const user = existing
    ? !existing.avatarUrl && avatarUrl
      ? await db.user.update({ where: { id: existing.id }, data: { avatarUrl } })
      : existing
    : await db.user.create({
        data: {
          name: name ?? identifier.split("@")[0],
          role: "GUEST",
          avatarUrl: avatarUrl ?? undefined,
          ...(isEmail(identifier) ? { email: identifier } : { phone: identifier }),
        },
      });

  await db.guest.updateMany({
    where: { userId: null, ...where },
    data: { userId: user.id },
  });

  return user;
}
