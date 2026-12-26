import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { getAnthropicClient } from "@/lib/ai/anthropic";
import type { IdPhotoContentType } from "./storage-keys";
import { ID_READING_PROMPT, ID_READING_SCHEMA, idReaderModel, parseIdReading, type IdReading } from "./read-id";

/** Claude's image input tops out around 5 MB; the form shrinks photos well
 * below that, so a bigger one is skipped and the guest types instead. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Sends one ID photo to Claude and returns what it read, or null when it
 * couldn't (no API key, unreadable photo, refusal, error). Null is never an
 * error for the guest: the form just leaves the fields for them to type.
 */
export async function readIdDocument(bytes: Uint8Array, mediaType: IdPhotoContentType): Promise<IdReading | null> {
  if (mediaType !== "application/pdf" && bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const client = await getAnthropicClient();
  if (!client) return null;

  const data = Buffer.from(bytes).toString("base64");
  const fileBlock =
    mediaType === "application/pdf"
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data } }
      : { type: "image" as const, source: { type: "base64" as const, media_type: mediaType, data } };

  try {
    const response = await client.beta.messages.create({
      model: idReaderModel(),
      max_tokens: 2000,
      messages: [
        {
          role: "user",
          content: [fileBlock, { type: "text", text: ID_READING_PROMPT }],
        } as Anthropic.Beta.BetaMessageParam,
      ],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: ID_READING_SCHEMA as unknown as Record<string, unknown> },
      },
      // A refusal on another model's terms shouldn't leave the guest stuck.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });

    if (response.stop_reason !== "end_turn") return null;
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return parseIdReading(JSON.parse(text));
  } catch (error) {
    console.error("[checkin] reading ID photo failed", error instanceof Error ? error.message : error);
    return null;
  }
}
