import { NextResponse } from "next/server";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";
import { describeDeleteCounts, getReservationDeletePreview } from "@/lib/booking/delete-reservation";

/** What deleting this booking would remove, for the confirmation step. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to delete bookings.");
  if ("error" in auth) return auth.error;
  const preview = await getReservationDeletePreview(id);
  if (!preview) return NextResponse.json({ error: "That booking no longer exists." }, { status: 404 });
  if (!inScope(auth.scope, preview.propertyId)) return outOfScope();
  return NextResponse.json({
    code: preview.code,
    status: preview.status,
    counts: preview.counts,
    lines: describeDeleteCounts(preview.counts),
  });
}
