import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { deletePrivateObject, deletePrivatePrefix } from "@/lib/storage/s3";
import { idPhotoPrefix } from "@/lib/checkin/storage-keys";

/**
 * Everything that hangs off one booking, and a delete that takes all of it
 * with the booking in one database transaction.
 *
 * Removed: finance entries (Transaction), the review, check-in guests and
 * their ID photos, payments, guest messages, automatic WhatsApp journey rows,
 * cleaning tasks and the nights it held on the calendar.
 *
 * Kept, with the link to the booking cleared: the history log (AuditLog) and
 * the mailbox's record of processed emails, so the mailbox never re-imports
 * the same booking email. The guest profile is kept too: it's a person who
 * may have other bookings, and the Guests page can delete it on its own.
 *
 * A copy of every removed row (ID numbers and photo keys left out) goes into
 * the RESERVATION_DELETED history entry, so a booking deleted by mistake can
 * be put back by hand.
 */

export type DeleteCounts = {
  transactions: number;
  reviews: number;
  checkinGuests: number;
  idPhotos: number;
  payments: number;
  messages: number;
  journeyMessages: number;
  cleaningTasks: number;
  nights: number;
};

export type DeletePreview = {
  id: string;
  code: string;
  status: string;
  propertyId: string;
  counts: DeleteCounts;
};

export async function getReservationDeletePreview(id: string): Promise<DeletePreview | null> {
  const reservation = await db.reservation.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      status: true,
      propertyId: true,
      review: { select: { id: true } },
      _count: {
        select: {
          transactions: true,
          reservationGuests: true,
          payments: true,
          messages: true,
          cleaningTasks: true,
          nightsBlocked: true,
        },
      },
    },
  });
  if (!reservation) return null;
  const [idPhotos, journeyMessages] = await Promise.all([
    db.reservationGuest.count({
      where: { reservationId: id, OR: [{ idDocumentKey: { not: null } }, { idDocumentUrl: { not: null } }] },
    }),
    db.guestJourneyMessage.count({ where: { reservationId: id } }),
  ]);
  const c = reservation._count;
  return {
    id: reservation.id,
    code: reservation.code,
    status: reservation.status,
    propertyId: reservation.propertyId,
    counts: {
      transactions: c.transactions,
      reviews: reservation.review ? 1 : 0,
      checkinGuests: c.reservationGuests,
      idPhotos,
      payments: c.payments,
      messages: c.messages,
      journeyMessages,
      cleaningTasks: c.cleaningTasks,
      nights: c.nightsBlocked,
    },
  };
}

/** Plain-language list of what a delete will take with it, for the
 * confirmation the admin sees. Empty when the booking has nothing linked. */
export function describeDeleteCounts(counts: DeleteCounts): string[] {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const lines: string[] = [];
  if (counts.transactions) lines.push(plural(counts.transactions, "finance entry", "finance entries"));
  if (counts.reviews) lines.push("its guest review");
  if (counts.checkinGuests) lines.push(plural(counts.checkinGuests, "check-in guest", "check-in guests"));
  if (counts.idPhotos) lines.push(plural(counts.idPhotos, "ID photo", "ID photos"));
  if (counts.payments) lines.push(plural(counts.payments, "payment record", "payment records"));
  if (counts.messages) lines.push(plural(counts.messages, "guest message", "guest messages"));
  if (counts.journeyMessages) lines.push(plural(counts.journeyMessages, "WhatsApp send record", "WhatsApp send records"));
  if (counts.cleaningTasks) lines.push(plural(counts.cleaningTasks, "cleaning task", "cleaning tasks"));
  return lines;
}

type Actor = { id: string; name: string };

export type DeleteResult = {
  counts: DeleteCounts;
  propertyId: string;
  hadReview: boolean;
};

/**
 * Deletes the booking and everything linked to it. The caller checks
 * permission and status first. Storage photos are removed after the database
 * commit (a failed photo delete is logged, never rolls the booking back).
 */
