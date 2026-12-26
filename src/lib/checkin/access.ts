import "server-only";
import { db } from "@/lib/db";
import { looksLikeShareToken, readShareToken } from "./share-token";

/**
 * Who is on the other end of a check-in request.
 * - "lead": opened /checkin/<booking code>, the link in the booking emails.
 *   Can fill their own details, add, fix and remove the rest of the party.
 * - "guest": opened the share link the lead forwarded. Can only add their own
 *   ID (and fix the entry they just added), and sees nobody else's details.
 */
export type CheckinScope = "lead" | "guest";

const reservationSelect = {
  id: true,
  code: true,
  status: true,
  adults: true,
  children: true,
  checkIn: true,
  propertyId: true,
} as const;

export function safeDecode(ref: string): string {
  try {
    return decodeURIComponent(ref);
  } catch {
    return "";
  }
}

export async function resolveCheckinRef(ref: string) {
  const decoded = safeDecode(ref);
  if (!decoded) return null;
  if (looksLikeShareToken(decoded)) {
    const reservationId = readShareToken(decoded);
    if (!reservationId) return null;
    const reservation = await db.reservation.findUnique({ where: { id: reservationId }, select: reservationSelect });
    return reservation ? { reservation, scope: "guest" as CheckinScope } : null;
  }
  const reservation = await db.reservation.findUnique({ where: { code: decoded }, select: reservationSelect });
  return reservation ? { reservation, scope: "lead" as CheckinScope } : null;
}

export function isOpenForCheckin(status: string): boolean {
  return status === "CONFIRMED" || status === "COMPLETED";
}
