import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { openCheckin } from "@/lib/checkin/route-helpers";
import { guestPhotoSchema } from "@/lib/checkin/guest-input";
import { summarizeGuest } from "@/lib/checkin/guest-summary";
import { makeGuestEditToken } from "@/lib/checkin/share-token";
import { isIdPhotoKeyFor } from "@/lib/checkin/storage-keys";

/**
 * Adds one more adult to the party, from the lead's page or the share link.
 * Everyone but the lead only uploads a photo of their ID: nothing is typed
 * and nothing is read from the photo, the team reads it at check-in. Each
 * person is saved as soon as their photo is in, so a group can check in from
 * different phones without anyone overwriting anyone else. Capped at the
 * booking's adult count (children need no ID).
 */
export async function POST(request: Request, { params }: RouteContext<"/api/checkin/[code]/guests">) {
  const { code } = await params;
  const opened = await openCheckin(request, code, {
    perIp: { bucket: "checkin-submit-ip", limit: 40, windowSeconds: 600 },
    perBooking: { bucket: "checkin-submit", limit: 60, windowSeconds: 3600 },
  });
  if (!opened.ok) return opened.error;
  const { reservation } = opened.access;

  const parsed = guestPhotoSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !isIdPhotoKeyFor(reservation.id, parsed.data.idDocumentKey)) {
    return NextResponse.json({ error: "Upload the ID photo again." }, { status: 400 });
  }
  const { idDocumentKey } = parsed.data;

  const result = await db.$transaction(async (tx) => {
    const guests = await tx.reservationGuest.findMany({
      where: { reservationId: reservation.id },
      select: { isPrimary: true, idDocumentKey: true },
    });
    if (guests.some((g) => g.idDocumentKey === idDocumentKey)) return "duplicate" as const;
    const others = guests.filter((g) => !g.isPrimary).length;
    if (others >= Math.max(0, reservation.adults - 1)) return "full" as const;

    return tx.reservationGuest.create({
      data: {
        reservationId: reservation.id,
        isPrimary: false,
        // Placeholder until the team reads the photo; shown in the admin.
        name: `Guest ${others + 2}`,
        idDocumentKey,
        checkedInAt: new Date(),
      },
      select: { id: true, name: true, idType: true, idNumber: true, idDocumentKey: true },
    });
  });

  if (result === "duplicate") {
    return NextResponse.json({ error: "That photo is already added." }, { status: 409 });
  }
  if (result === "full") {
    return NextResponse.json(
      { error: `All ${reservation.adults} adults on this booking already have an ID on file.` },
      { status: 409 },
    );
  }

  return NextResponse.json({ guest: summarizeGuest(result), editToken: makeGuestEditToken(result.id) });
}
