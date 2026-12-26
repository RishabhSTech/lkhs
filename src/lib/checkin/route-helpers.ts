import "server-only";
import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { isOpenForCheckin, resolveCheckinRef } from "./access";

type Limits = {
  /** Per caller IP, checked before the booking lookup so the link can't be guessed at. */
  perIp: { bucket: string; limit: number; windowSeconds: number };
  /** Per booking, whatever IP the requests come from. */
  perBooking?: { bucket: string; limit: number; windowSeconds: number };
};

/** Rate-limits, resolves the code or share token, and checks the booking is
 * confirmed. Every public check-in route starts here. */
export async function openCheckin(request: Request, ref: string, limits: Limits) {
  const ipLimited = await checkRateLimit(request, limits.perIp);
  if (ipLimited) return { error: ipLimited };

  const access = await resolveCheckinRef(ref);
  if (!access) {
    return { error: NextResponse.json({ error: "We couldn't find that booking." }, { status: 404 }) };
  }
  if (!isOpenForCheckin(access.reservation.status)) {
    return {
      error: NextResponse.json({ error: "This booking isn't ready for check-in yet." }, { status: 409 }),
    };
  }

  if (limits.perBooking) {
    const bookingLimited = await checkRateLimit(request, { ...limits.perBooking, key: access.reservation.id });
    if (bookingLimited) return { error: bookingLimited };
  }
  return { access };
}
