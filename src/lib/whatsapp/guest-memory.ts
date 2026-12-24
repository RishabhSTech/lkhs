// No "server-only" marker: the background worker (plain Node) may import this.
import { createHmac } from "node:crypto";
import { getConnection } from "@/lib/queue";

/**
 * Guests' WhatsApp messages are never stored. The bot still needs two short
 * memories: which incoming message ids it has already handled (Meta re-sends
 * a webhook it thinks we missed) and whether a guest got the holding reply
 * today. Both are kept in Redis as keyed hashes (not the number or the id
 * itself) that expire after a day, and hold no message text.
 */
const DAY_SECONDS = 24 * 60 * 60;
const TIMEOUT_MS = 1_500;

function hashed(kind: string, value: string): string {
  const secret = process.env.WHATSAPP_APP_SECRET || process.env.ENCRYPTION_KEY || "lks-whatsapp";
  return `wa:${kind}:${createHmac("sha256", secret).update(value).digest("hex").slice(0, 32)}`;
}

/** True the first time a key is set within a day; true as well when Redis can't answer, so a guest is never left unanswered. */
async function firstInDay(key: string): Promise<boolean> {
  const conn = getConnection();
  if (!conn) return true;
  try {
    const result = await Promise.race([
      conn.set(key, "1", "EX", DAY_SECONDS, "NX"),
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS)),
    ]);
    return result !== null;
  } catch {
    return true;
  }
}

/** Whether this incoming guest message is new, so a webhook Meta re-sends is answered once. */
export function isNewGuestMessage(waMessageId: string): Promise<boolean> {
  return firstInDay(hashed("seen", waMessageId));
}

/** Whether this guest should get the holding reply now (once a day per number). */
export function holdingReplyDue(phone: string): Promise<boolean> {
  return firstInDay(hashed("hold", phone));
}
