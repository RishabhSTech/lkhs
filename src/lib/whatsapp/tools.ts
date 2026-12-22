import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { Prisma, type BookingSource, type ReservationStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { askLime } from "@/lib/admin/ask-lime";
import { FINANCE_ROLES } from "@/lib/auth/roles";
import { findAvailableUnitId } from "@/lib/booking/availability";
import { addDays, differenceInNights, eachNight, parseISODate, toISODate } from "@/lib/dates";
import { formatINR } from "@/lib/format";
import { operatingProperty } from "@/lib/property/back-office";
import { quoteProperty } from "@/lib/pricing/quote";
import { matchHome, readISODate } from "@/lib/whatsapp/assistant-helpers";
import type { WhatsAppTeamMember } from "@/lib/whatsapp/team";

/**
 * What the team assistant can look up and do. Everything reads the site's
 * own database; the only write is a booking, and that is never made here -
 * propose_booking stores it as a pending action that runs only when the
 * team member replies YES (see assistant.ts).
 */

const LIVE_STATUSES: ReservationStatus[] = ["PENDING", "CONFIRMED", "COMPLETED"];
const SOURCES = ["DIRECT", "AIRBNB", "BOOKING_COM", "AGODA", "OTHER"] as const;
export const PENDING_ACTION_MINUTES = 30;

const SOURCE_LABELS: Record<BookingSource, string> = {
  DIRECT: "Direct",
  AIRBNB: "Airbnb",
  BOOKING_COM: "Booking.com",
  AGODA: "Agoda",
  OTHER: "Other",
};

export const TEAM_TOOLS: Anthropic.Tool[] = [
  {
    name: "list_homes",
    description:
      "Lists the homes Lime Kraft runs today with their id, bedrooms, guest capacity, check-in and check-out times and area. Call it when you need a home's exact name or id.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "find_bookings",
    description:
      "Finds bookings whose stay overlaps a date range (inclusive). Use it for 'who is staying', 'are we booked', 'bookings this week', or to look up a guest by name. Cancelled bookings are left out unless include_cancelled is true.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "First date, YYYY-MM-DD." },
        to: { type: "string", description: "Last date, YYYY-MM-DD (inclusive)." },
        home: { type: "string", description: "Optional home name or id to narrow the search." },
        guest_name: { type: "string", description: "Optional part of the guest's name." },
        include_cancelled: { type: "boolean" },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "get_booking",
    description: "Full details of one booking by its code, e.g. LK-2026BDC7.",
    input_schema: {
      type: "object",
      properties: { code: { type: "string" } },
      required: ["code"],
      additionalProperties: false,
    },
  },
  {
    name: "day_plan",
    description:
      "Everything happening on one date: check-ins, check-outs, guests staying over, cleaning tasks, and arriving guests whose ID upload is missing.",
    input_schema: {
      type: "object",
      properties: { date: { type: "string", description: "YYYY-MM-DD" } },
      required: ["date"],
      additionalProperties: false,
    },
  },
  {
    name: "check_availability",
    description:
      "Whether a home is free for a stay on the site's calendar, which nights are taken if not, and the site's own price for those nights. Check-out date is the morning the guest leaves.",
    input_schema: {
      type: "object",
      properties: {
        home: { type: "string" },
        check_in: { type: "string", description: "YYYY-MM-DD" },
        check_out: { type: "string", description: "YYYY-MM-DD, after check_in" },
      },
      required: ["home", "check_in", "check_out"],
      additionalProperties: false,
    },
  },
  {
    name: "occupancy",
    description: "Nights booked and blocked per home over a date range (inclusive), with the occupancy percentage.",
    input_schema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD" },
        to: { type: "string", description: "YYYY-MM-DD (inclusive)" },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "money_question",
    description:
      "Answers a question about revenue, expenses, profit, ROI or budgets from the site's finance records, e.g. 'how much revenue this month'. Only for team members with finance access.",
    input_schema: {
      type: "object",
      properties: { question: { type: "string" } },
      required: ["question"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_booking",
    description:
      "Prepares a booking the team got (phone, walk-in, OTA or direct) for adding to the site. It checks the dates are free and saves it as waiting for the team member's YES; nothing is added until they reply YES. Ask for anything missing first: home, check-in, check-out, guest name, number of adults, where it came from, and the amount. Calling it again replaces the waiting booking.",
    input_schema: {
      type: "object",
      properties: {
        home: { type: "string" },
        check_in: { type: "string", description: "YYYY-MM-DD" },
        check_out: { type: "string", description: "YYYY-MM-DD" },
        guest_name: { type: "string" },
        guest_phone: { type: "string" },
        guest_email: { type: "string" },
        adults: { type: "integer", minimum: 1, maximum: 16 },
        children: { type: "integer", minimum: 0, maximum: 16 },
        source: { type: "string", enum: [...SOURCES] },
        amount: { type: "number", description: "Total the guest pays for the stay, in rupees." },
        platform_fee: { type: "number", description: "OTA commission in rupees, if known." },
        notes: { type: "string", description: "Anything else to keep on the booking." },
      },
      required: ["home", "check_in", "check_out", "guest_name", "adults", "source", "amount"],
      additionalProperties: false,
    },
  },
];

type ToolOutcome = Record<string, unknown>;

async function operatingHomes() {
  return db.property.findMany({
    where: { ...operatingProperty, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      bedrooms: true,
      maxGuests: true,
      locationArea: true,
      checkInFrom: true,
      checkOutBy: true,
      units: { select: { id: true }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { name: "asc" },
  });
}

async function resolveHome(query: string) {
  const homes = await operatingHomes();
  const match = matchHome(query, homes);
  if ("home" in match) return { home: match.home };
  return { error: match.error, candidates: match.candidates.map((h) => h.name) };
}

function dateRange(fromRaw: unknown, toRaw: unknown) {
  const from = readISODate(fromRaw);
  const to = readISODate(toRaw);
  if (!from || !to) return { error: "Dates must be real calendar dates written as YYYY-MM-DD." };
  if (to < from) return { error: "The end date is before the start date." };
  const days = differenceInNights(parseISODate(from), parseISODate(to)) + 1;
  if (days > 92) return { error: "Ask about three months or less at a time." };
  return { from: parseISODate(from), to: parseISODate(to) };
}

function bookingLine(r: {
  code: string;
  status: ReservationStatus;
  source: BookingSource;
  checkIn: Date;
  checkOut: Date;
  nights: number;
  adults: number;
  children: number;
  total: Prisma.Decimal;
  property: { name: string };
  guest: { name: string };
  rawData?: Prisma.JsonValue | null;
}) {
  const raw = (r.rawData ?? {}) as { checkOutPending?: boolean };
  return {
    code: r.code,
    home: r.property.name,
    guest: r.guest.name,
    check_in: toISODate(r.checkIn),
    check_out: toISODate(r.checkOut),
    check_out_still_unknown: raw.checkOutPending === true ? true : undefined,
    nights: r.nights,
    guests: r.children ? `${r.adults} adults, ${r.children} children` : `${r.adults} adults`,
    source: SOURCE_LABELS[r.source],
    status: r.status,
    total: formatINR(Number(r.total)),
  };
}

const BOOKING_SELECT = {
  code: true,
  status: true,
  source: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  adults: true,
  children: true,
  total: true,
  rawData: true,
  property: { select: { name: true } },
  guest: { select: { name: true } },
} satisfies Prisma.ReservationSelect;

export type ToolContext = { member: WhatsAppTeamMember };

export async function runTeamTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case "list_homes": {
      const homes = await operatingHomes();
      return {
        homes: homes.map((h) => ({
          id: h.id,
          name: h.name,
          bedrooms: h.bedrooms,
          max_guests: h.maxGuests,
          area: h.locationArea,
          check_in_from: h.checkInFrom,
          check_out_by: h.checkOutBy,
        })),
      };
    }

    case "find_bookings": {
      const range = dateRange(args.from, args.to);
      if ("error" in range) return range;
      let propertyId: string | undefined;
      if (typeof args.home === "string" && args.home.trim()) {
        const found = await resolveHome(args.home);
        if ("error" in found) return found;
        propertyId = found.home.id;
      }
      const rows = await db.reservation.findMany({
        where: {
          checkIn: { lte: range.to },
          checkOut: { gt: range.from },
          ...(args.include_cancelled ? {} : { status: { in: LIVE_STATUSES } }),
          ...(propertyId ? { propertyId } : {}),
          ...(typeof args.guest_name === "string" && args.guest_name.trim()
            ? { guest: { name: { contains: args.guest_name.trim(), mode: "insensitive" as const } } }
            : {}),
        },
        select: BOOKING_SELECT,
        orderBy: { checkIn: "asc" },
        take: 40,
      });
      return { count: rows.length, bookings: rows.map(bookingLine), capped: rows.length === 40 || undefined };
    }

    case "get_booking": {
      const code = String(args.code ?? "").trim().toUpperCase();
      const r = await db.reservation.findUnique({
        where: { code },
        select: {
          ...BOOKING_SELECT,
          internalNotes: true,
          platformFee: true,
          createdAt: true,
          guest: { select: { name: true, phone: true, email: true } },
          reservationGuests: { select: { name: true, idNumber: true } },
        },
      });
      if (!r) return { error: `No booking with code ${code}.` };
      const idsMissing = r.reservationGuests.filter((g) => !g.idNumber).length;
      return {
        ...bookingLine(r),
        guest_phone: r.guest.phone ?? "not on file",
        guest_email: r.guest.email ?? "not on file",
        platform_fee: formatINR(Number(r.platformFee)),
        notes: r.internalNotes ?? undefined,
        guests_without_id: idsMissing,
        added_on: toISODate(r.createdAt),
      };
    }

    case "day_plan": {
      const day = readISODate(args.date);
      if (!day) return { error: "Give the date as YYYY-MM-DD." };
      const date = parseISODate(day);
      const [arriving, leaving, staying, cleanings] = await Promise.all([
        db.reservation.findMany({
          where: { checkIn: date, status: { in: LIVE_STATUSES } },
          select: { ...BOOKING_SELECT, reservationGuests: { select: { idNumber: true } } },
        }),
        db.reservation.findMany({ where: { checkOut: date, status: { in: LIVE_STATUSES } }, select: BOOKING_SELECT }),
        db.reservation.findMany({
          where: { checkIn: { lt: date }, checkOut: { gt: date }, status: { in: LIVE_STATUSES } },
          select: BOOKING_SELECT,
        }),
        db.cleaningTask.findMany({
          where: { scheduledDate: date },
          select: {
            status: true,
            property: { select: { name: true } },
            assignedTo: { select: { name: true } },
          },
        }),
      ]);
      return {
        date: day,
        check_ins: arriving.map((r) => ({
          ...bookingLine(r),
          guests_without_id: r.reservationGuests.filter((g) => !g.idNumber).length,
        })),
        check_outs: leaving.map(bookingLine),
        staying_over: staying.map(bookingLine),
        cleanings: cleanings.map((c) => ({
          home: c.property.name,
          status: c.status,
          assigned_to: c.assignedTo?.name ?? "nobody yet",
        })),
      };
    }

    case "check_availability": {
      const found = await resolveHome(String(args.home ?? ""));
      if ("error" in found) return found;
      const checkIn = readISODate(args.check_in);
      const checkOut = readISODate(args.check_out);
      if (!checkIn || !checkOut || checkOut <= checkIn) {
        return { error: "Give check-in and check-out as YYYY-MM-DD, with check-out after check-in." };
      }
      const from = parseISODate(checkIn);
      const to = parseISODate(checkOut);
      const unitIds = found.home.units.map((u) => u.id);
      const taken = await db.inventoryNight.findMany({
        where: { unitId: { in: unitIds }, date: { gte: from, lt: to } },
        select: {
          date: true,
          blockReason: true,
          reservation: { select: { code: true, guest: { select: { name: true } } } },
        },
        orderBy: { date: "asc" },
      });
      const free = (await findAvailableUnitId(found.home.id, from, to)) !== null;
      let price: Record<string, unknown> | undefined;
      if (free) {
        const property = await db.property.findUniqueOrThrow({
          where: { id: found.home.id },
          include: { pricingRules: { where: { isActive: true } } },
        });
        const quote = await quoteProperty(property, from, to);
        price = {
          nights: quote.nightCount,
          average_per_night: formatINR(quote.averageNightlyRate),
          total_on_site: formatINR(quote.total),
        };
      }
      return {
        home: found.home.name,
        check_in: checkIn,
        check_out: checkOut,
        free_on_site: free,
        taken_nights: taken.map((n) => ({
          night: toISODate(n.date),
          by: n.reservation ? `${n.reservation.code} (${n.reservation.guest.name})` : `blocked: ${n.blockReason ?? "no reason given"}`,
        })),
        site_price: price,
        note: "This is the site's calendar. Airbnb, Booking.com and Agoda may have their own bookings or blocks.",
      };
    }

    case "occupancy": {
      const range = dateRange(args.from, args.to);
      if ("error" in range) return range;
      const totalNights = differenceInNights(range.from, range.to) + 1;
      const homes = await operatingHomes();
      const nights = await db.inventoryNight.findMany({
        where: {
          unit: { propertyId: { in: homes.map((h) => h.id) } },
          date: { gte: range.from, lt: addDays(range.to, 1) },
        },
        select: { reservationId: true, unit: { select: { propertyId: true } } },
      });
      return {
        from: toISODate(range.from),
        to: toISODate(range.to),
        nights_in_range: totalNights,
        homes: homes.map((h) => {
          const mine = nights.filter((n) => n.unit.propertyId === h.id);
          const booked = mine.filter((n) => n.reservationId).length;
          return {
            home: h.name,
            booked_nights: booked,
            blocked_nights: mine.length - booked,
            occupancy: `${Math.round((booked / totalNights) * 100)}%`,
          };
        }),
      };
    }

    case "money_question": {
      if (!FINANCE_ROLES.includes(ctx.member.role)) {
        return { error: "This team member doesn't have finance access on the site." };
      }
      const answer = await askLime(String(args.question ?? ""));
      return {
        answer: answer.answer,
        detail: answer.detail,
        understood: answer.matched,
      };
    }

    case "propose_booking":
      return proposeBooking(args, ctx);

    default:
      return { error: `Unknown tool ${name}.` };
  }
}

export type PendingBookingPayload = {
  propertyId: string;
  propertyName: string;
  unitId: string;
  checkIn: string;
  checkOut: string;
  guestName: string;
  guestPhone: string | null;
  guestEmail: string | null;
  adults: number;
  children: number;
  source: BookingSource;
  amount: number;
  platformFee: number;
  notes: string | null;
};

async function proposeBooking(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const found = await resolveHome(String(args.home ?? ""));
  if ("error" in found) return found;
  const home = found.home;

  const checkIn = readISODate(args.check_in);
  const checkOut = readISODate(args.check_out);
  if (!checkIn || !checkOut || checkOut <= checkIn) {
    return { error: "Check-in and check-out must be YYYY-MM-DD, with check-out after check-in." };
  }
  const guestName = typeof args.guest_name === "string" ? args.guest_name.trim() : "";
  if (guestName.length < 2) return { error: "Ask for the guest's name." };
  const adults = Number(args.adults);
  const children = args.children === undefined ? 0 : Number(args.children);
  if (!Number.isInteger(adults) || adults < 1 || adults > 16) return { error: "Adults must be between 1 and 16." };
  if (!Number.isInteger(children) || children < 0 || children > 16) return { error: "Children must be between 0 and 16." };
  if (adults + children > home.maxGuests) {
    return { error: `${home.name} takes ${home.maxGuests} guests at most.` };
  }
  const source = SOURCES.find((s) => s === args.source);
  if (!source) return { error: "Source must be one of DIRECT, AIRBNB, BOOKING_COM, AGODA, OTHER." };
  const amount = Number(args.amount);
  const platformFee = args.platform_fee === undefined ? 0 : Number(args.platform_fee);
  if (!Number.isFinite(amount) || amount < 0) return { error: "Ask for the amount the guest pays." };
  if (!Number.isFinite(platformFee) || platformFee < 0 || platformFee > amount) {
    return { error: "The platform fee can't be negative or more than the amount." };
  }

  const from = parseISODate(checkIn);
  const to = parseISODate(checkOut);
  const unitId = await findAvailableUnitId(home.id, from, to);
  if (!unitId) {
    const taken = await db.inventoryNight.findMany({
      where: { unit: { propertyId: home.id }, date: { gte: from, lt: to } },
      select: { date: true, reservation: { select: { code: true } }, blockReason: true },
      orderBy: { date: "asc" },
    });
    return {
      error: `${home.name} is not free on the site for ${checkIn} to ${checkOut}. Nothing was saved.`,
      taken_nights: taken.map((n) => `${toISODate(n.date)}: ${n.reservation?.code ?? `blocked (${n.blockReason ?? "no reason"})`}`),
    };
  }

  const payload: PendingBookingPayload = {
    propertyId: home.id,
    propertyName: home.name,
    unitId,
    checkIn,
    checkOut,
    guestName,
    guestPhone: typeof args.guest_phone === "string" && args.guest_phone.trim() ? args.guest_phone.trim() : null,
    guestEmail: typeof args.guest_email === "string" && args.guest_email.trim() ? args.guest_email.trim() : null,
    adults,
    children,
    source,
    amount,
    platformFee,
    notes: typeof args.notes === "string" && args.notes.trim() ? args.notes.trim() : null,
  };
  const summary = describePendingBooking(payload);

  await db.whatsAppPendingAction.upsert({
    where: { phone: ctx.member.phone },
    create: {
      phone: ctx.member.phone,
      userId: ctx.member.id,
      kind: "ADD_BOOKING",
      payload: payload as unknown as Prisma.InputJsonValue,
      summary,
      expiresAt: new Date(Date.now() + PENDING_ACTION_MINUTES * 60_000),
    },
    update: {
      userId: ctx.member.id,
      kind: "ADD_BOOKING",
      payload: payload as unknown as Prisma.InputJsonValue,
      summary,
      expiresAt: new Date(Date.now() + PENDING_ACTION_MINUTES * 60_000),
    },
  });

  return {
    saved_for_confirmation: true,
    summary,
    instruction: `Show this summary and ask them to reply YES to add it, or tell you what to change. It waits ${PENDING_ACTION_MINUTES} minutes.`,
  };
}

export function describePendingBooking(p: PendingBookingPayload): string {
  const nights = eachNight(parseISODate(p.checkIn), parseISODate(p.checkOut)).length;
  return [
    `*${p.propertyName}*`,
    `${p.checkIn} to ${p.checkOut} (${nights} ${nights === 1 ? "night" : "nights"})`,
    `Guest: ${p.guestName}${p.guestPhone ? `, ${p.guestPhone}` : ""}`,
    `Guests: ${p.adults} ${p.adults === 1 ? "adult" : "adults"}${p.children ? `, ${p.children} ${p.children === 1 ? "child" : "children"}` : ""}`,
    `From: ${SOURCE_LABELS[p.source]}`,
    `Amount: ${formatINR(p.amount)}${p.platformFee ? ` (platform fee ${formatINR(p.platformFee)})` : ""}`,
    ...(p.notes ? [`Notes: ${p.notes}`] : []),
  ].join("\n");
}
