import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "@/lib/db";
import { getAnthropicClient } from "@/lib/ai/anthropic";
import { GuestConflictError, InventoryConflictError } from "@/lib/booking/create-reservation";
import { addManualBooking } from "@/lib/booking/manual-booking";
import { parseISODate } from "@/lib/dates";
import { alertTeam } from "@/lib/notifications/alert";
import { indiaToday, isConfirmation, isRejection, toConversation } from "@/lib/whatsapp/assistant-helpers";
import { formatINR } from "@/lib/format";
import {
  describePendingBooking,
  MESSAGE_KIND_LABELS,
  runTeamTool,
  TEAM_TOOLS,
  type PendingActionKind,
  type PendingBookingPayload,
  type PendingGuestMessagePayload,
  type PendingPaymentPayload,
} from "@/lib/whatsapp/tools";
import type { WhatsAppTeamMember } from "@/lib/whatsapp/team";

/**
 * The team's WhatsApp assistant. It answers questions about bookings, homes
 * and money from the site's database, hands out each home's saved guest
 * messages, and prepares changes (a new booking, a payment received, a
 * guest message to save). Every change waits for the team member's own
 * YES, which is handled here in code - never by the model.
 */

// Claude Opus 5.6 by default. It needs 30-day data retention on the
// Anthropic account. WHATSAPP_ASSISTANT_MODEL can name another model.
const MODEL = process.env.WHATSAPP_ASSISTANT_MODEL?.trim() || "claude-opus-5-6";
const HISTORY_HOURS = 12;
const HISTORY_MESSAGES = 16;
const MAX_TOOL_ROUNDS = 6;

function systemPrompt(member: WhatsAppTeamMember) {
  return `You are the Lime Kraft Stays team assistant on WhatsApp. Lime Kraft Stays runs short-stay homes in Indore, listed on Airbnb, Booking.com, Agoda and its own site, limekraftstays.com. You are talking to ${member.name}, a member of the team (role: ${member.role}). Guests never reach you.

Today is ${indiaToday()} in India. Read dates without a year as the nearest upcoming one; "tonight" means today's date as check-in.

How to work:
- Answer from the tools, never from memory or guesses. If a tool returns nothing, say so plainly.
- To add a booking the team got (by phone, walk-in, or an OTA booking that isn't on the site yet), collect home, check-in, check-out, guest name, adults, where it came from, the amount and, for direct bookings, any advance already taken. Ask one short question for anything missing, then call propose_booking. Show the summary it returns and ask them to reply YES to add it. Never say a booking is added: only their YES adds it.
- When they say a guest paid (advance, part payment or the balance), find the booking, then call propose_payment with the amount received now. Show the summary and ask for YES. Only their YES records it.
- For advance and amounts to collect, use payments_due or the booking's own lines. Airbnb and Agoda guests pay those sites, so there's nothing to collect for them. For Booking.com, say it may have been paid online.
- Each home has a saved check-in message, check-out message and house rules. When they ask for one, call get_guest_message and reply with the saved text exactly as it is, with nothing before or after it, so they can forward it to the guest. If nothing is saved yet, say so, give what the site's listing has, and offer to save their own version.
- When they send a new version of one of those messages to keep, call propose_guest_message with their text word for word, show the summary and ask for YES.
- You can't cancel bookings, change prices or dates, block dates, or change anything on Airbnb, Booking.com or Agoda. Say so and point them to the site's admin for those.
- The site's calendar doesn't update the OTAs. When a home is free on the site, it may still be taken on an OTA, so say that when it matters.
- Check-in is from 2 PM, strictly, with no early check-ins.

How to write: this is WhatsApp on a phone. Lead with the answer in one short line. Keep it under about 80 words unless they asked for a list. Use *bold* for names of homes or totals sparingly, "-" for list lines, and no tables, headings or markdown links. Give dates like 24 Dec and money like ₹12,000.`;
}

