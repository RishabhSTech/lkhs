import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { deletePrivateObject } from "@/lib/storage/s3";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { applyGuestFix, firstIssue, guestFixSchema, sameIdNumber } from "@/lib/checkin/guest-input";
import { summarizeGuest } from "@/lib/checkin/guest-summary";
import { isGuestEditToken } from "@/lib/checkin/share-token";
import { isIdPhotoKeyFor } from "@/lib/checkin/storage-keys";
import type { CheckinScope } from "@/lib/checkin/access";

/**
 * Fix or remove one added guest. The lead may change anyone in the party
 * except their own row (that's /lead). Someone on the share link may only
 * touch the entry they added themselves, proven by the edit token the add
 * returned to their phone.
 */
const LIMITS = {
  perIp: { bucket: "checkin-submit-ip", limit: 40, windowSeconds: 600 },
  perBooking: { bucket: "checkin-submit", limit: 60, windowSeconds: 3600 },
};

async function findEditableGuest(
  request: Request,
  reservationId: string,
  scope: CheckinScope,
  guestId: string,
) {
  const guest = await db.reservationGuest.findFirst({
    where: { id: guestId, reservationId, isPrimary: false },
    select: { id: true, name: true, idType: true, idNumber: true, idDocumentKey: true },
  });
  if (!guest) return null;
  if (scope === "guest" && !isGuestEditToken(guest.id, request.headers.get("x-checkin-edit-token"))) return null;
  return guest;
}

export async function PATCH(request: Request, { params }: RouteContext<"/api/checkin/[code]/guests/[guestId]">) {
  const { code, guestId } = await params;
  const opened = await openCheckin(request, code, LIMITS);
  if ("error" in opened) return opened.error;
  const { reservation, scope } = opened.access;

  const guest = await findEditableGuest(request, reservation.id, scope, guestId);
  if (!guest) return NextResponse.json({ error: "We couldn't find that guest." }, { status: 404 });

  const parsed = guestFixSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error, "Check the details and try again.") }, { status: 400 });
  }
  const fix = applyGuestFix(guest, parsed.data);
  if (!fix.ok) return NextResponse.json({ error: fix.error }, { status: 400 });
  const newKey = parsed.data.idDocumentKey;
  if (newKey && !isIdPhotoKeyFor(reservation.id, newKey)) {
    return NextResponse.json({ error: "Upload the ID photo again." }, { status: 400 });
  }

  const others = await db.reservationGuest.findMany({
    where: { reservationId: reservation.id, id: { not: guest.id } },
    select: { idNumber: true },
  });
  if (others.some((g) => sameIdNumber(g.idNumber, fix.idNumber))) {
    return NextResponse.json({ error: "This ID is already added to the booking." }, { status: 409 });
  }

  const updated = await db.reservationGuest.update({
    where: { id: guest.id },
    data: {
      name: fix.name,
      idType: fix.idType,
      idNumber: fix.idNumber,
      ...(newKey ? { idDocumentKey: newKey } : {}),
      checkedInAt: new Date(),
    },
    select: { id: true, name: true, idType: true, idNumber: true, idDocumentKey: true },
  });
  if (newKey && guest.idDocumentKey && guest.idDocumentKey !== newKey) await deletePrivateObject(guest.idDocumentKey);

  return NextResponse.json({ guest: summarizeGuest(updated) });
}

export async function DELETE(request: Request, { params }: RouteContext<"/api/checkin/[code]/guests/[guestId]">) {
  const { code, guestId } = await params;
  const opened = await openCheckin(request, code, LIMITS);
  if ("error" in opened) return opened.error;
  const { reservation, scope } = opened.access;

  const guest = await findEditableGuest(request, reservation.id, scope, guestId);
  if (!guest) return NextResponse.json({ error: "We couldn't find that guest." }, { status: 404 });

  await db.reservationGuest.delete({ where: { id: guest.id } });
  if (guest.idDocumentKey) await deletePrivateObject(guest.idDocumentKey);
  return NextResponse.json({ ok: true });
}
