// No "server-only" marker: the background worker (plain Node) sends team messages too.
import { createHmac } from "node:crypto";
import { getConnection } from "@/lib/queue";

/**
 * Outside a team member's 24-hour WhatsApp window, Meta only allows an
 * approved template, which can't carry line breaks, so a long message would
 * arrive squashed into one line. Instead the bot sends a short notice with a
 * "Show update" button and keeps the full message here until it's tapped.
 * Kept in Redis for three days, under a keyed hash of the number, and
 * deleted as soon as it's shown.
 */
const KEEP_SECONDS = 3 * 24 * 60 * 60;
const TIMEOUT_MS = 1_500;

export type PendingTeamMessage = { text: string; keepText: boolean };

function key(phone: string): string {
  const secret = process.env.WHATSAPP_APP_SECRET || process.env.ENCRYPTION_KEY || "lks-whatsapp";
  return `wa:pending:${createHmac("sha256", secret).update(phone).digest("hex").slice(0, 32)}`;
}

function withTimeout<T>(work: Promise<T>): Promise<T | "timeout"> {
  return Promise.race([work, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS))]);
}

/** Keeps a message to show later. False when Redis isn't there, so the caller sends it another way. */
export async function keepPendingTeamMessage(phone: string, message: PendingTeamMessage): Promise<boolean> {
  const conn = getConnection();
  if (!conn) return false;
  try {
    const result = await withTimeout(
      conn.multi().rpush(key(phone), JSON.stringify(message)).expire(key(phone), KEEP_SECONDS).exec(),
    );
    return result !== "timeout" && result !== null;
  } catch {
    return false;
  }
}

/** Takes every message waiting for this number, oldest first, and forgets them. */
export async function takePendingTeamMessages(phone: string): Promise<PendingTeamMessage[]> {
  const conn = getConnection();
  if (!conn) return [];
  try {
    const result = await withTimeout(conn.multi().lrange(key(phone), 0, -1).del(key(phone)).exec());
    if (result === "timeout" || !result) return [];
    const raw = (result[0]?.[1] as string[] | undefined) ?? [];
    return raw.flatMap((item) => {
      try {
        const parsed = JSON.parse(item) as PendingTeamMessage;
        return typeof parsed.text === "string" ? [parsed] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

/** The short title the notice carries: the message's first line without its formatting marks. */
export function noticeHeadline(text: string): string {
  const first = text.split("\n").find((line) => line.trim()) ?? "";
  const plain = first.replace(/[*_~]/g, "").replace(/\s+/g, " ").trim();
  return (plain || "New update").slice(0, 60);
}
