import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guardApi } from "@/lib/auth/guards";
import { BOOKING_WRITE_ROLES } from "@/lib/auth/roles";

/**
 * Deletes a guest profile that has no bookings.
 *
 * A guest with bookings is refused: a booking can't be left without a guest,
 * and its money is on the books. Delete the (cancelled) bookings first, or
 * leave the profile. Messages and reviews are kept and just lose the link to
 * the profile; wishlist entries go with it.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const auth = await guardApi(BOOKING_WRITE_ROLES, "You don't have permission to delete guests.");
  if ("error" in auth) return auth.error;
  const { user, scope } = auth;
  // The guest list covers the whole portfolio, so property-scoped staff can't edit it.
  if (scope) {
    return NextResponse.json({ error: "You don't have permission to delete guests." }, { status: 403 });
  }

  const guest = await db.guest.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { reservations: true } } },
  });
  if (!guest) {
    return NextResponse.json({ error: "That guest no longer exists." }, { status: 404 });
  }
  const bookings = guest._count.reservations;
  if (bookings > 0) {
    return NextResponse.json(
      {
        error: `${guest.name} has ${bookings} booking${bookings === 1 ? "" : "s"}, so the profile can't be deleted. Delete the cancelled bookings first.`,
      },
      { status: 409 },
    );
  }

  await db.$transaction([
    db.message.updateMany({ where: { guestId: id }, data: { guestId: null } }),
    db.review.updateMany({ where: { guestId: id }, data: { guestId: null } }),
    db.guest.delete({ where: { id } }),
    db.auditLog.create({
      data: {
        userId: user.id,
        userName: user.name,
        action: "GUEST_DELETED",
        entityType: "Guest",
        entityId: id,
        summary: `Guest ${guest.name} deleted by ${user.name}`,
      },
    }),
  ]);

  return NextResponse.json({ deleted: true });
}