export async function deleteReservationCompletely(id: string, actor: Actor): Promise<DeleteResult | null> {
  const result = await db.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id },
      include: {
        transactions: true,
        review: true,
        reservationGuests: true,
        payments: true,
        messages: true,
        cleaningTasks: true,
        nightsBlocked: { select: { id: true, unitId: true, date: true } },
      },
    });
    if (!reservation) return null;
    const journey = await tx.guestJourneyMessage.findMany({ where: { reservationId: id } });

    const photoKeys = reservation.reservationGuests
      .map((g) => g.idDocumentKey)
      .filter((key): key is string => Boolean(key));
    const counts: DeleteCounts = {
      transactions: reservation.transactions.length,
      reviews: reservation.review ? 1 : 0,
      checkinGuests: reservation.reservationGuests.length,
      idPhotos: reservation.reservationGuests.filter((g) => g.idDocumentKey || g.idDocumentUrl).length,
      payments: reservation.payments.length,
      messages: reservation.messages.length,
      journeyMessages: journey.length,
      cleaningTasks: reservation.cleaningTasks.length,
      nights: reservation.nightsBlocked.length,
    };

    const messageIds = reservation.messages.map((m) => m.id);
    const { transactions, review, reservationGuests, payments, messages, cleaningTasks, nightsBlocked, ...booking } =
      reservation;
    const backup = {
      booking,
      transactions,
      review,
      // ID numbers and photo keys stay out of the copy: once the booking is
      // gone, nobody should still hold a guest's government ID.
      checkinGuests: reservationGuests.map((g) => ({
        id: g.id,
        name: g.name,
        email: g.email,
        phone: g.phone,
        isPrimary: g.isPrimary,
        idType: g.idType,
        checkedInAt: g.checkedInAt,
      })),
      payments,
      messages,
      journeyMessages: journey,
      cleaningTasks,
      nights: nightsBlocked,
    };

    // History and processed-email rows survive, detached from the booking.
    await tx.auditLog.updateMany({ where: { reservationId: id }, data: { reservationId: null } });
    await tx.processedEmailMessage.updateMany({ where: { reservationId: id }, data: { reservationId: null } });
    if (messageIds.length) {
      await tx.processedEmailMessage.updateMany({ where: { messageId: { in: messageIds } }, data: { messageId: null } });
    }

    await tx.transaction.deleteMany({ where: { reservationId: id } });
    await tx.review.deleteMany({ where: { reservationId: id } });
    await tx.guestJourneyMessage.deleteMany({ where: { reservationId: id } });
    await tx.cleaningTask.deleteMany({ where: { reservationId: id } });
    await tx.inventoryNight.deleteMany({ where: { reservationId: id } });
    await tx.message.deleteMany({ where: { reservationId: id } });
    await tx.reservationPayment.deleteMany({ where: { reservationId: id } });
    await tx.reservationGuest.deleteMany({ where: { reservationId: id } });
    await tx.reservation.delete({ where: { id } });

    const removed = describeDeleteCounts(counts);
    await tx.auditLog.create({
      data: {
        userId: actor.id,
        userName: actor.name,
        action: "RESERVATION_DELETED",
        entityType: "Reservation",
        entityId: id,
        summary: `${reservation.code} deleted by ${actor.name}${removed.length ? `, with ${removed.join(", ")}` : ""}`,
        metadata: JSON.parse(JSON.stringify({ counts, backup })) as Prisma.InputJsonValue,
      },
    });

    return { counts, propertyId: reservation.propertyId, hadReview: Boolean(review), photoKeys };
  }, { timeout: 20_000 });
  if (!result) return null;

  for (const key of result.photoKeys) await deletePrivateObject(key);
  // Also clears photos a guest uploaded but never saved to a row.
  await deletePrivatePrefix(idPhotoPrefix(id));
  return { counts: result.counts, propertyId: result.propertyId, hadReview: result.hadReview };
}
