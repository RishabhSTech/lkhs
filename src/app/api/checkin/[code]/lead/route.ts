import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { deletePrivateObject } from "@/lib/storage/s3";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { applyGuestFix, firstIssue, guestFixSchema, sameIdNumber } from "@/lib/checkin/guest-input";
import { isIdPhotoKeyFor } from "@/lib/checkin/storage-keys";

/**
 * The lead guest's own details - the booking's primary guest row. Only the
 * lead's page (opened with the booking code) may change these; the share
 * link the group gets can't.
 */
export async function PUT(request: Request, { params }: RouteContext<"/api/checkin/[code]/lead">) {
  const { code } = await params;
  const opened = await openCheckin(request, code, {
    perIp: { bucket: "checkin-submit-ip", limit: 40, windowSeconds: 600 },
    perBooking: { bucket: "checkin-submit", limit: 60, windowSeconds: 3600 },
  });
  if ("error" in opened) return opened.error;
  const { reservation, scope } = opened.access;
  if (scope !== "lead") {
    return NextResponse.json({ error: "Only the person who booked can change these details." }, { status: 403 });
  }

  const parsed = guestFixSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error, "Check your details and try again.") }, { status: 400 });
  }
  const idDocumentKey = parsed.data.idDocumentKey;
  if (idDocumentKey && !isIdPhotoKeyFor(reservation.id, idDocumentKey)) {
    return NextResponse.json({ error: "Upload the ID photo again." }, { status: 400 });
  }

  const guests = await db.reservationGuest.findMany({
    where: { reservationId: reservation.id },
    select: { id: true, isPrimary: true, idNumber: true, idDocumentKey: true },
  });
  const primary = guests.find((g) => g.isPrimary);
  // A blank number keeps the one on file, so the lead can fix a name typo.
  const details = applyGuestFix(primary ?? { idNumber: null }, parsed.data);
  if (!details.ok) return NextResponse.json({ error: details.error }, { status: 400 });
  if (guests.some((g) => !g.isPrimary && sameIdNumber(g.idNumber, details.idNumber))) {
    return NextResponse.json({ error: "That ID is already added for someone else in your group." }, { status: 409 });
  }

  const data = {
    name: details.name,
    idType: details.idType,
    idNumber: details.idNumber,
    ...(idDocumentKey ? { idDocumentKey } : {}),
    checkedInAt: new Date(),
  };
  if (primary) {
    await db.reservationGuest.update({ where: { id: primary.id }, data });
    if (idDocumentKey && primary.idDocumentKey && primary.idDocumentKey !== idDocumentKey) {
      await deletePrivateObject(primary.idDocumentKey);
    }
  } else {
    await db.reservationGuest.create({ data: { ...data, reservationId: reservation.id, isPrimary: true } });
  }

  return NextResponse.json({ ok: true });
}
