import { NextResponse, after } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { handleTeamMessage } from "@/lib/whatsapp/assistant";
import { handleGuestMessage } from "@/lib/whatsapp/guest";
import { describeWhatsAppWebhook, parseWhatsAppWebhook, verifyWhatsAppSignature } from "@/lib/whatsapp/client";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp/phone";
import { answerShowUpdate, findTeamMemberByPhone, sendToTeamMember } from "@/lib/whatsapp/team";
import { answerPreviewRequest } from "@/lib/whatsapp/preview-requests";
import { isNewGuestMessage } from "@/lib/whatsapp/guest-memory";
import { recordJourneyDelivery } from "@/lib/whatsapp/guest-delivery";

// The assistant may look things up a few times before it answers.
export const maxDuration = 60;

/**
 * Meta's WhatsApp Cloud API webhook for the Lime Kraft team number.
 *
 * GET is Meta's one-time subscription check (hub.verify_token must equal
 * WHATSAPP_VERIFY_TOKEN). POST carries incoming messages and delivery
 * updates, signed with the app secret (WHATSAPP_APP_SECRET); unsigned or
 * wrongly signed calls are refused, and with no secret set everything is.
 *
 * Team members - site users with a WhatsApp team role and a saved phone -
 * get the assistant, and their messages are kept for its memory. Anyone else
 * (guests) gets their automatic reply and their message is passed to the
 * team on WhatsApp; guests' messages are never stored or logged, and the
 * assistant never answers them.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (
    expected &&
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === expected
  ) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed." }, { status: 403 });
}

const STATUS_MAP: Record<string, string> = {
  sent: "SENT",
  delivered: "DELIVERED",
  read: "READ",
  failed: "FAILED",
};

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "WhatsApp webhook not configured." }, { status: 503 });
  }
  const raw = await request.text();
  if (!verifyWhatsAppSignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
    console.warn(
      `[whatsapp] webhook refused: ${request.headers.get("x-hub-signature-256") ? "signature doesn't match the app secret" : "no signature"}`,
    );
    return NextResponse.json({ error: "Bad signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  console.info(`[whatsapp] webhook received: ${describeWhatsAppWebhook(payload)}`);
  const { messages, statuses } = parseWhatsAppWebhook(payload);

  for (const update of statuses) {
    // A guest's automatic message: its delivery is kept on the journey (status only), and a failure alerts the team.
    if (await recordJourneyDelivery(update).catch(() => false)) continue;
    const status = STATUS_MAP[update.status];
    if (!status) continue;
    await db.whatsAppMessage.updateMany({
      where: { waMessageId: update.waMessageId },
      data: { status, ...(update.error ? { error: update.error } : {}) },
    });
  }

  for (const message of messages) {
    const phone = normalizeWhatsAppPhone(message.from) ?? message.from;
    const member = await findTeamMemberByPhone(phone);

    if (!member) {
      // Guests' messages are never stored or logged: they go straight to the
      // team on WhatsApp. Only a keyed hash of the message id is kept for a day,
      // so a webhook Meta re-sends is answered once.
      if (!(await isNewGuestMessage(message.waMessageId))) continue;
      const guest = { phone, text: message.text, type: message.type, profileName: message.profileName, replyId: message.replyId };
      after(async () => {
        try {
          await handleGuestMessage(guest);
        } catch {
          console.error("[whatsapp] handling a guest message failed");
        }
      });
      continue;
    }

    try {
      await db.whatsAppMessage.create({
        data: {
          waMessageId: message.waMessageId,
          phone,
          userId: member.id,
          direction: "INBOUND",
          kind: message.type,
          body: message.text ?? `[${message.type}]`,
          status: "RECEIVED",
          createdAt: message.timestamp,
        },
      });
    } catch (error) {
      // Meta re-sends a webhook it thinks we missed: answer each message once.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }

    const text = message.text;
    const replyId = message.replyId;
    // Reply after Meta has its 200, so a slow answer never makes Meta retry.
    after(async () => {
      try {
        if (await answerPreviewRequest(member, text, replyId)) return;
        if (await answerShowUpdate(member, text)) return;
        const reply = text
          ? await handleTeamMessage(member, text)
          : "I can only read text messages for now. Please type it out.";
        await sendToTeamMember(member, reply, { windowOpen: true });
      } catch (error) {
        console.error("[whatsapp] answering a team message failed", error);
      }
    });
  }

  return NextResponse.json({ ok: true });
}
