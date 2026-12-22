import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "@/lib/db";
import { getAnthropicClient } from "@/lib/ai/anthropic";
import { GuestConflictError, InventoryConflictError } from "@/lib/booking/create-reservation";
import { addManualBooking } from "@/lib/booking/manual-booking";
import { parseISODate } from "@/lib/dates";
import { alertTeam } from "@/lib/notifications/alert";
import { indiaToday, isConfirmation, isRejection, toConversation } from "@/lib/whatsapp/assistant-helpers";
import { describePendingBooking, runTeamTool, TEAM_TOOLS, type PendingBookingPayload } from "@/lib/whatsapp/tools";
import type { WhatsAppTeamMember } from "@/lib/whatsapp/team";

/**
 * The team's WhatsApp assistant. It answers questions about bookings, homes
 * and money from the site's database, and prepares bookings the team got
 * elsewhere for adding to the site. Adding one always waits for the team
 * member's own YES, which is handled here in code - never by the model.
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
- To add a booking the team got (by phone, walk-in, or an OTA booking that isn't on the site yet), collect home, check-in, check-out, guest name, adults, where it came from and the amount, ask one short question for anything missing, then call propose_booking. Show the summary it returns and ask them to reply YES to add it. Never say a booking is added: only their YES adds it.
- You can't cancel bookings, change prices, block dates, or change anything on Airbnb, Booking.com or Agoda. Say so and point them to the site's admin for those.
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
    if (claimed.count === 0) return "That booking was already handled.";
    return addPendingBooking(member, livePending.payload as unknown as PendingBookingPayload);
  }
  if (livePending && isRejection(text)) {
    await db.whatsAppPendingAction.deleteMany({ where: { id: livePending.id } });
    return "Okay, I didn't add it.";
  }
  if (!livePending && isConfirmation(text)) {
    return "There's nothing waiting for a YES right now. Send me the booking details again and I'll set it up.";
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
      content: `A booking is waiting for this team member's YES:\n${livePending.summary}\nIf they change something, call propose_booking again with the full corrected booking.`,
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
