import { db } from "@/lib/db";
import { sendWhatsAppButtons, sendWhatsAppList, sendWhatsAppText, type WhatsAppSendResult } from "@/lib/whatsapp/client";
import { previewLabel, type MessagePreview } from "@/lib/whatsapp/preview-format";

/** Button ids on a preview start with this, so a tap on one is answered as a preview and not by the assistant. */
export const PREVIEW_BUTTON_PREFIX = "preview:";

const INTERACTIVE_BODY_MAX = 1024;

/** The words of a preview as WhatsApp shows them: bold header, body, grey footer. */
export function previewText(p: MessagePreview): string {
  return [p.header ? `*${p.header}*` : null, p.body, p.footer ? `_${p.footer}_` : null].filter(Boolean).join("\n\n");
}

/**
 * Sends one preview to a team member's own open chat, with its real buttons
 * or list where WhatsApp allows them, so it looks as the guest or team sees it.
 */
export async function sendPreview(phone: string, userId: string | null, p: MessagePreview, label: string): Promise<WhatsAppSendResult> {
  const body = `${label}\n\n${previewText(p)}`;
  const tag = (rows: { id: string; title: string }[]) => rows.map((r) => ({ id: `${PREVIEW_BUTTON_PREFIX}${r.id}`, title: r.title }));
  const fits = body.length <= INTERACTIVE_BODY_MAX;

  let result: WhatsAppSendResult;
  if (fits && p.buttons?.length && p.buttons.length <= 3) {
    result = await sendWhatsAppButtons(phone, body, tag(p.buttons));
  } else if (fits && p.buttons?.length && p.buttons.length <= 10) {
    result = await sendWhatsAppList(phone, body, "See the options", tag(p.buttons));
  } else if (fits && p.list) {
    result = await sendWhatsAppList(phone, body, p.list.button, tag(p.list.rows));
  } else {
    const options = p.buttons?.map((b) => b.title) ?? p.list?.rows.map((r) => r.title) ?? [];
    result = await sendWhatsAppText(phone, options.length ? `${body}\n\nButtons: ${options.join(" · ")}` : body);
  }

  if (result.status !== "LOGGED") {
    await db.whatsAppMessage.create({
      data: {
        waMessageId: result.waMessageId ?? null,
        phone,
        userId,
        direction: "OUTBOUND",
        kind: "PREVIEW",
        // Only the title: a check-in preview carries the home's Wi-Fi password and house code.
        body: `Preview: ${p.title}`,
        status: result.status,
        error: result.error ?? null,
      },
    });
  }
  return result;
}

/** Sends every preview in order. Stops at the first one Meta refuses, since the rest would fail the same way. */
export async function sendAllPreviews(phone: string, userId: string | null, previews: MessagePreview[]) {
  let sent = 0;
  for (const [i, p] of previews.entries()) {
    const result = await sendPreview(phone, userId, p, previewLabel(p, i + 1, previews.length));
    if (result.status === "FAILED") return { sent, total: previews.length, error: result.error ?? "Meta refused it." };
    sent += 1;
  }
  return { sent, total: previews.length, error: null };
}
