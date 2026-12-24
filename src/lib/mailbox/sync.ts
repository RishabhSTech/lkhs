import { randomInt } from "node:crypto";
import { Prisma, type BookingSource } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, eachNight, parseISODate } from "@/lib/dates";
import { quoteProperty } from "@/lib/pricing/quote";
import { alertTeam } from "@/lib/notifications/alert";
import { describeImapError, fetchNewMessages, isImapAuthFailure, type ImapCredentials } from "@/lib/mailbox/client";
import { sourceFromAddress } from "@/lib/mailbox/parse-email";
import { extractBookingInfo, type ExtractedBookingInfo } from "@/lib/mailbox/extract-booking-info";
import { matchPropertyByHint } from "@/lib/mailbox/match-property";
import { fillBookingComGaps, parseBookingComSubject } from "@/lib/mailbox/booking-com";
import { syncChannelCalendars } from "@/lib/channels/ical-sync";
import { decrypt } from "@/lib/mailbox/crypto";
import { AUTO_POSTED, repostBookingFinancials } from "@/lib/booking/repost-financials";
import { withheldTax } from "@/lib/booking/payout";
import { findGuest, findOrCreateGuest } from "@/lib/guests/match";

const CONFIDENCE_THRESHOLD_FOR_AUTO_BOOKING = 0.6;
// How far back to search on a poll - deliberately wider than the 5-minute
// cadence so a missed/late poll (worker restart, transient IMAP failure)
// can't permanently skip an email; ProcessedEmailMessage dedupe handles the
// overlap.
const SEARCH_WINDOW_DAYS = 2;
// Polls run every 5 minutes, so 6 failures in a row = ~30 minutes of the
// mailbox being unreachable before anyone is alerted. One-off network blips
// recover on their own.
const FAILURES_BEFORE_ALERT = 6;
// A mailbox marked broken is still retried this often, so it recovers on its
// own (a password fixed in Hostinger, an old network-blip ERROR) instead of
// staying off until someone reconnects it - which is how bookings went
// missing for days. Slow enough that a truly wrong password can't get the
// account locked by the mail host.
const RETRY_BROKEN_EVERY_MS = 30 * 60 * 1000;
// How often the inbox is checked when nothing else is wrong.
const POLL_EVERY_MS = 5 * 60 * 1000;
// Longest a single check may hold the lock; a check that dies midway frees
// it after this.
const POLL_LEASE_MS = 10 * 60 * 1000;

const OTA_LABELS: Record<string, string> = {
  AIRBNB: "Airbnb",
  BOOKING_COM: "Booking.com",
  AGODA: "Agoda",
};

export async function getMailboxIntegration() {
  return db.mailboxIntegration.findFirst({ orderBy: { createdAt: "desc" } });
}

type PollSummary = { processed: number; failed: number; skipped: number };

type Envelope = { from: string; subject: string; receivedAt: Date };

/**
 * The one entry point both the scheduled job and "Sync now" call. Never
 * throws for an individual bad email - each message's outcome is isolated so
 * one malformed email can't stall the whole poll.
 */
export async function runMailboxPoll({ force = false }: { force?: boolean } = {}): Promise<PollSummary> {
  const integration = await getMailboxIntegration();
  if (!integration || !(shouldPoll(integration) || (force && integration.status === "ERROR"))) {
    return { processed: 0, failed: 0, skipped: 0 };
  }
  // Only one check at a time, whoever started it.
  const now = new Date();
  const claimed = await db.mailboxIntegration.updateMany({
    where: { id: integration.id, OR: [{ pollLeaseUntil: null }, { pollLeaseUntil: { lt: now } }] },
    data: { pollLeaseUntil: new Date(now.getTime() + POLL_LEASE_MS) },
  });
  if (claimed.count === 0) return { processed: 0, failed: 0, skipped: 0 };

  try {
    return await pollInbox(integration);
  } finally {
    await db.mailboxIntegration
      .update({ where: { id: integration.id }, data: { pollLeaseUntil: null } })
      .catch((error) => console.error("[mailbox] could not release the poll lock", error));
  }
}

/**
 * Checks the inbox if it's due: every 5 minutes, or every 30 for a mailbox
 * marked broken. Called on every back-office page load (after the page is
 * sent) and by the scheduled job, so the import keeps running with or
 * without the background worker.
 */
