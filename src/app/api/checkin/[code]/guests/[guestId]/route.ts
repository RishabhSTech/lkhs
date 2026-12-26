import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { deletePrivateObject } from "@/lib/storage/s3";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { guestPhotoSchema } from "@/lib/checkin/guest-input";
import { summarizeGuest } from "@/lib/checkin/guest-summary";
import { isGuestEditToken } from "@/lib/checkin/share-token";
import { isIdPhotoKeyFor } from "@/lib/checkin/storage-keys";
import type { CheckinScope } from "@/lib/checkin/access";

/**
 * Replace the photo of, or remove, one added guest. The lead may change
 * anyone in the party except their own row (that's /lead). Someone on the
 * share link may only touch the entry they added themselves, proven by the
 * edit token the add returned to their phone.
 */
const LIMITS = {
  perIp: { bucket: "checkin-submit-ip", limit: 40, windowSeconds: 600 },
  perBooking: { bucket: "checkin-submit", limit: 60, windowSeconds: 3600 },
};

async function findEditableGuest(request: Request, reservationId: string, scope: CheckinScope, guestId: string) {
  const guest = await db.reservationGuest.findFirst({
    where: { id: guestId, reservationId, isPrimary: false },
    select: { id: true, idDocumentKey: true },
  });
  if (!guest) return null;
  if (scope === "guest" && !isGuestEditToken(guest.id, request.headers.get("x-checkin-edit-token"))) return null;
  return guest;
}

export async function PATCH(request: Request, { params }: RouteContext<"/api/checkin/[code]/guests/[guestId]">) {
  const { code, guestId } = await params;
  const opened = await openCheckin(request, code, LIMITS);
  if (!opened.ok) return opened.error;
  const { reservation, scope } = opened.access;

  const guest = await findEditableGuest(request, reservation.id, scope, guestId ?? "");
  if (!guest) return NextResponse.json({ error: "We couldn't find that guest." }, { status: 404 });

  const parsed = guestPhotoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !isIdPhotoKeyFor(reservation.id, parsed.data.idDocumentKey)) {
    return NextResponse.json({ error: "Upload the ID photo again." }, { status: 400 });
  }
  const newKey = parsed.data.idDocumentKey;

  const updated = await db.reservationGuest.update({
    where: { id: guest.id },
    data: { idDocumentKey: newKey, checkedInAt: new Date() },
    select: { id: true, name: true, idType: true, idNumber: true, idDocumentKey: true },
  });
  if (guest.idDocumentKey && guest.idDocumentKey !== newKey) await deletePrivateObject(guest.idDocumentKey);

  return NextResponse.json({ guest: summarizeGuest(updated) });
}

export async function DELETE(request: Request, { params }: RouteContext<"/api/checkin/[code]/guests/[guestId]">) {
  const { code, guestId } = await params;
  const opened = await openCheckin(request, code, LIMITS);
  if (!opened.ok) return opened.error;
  const { reservation, scope } = opened.access;

  const guest = await findEditableGuest(request, reservation.id, scope, guestId ?? "");
  if (!guest) return NextResponse.json({ error: "We couldn't find that guest." }, { status: 404 });

  await db.reservationGuest.delete({ where: { id: guest.id } });
  if (guest.idDocumentKey) await deletePrivateObject(guest.idDocumentKey);
  return NextResponse.json({ ok: true });
}
