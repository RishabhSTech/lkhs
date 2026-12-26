import "server-only";
import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { isOpenForCheckin, resolveCheckinRef } from "./access";

type Access = NonNullable<Awaited<ReturnType<typeof resolveCheckinRef>>>;
export type Opened = { ok: false; error: NextResponse } | { ok: true; access: Access };

type Limits = {
  /** Per caller IP, checked before the booking lookup so the link can't be guessed at. */
  perIp: { bucket: string; limit: number; windowSeconds: number };
  /** Per booking, whatever IP the requests come from. */
  perBooking?: { bucket: string; limit: number; windowSeconds: number };
};

/** Rate-limits, resolves the code or share token, and checks the booking is
 * confirmed. Every public check-in route starts here. */
export async function openCheckin(request: Request, ref: string | undefined, limits: Limits): Promise<Opened> {
  const ipLimited = await checkRateLimit(request, limits.perIp);
  if (ipLimited) return { ok: false, error: ipLimited };

  const access = ref ? await resolveCheckinRef(ref) : null;
  if (!access) {
    return { ok: false, error: NextResponse.json({ error: "We couldn't find that booking." }, { status: 404 }) };
  }
  if (!isOpenForCheckin(access.reservation.status)) {
    return {
      ok: false,
      error: NextResponse.json({ error: "This booking isn't ready for check-in yet." }, { status: 409 }),
    };
  }

  if (limits.perBooking) {
    const bookingLimited = await checkRateLimit(request, { ...limits.perBooking, key: access.reservation.id });
    if (bookingLimited) return { ok: false, error: bookingLimited };
  }
  return { ok: true, access };
}
