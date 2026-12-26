import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardApi, inScope, outOfScope } from "@/lib/auth/guards";
import { OFFICE_ROLES } from "@/lib/auth/roles";
import { createPrivateDownloadUrl, isPrivateStorageConfigured } from "@/lib/storage/s3";

/**
 * "View ID" in the booking drawer. ID photos sit in the private bucket, so
 * this checks the staff member may see the booking, then sends them to a
 * signed link that stops working after 60 seconds.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; guestId: string }> },
) {
  const { id, guestId } = await params;
  const auth = await guardApi(OFFICE_ROLES, "You don't have permission to view guest IDs.");
  if ("error" in auth) return auth.error;

  const guest = await db.reservationGuest.findFirst({
    where: { id: guestId, reservationId: id },
    select: { idDocumentKey: true, reservation: { select: { propertyId: true } } },
  });
  if (!guest?.idDocumentKey) return NextResponse.json({ error: "No ID photo on file." }, { status: 404 });
  if (!inScope(auth.scope, guest.reservation.propertyId)) return outOfScope();
  if (!isPrivateStorageConfigured()) {
    return NextResponse.json({ error: "Private photo storage isn't set up." }, { status: 503 });
  }

  const url = await createPrivateDownloadUrl(guest.idDocumentKey, 60);
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
