import { loadMessagePreviews, loadPreviewSample } from "@/lib/whatsapp/previews";
import { previewForTap } from "@/lib/whatsapp/preview-format";
import { PREVIEW_BUTTON_PREFIX, sendAllPreviews, sendPreview } from "@/lib/whatsapp/send-previews";
import { sendToTeamMember, type WhatsAppTeamMember } from "@/lib/whatsapp/team";

const PREVIEW_WORDS = new Set(["previews", "preview", "show messages", "show me the messages"]);

/**
 * A team member asking for the message previews ("previews"), or tapping a
 * button on one, gets them here instead of from the assistant. Returns false
 * for anything else.
 */
export async function answerPreviewRequest(
  member: Pick<WhatsAppTeamMember, "id" | "phone">,
  text: string | null,
  replyId: string | undefined,
): Promise<boolean> {
  if (replyId?.startsWith(PREVIEW_BUTTON_PREFIX)) {
    const choice = replyId.slice(PREVIEW_BUTTON_PREFIX.length);
    const next = previewForTap(choice, await loadPreviewSample());
    if (next) {
      await sendPreview(member.phone, member.id, next, `_The guest would get this next:_`);
    } else {
      await sendToTeamMember(member, "That's a preview button. A guest who taps it gets no separate reply.", { windowOpen: true });
    }
    return true;
  }

  if (!text || !PREVIEW_WORDS.has(text.trim().toLowerCase())) return false;
  const page = await loadMessagePreviews();
  await sendToTeamMember(
    member,
    `Here are all ${page.previews.length} messages the Lime Kraft Stays number sends, filled in for ${page.homeName ?? "a home"} and a sample guest. Tap any button to see what the guest gets next.`,
    { windowOpen: true },
  );
  const result = await sendAllPreviews(member.phone, member.id, page.previews);
  if (result.error) {
    await sendToTeamMember(member, `I sent ${result.sent} of ${result.total}, then WhatsApp refused one: ${result.error}`, { windowOpen: true });
  }
  return true;
}