export async function pollMailboxIfDue(now = new Date()) {
  const integration = await db.mailboxIntegration.findFirst({
    orderBy: { createdAt: "desc" },
    select: { status: true, updatedAt: true, lastSyncAt: true, pollLeaseUntil: true },
  });
  if (!integration || !isPollDue(integration, now)) return null;
  return runMailboxPoll();
}

export function isPollDue(
  integration: { status: string; updatedAt: Date; lastSyncAt: Date | null; pollLeaseUntil: Date | null },
  now = new Date(),
) {
  if (integration.pollLeaseUntil && integration.pollLeaseUntil > now) return false;
  if (integration.status === "CONNECTED") {
    return !integration.lastSyncAt || now.getTime() - integration.lastSyncAt.getTime() >= POLL_EVERY_MS;
  }
  return shouldPoll(integration, now);
}

async function pollInbox(integration: NonNullable<Awaited<ReturnType<typeof getMailboxIntegration>>>): Promise<PollSummary> {
  const wasBroken = integration.status === "ERROR";

  const summary: PollSummary = { processed: 0, failed: 0, skipped: 0 };
  const creds: ImapCredentials = {
    host: integration.imapHost,
    port: integration.imapPort,
    secure: integration.imapSecure,
    user: integration.email,
    pass: decrypt(integration.passwordEncrypted),
  };

  const since = await searchSince(integration.lastSyncAt);

  let messages: Awaited<ReturnType<typeof fetchNewMessages>>;
  try {
    messages = await fetchNewMessages(creds, since);
  } catch (error) {
    const reason = describeImapError(error);
    console.error(`[mailbox] poll failed for ${integration.email}: ${reason}`);

    if (isImapAuthFailure(error)) {
      // Wrong/changed password - retrying every 5 minutes would only risk the
      // mailbox host locking the account, so stop until someone reconnects.
      await db.mailboxIntegration.update({
        where: { id: integration.id },
        data: { status: "ERROR", lastError: reason, consecutiveFailures: { increment: 1 } },
      });
      // Already known to be broken: the half-hourly retry shouldn't alert again.
      if (wasBroken) return summary;
      await alertTeam({
        type: "OTA_SYNC_FAILED",
        title: "Mailbox OTA sync is broken",
        body: `${integration.email} (${integration.imapHost}) rejected the login: ${reason}. Update the password in Settings → Integrations.`,
        severity: "CRITICAL",
        link: "/admin/settings/integrations",
      });
      return summary;
    }

    // Network-type failure: stay CONNECTED so the next poll retries, and only
    // alert once it has been failing for a while.
    const updated = await db.mailboxIntegration.update({
      where: { id: integration.id },
      data: { lastError: reason, consecutiveFailures: { increment: 1 } },
    });
    if (updated.consecutiveFailures === FAILURES_BEFORE_ALERT) {
      await alertTeam({
        type: "OTA_SYNC_FAILED",
        title: "Mailbox OTA sync is not reaching the mail server",
        body: `Could not reach ${integration.email} (${integration.imapHost}) for the last ${FAILURES_BEFORE_ALERT} attempts: ${reason}. It keeps retrying automatically every 5 minutes.`,
        severity: "WARNING",
        link: "/admin/settings/integrations",
      });
    }
    return summary;
  }

  for (const { uid, parsed } of messages) {
    const emailMessageId = parsed.messageId ?? `${integration.id}:uid-${uid}`;

    const already = await db.processedEmailMessage.findUnique({ where: { emailMessageId } });
    // A FAILED record means something went wrong before we could act on the
    // email (e.g. a misconfigured extractor, a transient API outage) - it
    // must be retried on the next poll rather than permanently swallowing a
    // real inquiry/booking. Only PROCESSED/NEEDS_REVIEW mean we've actually
    // dealt with this email.
    if (already && already.status !== "FAILED") {
      summary.skipped++;
      continue;
    }
    if (already) {
      await db.processedEmailMessage.delete({ where: { emailMessageId } });
    }

    const envelope: Envelope = {
      from: parsed.from?.value[0]?.address ?? parsed.from?.text ?? "",
      subject: parsed.subject ?? "",
      receivedAt: parsed.date ?? new Date(),
    };

    const source = sourceFromAddress(envelope.from);
    if (!source) {
      // Matched the IMAP search's domain filter but our stricter per-source
      // check disagrees (e.g. a forwarded copy) - log it rather than
      // silently drop it, but don't guess a source.
      await db.processedEmailMessage.create({
        data: {
          emailMessageId,
          receivedAt: envelope.receivedAt,
          fromAddress: envelope.from,
          subject: envelope.subject,
          classification: "OTHER",
          status: "NEEDS_REVIEW",
          error: "Could not determine which OTA this email is from.",
        },
      });
      summary.processed++;
      continue;
    }

    try {
      const bodyText = parsed.text || "";
      const extraction = await extractBookingInfo({
        source,
        subject: envelope.subject,
        body: bodyText,
        receivedAt: envelope.receivedAt,
      });

      const isBookingEvent =
        extraction.classification === "BOOKING_CONFIRMED" ||
        extraction.classification === "BOOKING_MODIFIED" ||
        extraction.classification === "BOOKING_CANCELLED";

      if (!isBookingEvent) {
        await ingestInquiryMessage({ emailMessageId, envelope, source, extraction });
      } else {
        await upsertBookingFromEmail({ emailMessageId, envelope, source, extraction });
      }
      summary.processed++;
    } catch (error) {
      summary.failed++;
      console.error(`[mailbox] failed to process message ${emailMessageId}:`, error);
      await db.processedEmailMessage
        .create({
          data: {
            emailMessageId,
            receivedAt: envelope.receivedAt,
            fromAddress: envelope.from,
            subject: envelope.subject,
            source,
            classification: "OTHER",
            status: "FAILED",
            error: error instanceof Error ? error.message : "Unknown error",
          },
        })
        .catch(() => {
          /* if even this insert fails (e.g. duplicate), the next poll will retry */
        });
    }
  }

  await db.mailboxIntegration.update({
    where: { id: integration.id },
    data: { lastSyncAt: new Date(), status: "CONNECTED", consecutiveFailures: 0, lastError: null },
  });

  // Booking.com's emails have no check-out date - its calendar link fills it in.
  await syncChannelCalendars().catch((error) => console.error("[ical] calendar sync failed", error));

  if (wasBroken) {
    // lastSyncAt was kept while it was broken, so this poll searched back to
    // the last good one and caught up on everything that arrived meanwhile.
    await alertTeam({
      type: "OTA_SYNC_FAILED",
      title: "Mailbox import is working again",
      body: `Reconnected to ${integration.email} and caught up on emails since ${(integration.lastSyncAt ?? new Date()).toDateString()}: ${summary.processed} imported, ${summary.failed} failed.`,
      severity: "INFO",
      link: "/admin/settings/integrations",
    });
  }
  return summary;
}

