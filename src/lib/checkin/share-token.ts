import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Tokens for the check-in share link and for a guest's own entry.
 *
 * The lead guest's page lives at /checkin/<booking code> and can see the
 * whole party. The share link the lead forwards to the group must NOT carry
 * the booking code, or anyone in the group chat could open the lead's page.
 * So it carries `<reservationId>.<signature>` instead, which only lets a
 * person add their own ID. An edit token does the same for one guest row,
 * so someone who just added their ID can fix a typo and nothing else.
 */

const SHARE_PURPOSE = "checkin-share:v1";
const GUEST_PURPOSE = "checkin-guest:v1";

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is not set");
  return value;
}

function sign(purpose: string, id: string): string {
  return createHmac("sha256", secret()).update(`${purpose}:${id}`).digest("base64url").slice(0, 24);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const ID_PATTERN = /^[A-Za-z0-9_-]{6,60}$/;

export function makeShareToken(reservationId: string): string {
  return `${reservationId}.${sign(SHARE_PURPOSE, reservationId)}`;
}

/** The reservation id inside a valid share token, else null. */
export function readShareToken(token: string): string | null {
  const [id, signature, extra] = token.split(".");
  if (!id || !signature || extra !== undefined || !ID_PATTERN.test(id)) return null;
  return safeEqual(signature, sign(SHARE_PURPOSE, id)) ? id : null;
}

/** Booking codes look like LK-2026K283; share tokens always contain a dot. */
export function looksLikeShareToken(ref: string): boolean {
  return ref.includes(".");
}

export function makeGuestEditToken(guestId: string): string {
  return sign(GUEST_PURPOSE, guestId);
}

export function isGuestEditToken(guestId: string, token: string | null | undefined): boolean {
  if (!token) return false;
  return safeEqual(token, makeGuestEditToken(guestId));
}