async function loadConversation(phone: string): Promise<Anthropic.MessageParam[]> {
  const since = new Date(Date.now() - HISTORY_HOURS * 60 * 60 * 1000);
  const rows = await db.whatsAppMessage.findMany({
    where: { phone, createdAt: { gte: since }, body: { not: "" } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_MESSAGES,
    select: { direction: true, body: true },
  });
  return toConversation(rows.reverse());
}

async function addPendingBooking(member: WhatsAppTeamMember, payload: PendingBookingPayload): Promise<string> {
  try {
    const result = await addManualBooking(
      {
        propertyId: payload.propertyId,
        unitId: payload.unitId,
        checkIn: parseISODate(payload.checkIn),
        checkOut: parseISODate(payload.checkOut),
        adults: payload.adults,
        children: payload.children,
        guest: { name: payload.guestName, email: payload.guestEmail, phone: payload.guestPhone },
        source: payload.source,
        status: "CONFIRMED",
        grossRevenue: payload.amount,
        platformFee: payload.platformFee,
        hostTax: 0,
        otherCharges: 0,
        advancePaid: payload.advancePaid ?? 0,
        internalNotes: [payload.notes, `Added on WhatsApp by ${member.name}`].filter(Boolean).join("\n"),
        // Team-only for now: the guest gets nothing from the site.
        notifyGuest: false,
      },
      { userId: member.id, userName: member.name, via: "WhatsApp" },
    );

    // confirmReservation skips the team alert when the guest isn't notified,
    // so tell the rest of the team here.
    await alertTeam({
      type: "NEW_BOOKING",
      title: "Booking added on WhatsApp",
      emailSubject: `Booking added on WhatsApp · ${result.code} · ${payload.propertyName}`,
      body: `${member.name} added ${result.code} for ${payload.guestName}.`,
      details: ["", `Booking: ${result.code}`, ...describePendingBooking(payload).replace(/\*/g, "").split("\n")],
      link: `/admin/reservations?code=${result.code}`,
      skipWhatsAppUserId: member.id,
    });

    return [
      `Added *${result.code}*.`,
      describePendingBooking(payload),
      "",
      payload.source === "DIRECT" || payload.source === "OTHER"
        ? "Please close these dates on Airbnb, Booking.com and Agoda, since the site doesn't do that."
        : "Please close these dates on the other booking sites, since the site doesn't do that.",
    ].join("\n");
  } catch (error) {
    if (error instanceof InventoryConflictError) {
      return "Those nights were just taken on the site, so nothing was added. Send the booking again with other dates.";
    }
    if (error instanceof GuestConflictError) {
      return "That phone and email belong to two different guests on the site, so nothing was added. Send it again with only one of them.";
    }
    console.error("[whatsapp] adding a booking failed", error);
    return "Something went wrong and the booking was not added. Please add it in the admin instead.";
  }
}

async function recordPayment(member: WhatsAppTeamMember, p: PendingPaymentPayload): Promise<string> {
  const today = indiaToday();
  const how = p.method ? ` by ${p.method.toLowerCase().replace("_", " ")}` : "";
  const line = `${formatINR(p.amount)} received${how} on ${today}, recorded on WhatsApp by ${member.name}${p.note ? ` (${p.note})` : ""}`;
  // Only add to the advance if nobody recorded another payment in between,
  // so a payment can't be counted twice.
  const updated = await db.reservation.updateMany({
    where: { id: p.reservationId, advancePaid: p.advanceBefore, status: { not: "CANCELLED" } },
    data: { advancePaid: { increment: p.amount } },
  });
  if (updated.count === 0) {
    return `${p.code} changed since you sent this (another payment, or it was cancelled), so nothing was recorded. Ask me about ${p.code} and send the payment again.`;
  }
  const r = await db.reservation.findUniqueOrThrow({
    where: { id: p.reservationId },
    select: { internalNotes: true, total: true, advancePaid: true },
  });
  await db.reservation.update({
    where: { id: p.reservationId },
    data: { internalNotes: [r.internalNotes, line].filter(Boolean).join("\n") },
  });
  await db.auditLog.create({
    data: {
      userId: member.id,
      userName: member.name,
      action: "RESERVATION_UPDATED",
      entityType: "Reservation",
      entityId: p.reservationId,
      reservationId: p.reservationId,
      summary: `${p.code}: ${line}`,
    },
  });
  const left = Math.max(0, Number(r.total) - Number(r.advancePaid));
  return `Recorded ${formatINR(p.amount)} on *${p.code}*. Received in all: ${formatINR(Number(r.advancePaid))}. ${
    left > 0 ? `Left to collect: *${formatINR(left)}*.` : "Fully paid now."
  }`;
}

async function saveGuestMessage(member: WhatsAppTeamMember, p: PendingGuestMessagePayload): Promise<string> {
  await db.propertyGuestMessage.upsert({
    where: { propertyId_kind: { propertyId: p.propertyId, kind: p.kind } },
    create: { propertyId: p.propertyId, kind: p.kind, body: p.body, updatedById: member.id },
    update: { body: p.body, updatedById: member.id },
  });
  return `Saved the ${MESSAGE_KIND_LABELS[p.kind]} for *${p.propertyName}*. Ask me for it any time and I'll send it ready to forward.`;
}

async function runPendingAction(member: WhatsAppTeamMember, kind: string, payload: unknown): Promise<string> {
  switch (kind as PendingActionKind) {
    case "ADD_BOOKING":
      return addPendingBooking(member, payload as PendingBookingPayload);
    case "RECORD_PAYMENT":
      return recordPayment(member, payload as PendingPaymentPayload);
    case "SAVE_GUEST_MESSAGE":
      return saveGuestMessage(member, payload as PendingGuestMessagePayload);
    default:
      return "I couldn't tell what that YES was for, so nothing changed. Send it again.";
  }
}

const PENDING_NOUN: Record<PendingActionKind, string> = {
  ADD_BOOKING: "booking",
  RECORD_PAYMENT: "payment",
  SAVE_GUEST_MESSAGE: "message",
};

/**
 * Handles one message from a team member and returns the reply to send.
 * The message itself has already been stored by the webhook.
 */
export async function handleTeamMessage(member: WhatsAppTeamMember, text: string): Promise<string> {
  const pending = await db.whatsAppPendingAction.findUnique({ where: { phone: member.phone } });
  const livePending = pending && pending.expiresAt > new Date() ? pending : null;
  if (pending && !livePending) {
    await db.whatsAppPendingAction.delete({ where: { id: pending.id } }).catch(() => {});
  }

  if (livePending && isConfirmation(text)) {
    // Delete first, so a second YES (or a retried webhook) can't add it twice.
    const claimed = await db.whatsAppPendingAction.deleteMany({ where: { id: livePending.id } });
    if (claimed.count === 0) return "That was already handled.";
    return runPendingAction(member, livePending.kind, livePending.payload);
  }
  if (livePending && isRejection(text)) {
    await db.whatsAppPendingAction.deleteMany({ where: { id: livePending.id } });
    return "Okay, I left it as it was.";
  }
  if (!livePending && isConfirmation(text)) {
    return "There's nothing waiting for a YES right now. Send me the details again and I'll set it up.";
  }

  const client = await getAnthropicClient();
  if (!client) {
    return "The assistant isn't set up yet: the site has no Anthropic key. Booking updates still come through here.";
  }

  const messages = await loadConversation(member.phone);
  if (messages.length === 0 || messages.at(-1)?.role !== "user") {
    messages.push({ role: "user", content: text });
  }
  if (livePending) {
    messages.push({
      role: "system",
      content: `A ${PENDING_NOUN[livePending.kind as PendingActionKind] ?? "change"} is waiting for this team member's YES:\n${livePending.summary}\nIf they change something, call the same propose_ tool again with the full corrected details.`,
    } as unknown as Anthropic.MessageParam);
  }

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system: systemPrompt(member),
        tools: TEAM_TOOLS,
        messages: messages as Anthropic.Beta.BetaMessageParam[],
        output_config: { effort: "medium" },
        // Route around a refusal instead of leaving the team with no answer.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });

      if (response.stop_reason === "refusal") {
        return "I can't help with that one. Try asking another way, or check the admin.";
      }
      if (response.stop_reason !== "tool_use") {
        const reply = response.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        return reply || "Sorry, could you say that another way?";
      }

      messages.push({ role: "assistant", content: response.content } as Anthropic.MessageParam);
      const toolUses = response.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );
      const results = await Promise.all(
        toolUses.map(async (use) => {
          try {
            const outcome = await runTeamTool(use.name, use.input, { member });
            return { type: "tool_result" as const, tool_use_id: use.id, content: JSON.stringify(outcome) };
          } catch (error) {
            console.error(`[whatsapp] tool ${use.name} failed`, error);
            return {
              type: "tool_result" as const,
              tool_use_id: use.id,
              content: "That lookup failed on the site.",
              is_error: true,
            };
          }
        }),
      );
      messages.push({ role: "user", content: results });
    }
    return "That took too many steps. Could you ask a narrower question?";
  } catch (error) {
    console.error("[whatsapp] assistant request failed", error);
    return "The assistant hit an error just now. Please try again in a minute.";
  }
}