// Emails sent for a retry are fetched again for up to this long, even if
// they arrived before the last check.
const RETRY_FAILED_FOR_DAYS = 30;
const RETRY_REQUESTED = "Sent for a retry.";

/**
 * How far back to search: since the last good check, or further back to
 * the oldest email someone sent for a retry - otherwise an email older than
 * the last check would never be fetched again. (Other FAILED emails, like a
 * possible double-booking, are deliberately not re-fetched on every poll.)
 */
async function searchSince(lastSyncAt: Date | null): Promise<Date> {
  const base = lastSyncAt ?? addDays(new Date(), -SEARCH_WINDOW_DAYS);
  const oldestFailed = await db.processedEmailMessage.findFirst({
    where: { status: "FAILED", error: RETRY_REQUESTED, receivedAt: { gte: addDays(new Date(), -RETRY_FAILED_FOR_DAYS), lt: base } },
    orderBy: { receivedAt: "asc" },
    select: { receivedAt: true },
  });
  // IMAP SINCE is by day, so the day before keeps a timezone edge from dropping it.
  return oldestFailed ? addDays(oldestFailed.receivedAt, -1) : base;
}

/**
 * Sends booking emails that were set aside ("Needs review") through the
 * import again - after a property was added, activated or renamed so they
 * can now be matched. Their placeholder message is removed; if a booking
 * still can't be imported it is logged again exactly as before.
 */
