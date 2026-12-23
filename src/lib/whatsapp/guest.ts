import { db } from "@/lib/db";
import { alertTeam } from "@/lib/notifications/alert";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { getDigestMembers } from "@/lib/whatsapp/digest";
import { GUEST_HOLDING_REPLY, displayPhone, formatGuestForward, shouldSendHoldingReply } from "@/lib/whatsapp/guest-format";
import { maskPhone } from "@/lib/whatsapp/phone";
import { sendToTeamMember } from "@/lib/whatsapp/team";

/**
 * A message from someone who isn't on the team. The bot never answers it
 * with the assistant: it sends one fixed holding reply a day, keeps the
 * message in the admin's Messages, and passes it to the 9 PM plan's people.
 */
export async function handleGuestMessage(message: {
  phone: string;
  text: string | null;
  type: string;
  profileName?: string;
}): Promise<void> {
  const { phone, text, type, profileName } = message;
  const name = profileName ?? null;

  await db.message.create({
    data: {
      channel: "WHATSAPP",
      direction: "INBOUND",
      subject: `WhatsApp from ${name ? `${name}, ` : ""}${displayPhone(phone)}`,
      body: text ?? `[${type}]`,
      status: "DELIVERED",
    },
  });

  const lastReply = await db.whatsAppMessage.findFirst({
    where: { phone, direction: "OUTBOUND", kind: "GUEST_REPLY" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (shouldSendHoldingReply(lastReply?.createdAt ?? null)) {
    // The guest wrote first, so plain text is allowed inside their 24 hours.
    const result = await sendWhatsAppText(phone, GUEST_HOLDING_REPLY);
    await db.whatsAppMessage.create({
      data: {
        waMessageId: result.waMessageId ?? null,
        phone,
        direction: "OUTBOUND",
        kind: "GUEST_REPLY",
        body: GUEST_HOLDING_REPLY,
        status: result.status,
        error: result.error ?? null,
      },
    });
    if (result.status === "FAILED") console.error(`[whatsapp] holding reply to ${maskPhone(phone)} failed: ${result.error}`);
  }

  const forward = formatGuestForward({ phone, name, text, type });
  for (const member of await getDigestMembers()) {
    await sendToTeamMember(member, forward).catch((error) =>
      console.error(`[whatsapp] passing a guest message to ${maskPhone(member.phone)} failed`, error),
    );
  }

  await alertTeam({
    type: "CHAT_INQUIRY",
    title: "WhatsApp message from a guest",
    body: `${name ? `${name} - ` : ""}${(text ?? `[${type}]`).slice(0, 120)}`,
    severity: "WARNING",
    link: "/admin/messages",
    details: [`From: ${displayPhone(phone)}`],
  }).catch((error) => console.error("[whatsapp] guest alert failed", error));
}
