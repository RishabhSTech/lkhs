import { Prisma, type Guest } from "@prisma/client";

/**
 * One guest profile per person. Every place that files a guest (website
 * bookings, bookings entered by hand, the homestay@ mailbox import) goes
 * through findGuest / findOrCreateGuest so the same person isn't filed again
 * because their email had a capital letter, their number had a +91 or a
 * space, or the OTA email had no contact details at all.
 */

type Client = Prisma.TransactionClient;

export type GuestDetails = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
};

/** Names that mean "we don't know who this is" - never matched on. */
const PLACEHOLDER_NAMES = new Set(["guest", "unknown", "n/a", "na", "-"]);

export function normalizeEmail(email: string | null | undefined): string | null {
  const clean = email?.trim().toLowerCase();
  return clean ? clean : null;
}

/**
 * The digits that identify a phone number: everything but digits dropped,
 * then the last 10 kept, so "+91 98765 43210", "098765-43210" and
 * "9876543210" are the same number. Shorter numbers are kept whole.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = phone?.replace(/\D/g, "") ?? "";
  if (digits.length < 6) return null;
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Lower case, single spaces; null for an empty or placeholder name. */
export function nameKey(name: string | null | undefined): string | null {
  const clean = name?.trim().replace(/\s+/g, " ").toLowerCase();
  if (!clean || PLACEHOLDER_NAMES.has(clean)) return null;
  return clean;
}

export class GuestConflictError extends Error {
  constructor() {
    super("That email and phone number belong to different guests. Use one guest's details or leave one field blank.");
    this.name = "GuestConflictError";
  }
}

async function findByPhone(client: Client, phone: string | null | undefined): Promise<Guest | null> {
  const key = phoneKey(phone);
  if (!key) return null;
  const rows = await client.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Guest"
    WHERE phone IS NOT NULL
      AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${key}
    ORDER BY "createdAt" ASC
    LIMIT 1`;
  return rows[0] ? client.guest.findUnique({ where: { id: rows[0].id } }) : null;
}

async function findByName(client: Client, name: string | null | undefined): Promise<Guest | null> {
  const key = nameKey(name);
  if (!key) return null;
  const rows = await client.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Guest"
    WHERE lower(regexp_replace(trim(name), '\\s+', ' ', 'g')) = ${key}
    ORDER BY "createdAt" ASC
    LIMIT 2`;
  // Two different people with the same name: don't guess between them.
  return rows.length === 1 ? client.guest.findUnique({ where: { id: rows[0].id } }) : null;
}

/**
 * Finds the guest these details belong to, or null.
 *
 * Email first (any case), then phone (by its digits). Only when the details
 * carry neither - as with Airbnb and Booking.com emails - is the name used,
 * and then only if exactly one guest has it.
 *
 * Throws GuestConflictError when the email and phone point at two different
 * guests, unless `onConflict: "email"` says to take the email's guest.
 */
export async function findGuest(
  client: Client,
  details: GuestDetails,
  options: { onConflict?: "throw" | "email"; matchName?: boolean } = {},
): Promise<Guest | null> {
  const email = normalizeEmail(details.email);
  const [emailGuest, phoneGuest] = await Promise.all([
    email
      ? client.guest.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
          orderBy: { createdAt: "asc" },
        })
      : Promise.resolve(null),
    findByPhone(client, details.phone),
  ]);

  if (emailGuest && phoneGuest && emailGuest.id !== phoneGuest.id) {
    if ((options.onConflict ?? "throw") === "throw") throw new GuestConflictError();
    return emailGuest;
  }
  if (emailGuest ?? phoneGuest) return emailGuest ?? phoneGuest;

  if (options.matchName !== false && !email && !phoneKey(details.phone)) {
    return findByName(client, details.name);
  }
  return null;
}

/**
 * The guest for these details, created if there isn't one. An existing
 * guest takes the newer email/phone where one is given and keeps its own
 * otherwise; its name is replaced only by a real (non-placeholder) name.
 */
export async function findOrCreateGuest(
  client: Client,
  details: GuestDetails & { userId?: string | null },
  options: { onConflict?: "throw" | "email" } = {},
): Promise<Guest> {
  const email = normalizeEmail(details.email);
  const phone = details.phone?.trim() || null;
  const existing = await findGuest(client, { ...details, email, phone }, options);

  if (existing) {
    return client.guest.update({
      where: { id: existing.id },
      data: {
        ...(nameKey(details.name) ? { name: details.name!.trim() } : {}),
        email: email ?? existing.email,
        phone: phone ?? existing.phone,
        userId: existing.userId ?? details.userId ?? null,
      },
    });
  }

  return client.guest.create({
    data: {
      name: details.name?.trim() || "Guest",
      email,
      phone,
      userId: details.userId ?? null,
    },
  });
}