export async function retrySkippedBookings() {
  const skipped = await db.processedEmailMessage.findMany({
    where: skippedBookingsWhere(),
    select: { id: true, messageId: true },
  });
  if (skipped.length === 0) return 0;

  const messageIds = skipped.map((s) => s.messageId).filter((id): id is string => Boolean(id));
  await db.$transaction([
    db.processedEmailMessage.updateMany({
      where: { id: { in: skipped.map((s) => s.id) } },
      data: { status: "FAILED", error: RETRY_REQUESTED, messageId: null },
    }),
    // Only the import's own placeholder messages, and only if nothing else points at them.
    db.message.deleteMany({
      where: { id: { in: messageIds }, channel: "OTA", direction: "INBOUND", processedEmailMessages: { none: {} } },
    }),
  ]);
  return skipped.length;
}

/** Booking emails set aside in the last 30 days - what "Retry skipped bookings" acts on. */
function skippedBookingsWhere(): Prisma.ProcessedEmailMessageWhereInput {
  return {
    status: "NEEDS_REVIEW",
    classification: { in: ["BOOKING_CONFIRMED", "BOOKING_MODIFIED", "BOOKING_CANCELLED"] },
    reservationId: null,
    receivedAt: { gte: addDays(new Date(), -RETRY_FAILED_FOR_DAYS) },
  };
}

export function countSkippedBookings() {
  return db.processedEmailMessage.count({ where: skippedBookingsWhere() });
}

/** CONNECTED mailboxes are checked every poll; broken ones every half hour; disconnected ones never. */
export function shouldPoll(
  integration: { status: string; updatedAt: Date },
  now = new Date(),
): boolean {
  if (integration.status === "CONNECTED") return true;
  if (integration.status === "ERROR") {
    return now.getTime() - integration.updatedAt.getTime() >= RETRY_BROKEN_EVERY_MS;
  }
  return false;
}

export async function ingestInquiryMessage(args: {
  emailMessageId: string;
  envelope: Envelope;
  source: BookingSource;
  extraction: ExtractedBookingInfo;
}) {
  const { emailMessageId, envelope, source, extraction } = args;
  const label = OTA_LABELS[source] ?? source;

  const guest = await findGuest(
    db,
    { name: extraction.guestName, email: extraction.guestEmail, phone: extraction.guestPhone },
    { onConflict: "email" },
  );

  const guestName = extraction.guestName ?? "Guest";

  const createdMessage = await db.message.create({
    data: {
      guestId: guest?.id ?? null,
      channel: "OTA",
      source,
      direction: "INBOUND",
      subject: `${label} ${extraction.classification === "INQUIRY" ? "inquiry" : "notification"}: ${guestName}`,
      body: extraction.messageBody || "(no message body extracted)",
      status: "DELIVERED",
    },
  });

  await db.processedEmailMessage.create({
    data: {
      emailMessageId,
      receivedAt: envelope.receivedAt,
      fromAddress: envelope.from,
      subject: envelope.subject,
      source,
      classification: extraction.classification,
      confidence: extraction.confidence,
      status: "PROCESSED",
      messageId: createdMessage.id,
    },
  });

  await alertTeam({
    type: "OTA_MESSAGE",
    title: `New ${label} message`,
    body: `${guestName} - ${extraction.messageBody.slice(0, 120)}${extraction.messageBody.length > 120 ? "…" : ""}`,
    severity: "WARNING",
    link: "/admin/messages",
  });
}

/**
 * Fills in contact details the booking's guest is missing from a follow-up
 * email about a booking we already hold (reminders, changes, a re-read of
 * the mailbox). The booking keeps its guest: filing a fresh guest for each
 * of those emails is how one stay ended up as a dozen guest profiles.
 */
async function fillGuestFromEmail(guestId: string, extraction: ExtractedBookingInfo) {
  const current = await db.guest.findUnique({ where: { id: guestId } });
  if (!current) return;
  const email = current.email ?? (extraction.guestEmail?.trim().toLowerCase() || null);
  const phone = current.phone ?? (extraction.guestPhone?.trim() || null);
  if (email === current.email && phone === current.phone) return;
  await db.guest.update({ where: { id: current.id }, data: { email, phone } });
}

function guestDetails(extraction: ExtractedBookingInfo) {
  return { name: extraction.guestName, email: extraction.guestEmail, phone: extraction.guestPhone };
}

// A booking code is what a guest types to the WhatsApp bot to link their
// number, so it has to be hard to guess: six characters from a crypto source,
// the same as direct bookings (36^6, about 2.2 billion).
const CODE_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function generateCode() {
  let rand = "";
  for (let i = 0; i < 6; i++) rand += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  return `LK-${new Date().getFullYear()}${rand}`;
}

function tryParseISODate(value: string): Date | null {
  try {
    return parseISODate(value);
  } catch {
    return null;
  }
}

export async function upsertBookingFromEmail(args: {
  emailMessageId: string;
  envelope: Envelope;
  source: BookingSource;
  extraction: ExtractedBookingInfo;
}) {
  const { emailMessageId, envelope, source } = args;
  const label = OTA_LABELS[source] ?? source;

  // Booking.com's emails leave out the check-out date (and usually the guest
  // name and price) - take what the subject gives and hold the arrival night
  // until the Booking.com calendar link supplies the check-out.
  const { extraction, checkOutPending } =
    source === "BOOKING_COM"
      ? fillBookingComGaps(args.extraction, envelope.subject)
      : { extraction: args.extraction, checkOutPending: false };
  args = { ...args, extraction };

  // Best-effort parse up front so the guest-email fallback lookup below can
  // require the dates to be in the same ballpark - without this, a repeat
  // guest's brand-new booking could get matched (and its dates silently
  // overwritten) onto an unrelated older stay just because the email address
  // is the same.
  const roughCheckIn = extraction.checkIn ? tryParseISODate(extraction.checkIn) : null;

  const existing = extraction.externalReservationId
    ? await db.reservation.findUnique({
        where: { source_externalReservationId: { source, externalReservationId: extraction.externalReservationId } },
      })
    : extraction.guestEmail
      ? await db.reservation.findFirst({
          where: {
            source,
            guest: { email: { equals: extraction.guestEmail.trim(), mode: "insensitive" } },
            ...(roughCheckIn
              ? { checkIn: { gte: addDays(roughCheckIn, -5), lte: addDays(roughCheckIn, 5) } }
              : {}),
          },
          orderBy: { createdAt: "desc" },
        })
      : null;

  if (extraction.classification === "BOOKING_CANCELLED") {
    if (!existing) {
      await needsReview(
        args,
        "Cancellation email received, but no matching reservation was found to cancel - check manually.",
      );
      return;
    }
    await db.$transaction([
      db.inventoryNight.deleteMany({ where: { reservationId: existing.id } }),
      db.reservation.update({ where: { id: existing.id }, data: { status: "CANCELLED" } }),
      // The OTA cancelled, so the payout we auto-posted will never arrive.
      db.transaction.deleteMany({ where: { reservationId: existing.id, ...AUTO_POSTED } }),
    ]);
    await recordProcessed(args, existing.id, null);
    await alertTeam({
      type: "NEW_BOOKING",
      title: `${label} reservation cancelled`,
      body: `${existing.code} - cancelled via ${label} email.`,
      severity: "WARNING",
      link: `/admin/reservations?code=${existing.code}`,
    });
    return;
  }

  // BOOKING_CONFIRMED or BOOKING_MODIFIED from here.
  // Booking.com's subject line states the reservation number and arrival
  // date outright, so a low model confidence (the body says almost nothing)
  // is no reason to set the booking aside.
  const subjectIsAuthoritative =
    source === "BOOKING_COM" &&
    Boolean(parseBookingComSubject(envelope.subject).reservationNumber && parseBookingComSubject(envelope.subject).arrival);
  if (extraction.confidence < CONFIDENCE_THRESHOLD_FOR_AUTO_BOOKING && !subjectIsAuthoritative) {
    await needsReview(args, "Booking-looking email, but extraction confidence was too low to auto-create a reservation.");
    return;
  }
  if (!extraction.checkIn || !extraction.checkOut) {
    await needsReview(args, "Booking email did not have clear check-in/check-out dates - logged as a message instead.");
    return;
  }

  let checkIn: Date, checkOut: Date;
  try {
    checkIn = parseISODate(extraction.checkIn);
    checkOut = parseISODate(extraction.checkOut);
  } catch {
    await needsReview(args, "Booking email had unparseable dates - logged as a message instead.");
    return;
  }
  // A Booking.com change email with no check-out on a stay we already have:
  // keep the stay as it is and let the calendar link re-read the check-out.
  if (checkOutPending && existing && existing.checkIn.getTime() === checkIn.getTime()) {
    checkOut = existing.checkOut;
  }
  if (checkOut <= checkIn) {
    await needsReview(args, "Booking email's check-out wasn't after check-in - logged as a message instead.");
    return;
  }

  const propertyMatch = extraction.propertyHint ? await matchPropertyByHint(extraction.propertyHint) : null;
  if (!propertyMatch) {
    await needsReview(args, "Could not confidently match this booking to a property - logged as a message instead.");
    return;
  }

  const property = await db.property.findUnique({
    where: { id: propertyMatch.propertyId },
    include: { units: true, pricingRules: { where: { isActive: true } } },
  });
  const unitId = property?.units[0]?.id;
  if (!property || !unitId) {
    await needsReview(args, `Matched property "${propertyMatch.propertyName}" has no bookable unit - logged as a message instead.`);
    return;
  }

  const nights = eachNight(checkIn, checkOut);
  if (existing) await fillGuestFromEmail(existing.guestId, extraction);

  let pricing: { nightlyRate: number; subtotal: number; cleaningFee: number; taxes: number; discount: number; total: number };
  if (extraction.amountTotal) {
    pricing = {
      nightlyRate: extraction.amountTotal / nights.length,
      subtotal: extraction.amountTotal,
      cleaningFee: 0,
      taxes: 0,
      discount: 0,
      total: extraction.amountTotal,
    };
  } else {
    const quote = await quoteProperty(property, checkIn, checkOut);
    pricing = {
      nightlyRate: quote.averageNightlyRate,
      subtotal: quote.subtotal,
      cleaningFee: quote.cleaningFee,
      taxes: quote.taxes,
      discount: quote.discount,
      total: quote.total,
    };
  }

  const rawData = {
    extraction,
    emailMessageId,
    fromAddress: envelope.from,
    subject: envelope.subject,
    ...(checkOutPending ? { checkOutPending: true } : {}),
  } as Prisma.InputJsonValue;
  const internalNotes = checkOutPending
    ? `Auto-created from ${label}'s email, which has no check-out date or guest details - only the arrival night is held. The check-out is filled in from the ${label} calendar link once it's connected; otherwise set it from the extranet.`
    : `Auto-created from a parsed ${label} email - please verify guest details and amount.`;

  try {
    if (existing) {
      await db.$transaction(async (tx) => {
        const datesChanged =
          existing.checkIn.getTime() !== checkIn.getTime() || existing.checkOut.getTime() !== checkOut.getTime();
        if (datesChanged) {
          await tx.inventoryNight.deleteMany({ where: { reservationId: existing.id } });
          await tx.inventoryNight.createMany({ data: nights.map((date) => ({ unitId, date, reservationId: existing.id })) });
        }
        const updated = await tx.reservation.update({
          where: { id: existing.id },
          data: {
            checkIn,
            checkOut,
            adults: extraction.guestsCount ?? existing.adults,
            status: "CONFIRMED",
            nights: nights.length,
            // A follow-up email with no host amount (e.g. Agoda's short
            // "New booking confirmed") must not overwrite the amount we
            // already took from the first email with a rate-card guess.
            ...(extraction.amountTotal || datesChanged
              ? {
                  nightlyRate: new Prisma.Decimal(pricing.nightlyRate),
                  subtotal: new Prisma.Decimal(pricing.subtotal),
                  total: new Prisma.Decimal(pricing.total),
                  // An emailed amount is the host payout - commission is
                  // already taken, so none is deducted again.
                  hasCustomFinancials: Boolean(extraction.amountTotal),
                  ...(extraction.amountTotal
                    ? {
                        platformFee: new Prisma.Decimal(0),
                        hostTax: new Prisma.Decimal(withheldTax(source, extraction.amountTotal)),
                      }
                    : {}),
                  rawData,
                }
              : {}),
            ...(checkOutPending ? { rawData } : {}),
          },
        });
        await repostBookingFinancials(tx, updated);
      });
      await recordProcessed(args, existing.id, null);
    } else {
      const created = await db.$transaction(async (tx) => {
        // Filed inside the booking's transaction, so an import that fails
        // here and is retried on the next poll leaves no guest behind.
        const guest = await findOrCreateGuest(tx, guestDetails(extraction), { onConflict: "email" });
        const reservation = await tx.reservation.create({
          data: {
            code: generateCode(),
            propertyId: property.id,
            unitId,
            guestId: guest.id,
            checkIn,
            checkOut,
            adults: extraction.guestsCount ?? 1,
            status: "CONFIRMED",
            source,
            externalReservationId: extraction.externalReservationId,
            nightlyRate: new Prisma.Decimal(pricing.nightlyRate),
            nights: nights.length,
            subtotal: new Prisma.Decimal(pricing.subtotal),
            cleaningFee: new Prisma.Decimal(pricing.cleaningFee),
            taxes: new Prisma.Decimal(pricing.taxes),
            discount: new Prisma.Decimal(pricing.discount),
            total: new Prisma.Decimal(pricing.total),
            // An emailed amount is the host payout (commission already taken);
            // without one the rate-card quote is guest-facing, so the usual
            // commission estimate applies.
            hasCustomFinancials: Boolean(extraction.amountTotal),
            // Airbnb withholds 5% tax from the payout before paying the host.
            hostTax: new Prisma.Decimal(extraction.amountTotal ? withheldTax(source, extraction.amountTotal) : 0),
            internalNotes,
            rawData,
            reservationGuests: {
              create: {
                name: extraction.guestName ?? "Guest",
                email: extraction.guestEmail,
                phone: extraction.guestPhone,
                isPrimary: true,
              },
            },
          },
        });
        await tx.inventoryNight.createMany({ data: nights.map((date) => ({ unitId, date, reservationId: reservation.id })) });
        await repostBookingFinancials(tx, reservation);
        return reservation;
      });
      await recordProcessed(args, created.id, null);
      await alertTeam({
        type: "NEW_BOOKING",
        title: checkOutPending ? `New ${label} booking - check-out date needed` : `New ${label} booking`,
        body: checkOutPending
          ? `${extraction.guestName ?? "A guest"} booked ${property.name}, arriving ${extraction.checkIn} · ${created.code}. ${label}'s email has no check-out date, so only the arrival night is held for now.`
          : `${extraction.guestName ?? "A guest"} booked ${property.name} · ${created.code} (from a parsed email - please verify).`,
        severity: "INFO",
        link: `/admin/reservations?code=${created.code}`,
      });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Genuine double-booking: those dates are already taken by another
      // reservation. Never silently overwritten - flagged for a human.
      const knownGuest = existing
        ? { id: existing.guestId }
        : await findGuest(db, guestDetails(extraction), { onConflict: "email" });
      const loggedMessage = await db.message.create({
        data: {
          guestId: knownGuest?.id ?? null,
          channel: "OTA",
          source,
          direction: "INBOUND",
          subject: `${label} booking needs manual reconciliation: ${extraction.guestName ?? "Guest"}`,
          body: `${extraction.messageBody}\n\n(Automatic import failed: these dates already have a reservation on this property/unit.)`,
          status: "DELIVERED",
        },
      });
      await recordProcessed(args, null, loggedMessage.id, "FAILED", "Possible double-booking - dates already reserved on this unit.");
      await alertTeam({
        type: "OTA_SYNC_FAILED",
        title: `Possible double-booking from a ${label} email`,
        body: `${extraction.guestName ?? "A guest"}'s ${label} booking for ${property.name} overlaps an existing reservation. Reconcile manually.`,
        severity: "CRITICAL",
        link: "/admin/reservations",
      });
      return;
    }
    throw error;
  }
}

async function needsReview(
  args: { emailMessageId: string; envelope: Envelope; source: BookingSource; extraction: ExtractedBookingInfo },
  reason: string,
) {
  await ingestInquiryMessage(args);
  await markNeedsReviewNote(args.emailMessageId, reason);
}

async function markNeedsReviewNote(emailMessageId: string, reason: string) {
  await db.processedEmailMessage.update({
    where: { emailMessageId },
    data: { status: "NEEDS_REVIEW", error: reason },
  });
}

async function recordProcessed(
  args: { emailMessageId: string; envelope: Envelope; source: BookingSource; extraction: ExtractedBookingInfo },
  reservationId: string | null,
  messageId: string | null,
  status: "PROCESSED" | "FAILED" = "PROCESSED",
  error?: string,
) {
  await db.processedEmailMessage.create({
    data: {
      emailMessageId: args.emailMessageId,
      receivedAt: args.envelope.receivedAt,
      fromAddress: args.envelope.from,
      subject: args.envelope.subject,
      source: args.source,
      classification: args.extraction.classification,
      confidence: args.extraction.confidence,
      status,
      error,
      reservationId,
      messageId,
    },
  });
}
