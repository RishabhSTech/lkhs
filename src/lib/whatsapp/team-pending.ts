// No "server-only" marker: the background worker (plain Node) sends team messages too.
import { createHmac } from "node:crypto";
import { db } from "@/lib/db";
import { getConnection } from "@/lib/queue";

/**
 * Outside a team member's 24-hour WhatsApp window, Meta only allows an
 * approved template, which can't carry line breaks, so a long message would
 * arrive squashed into one line. Instead the bot sends a short notice with a
 * "Show update" button and keeps the full message until it's tapped.
 *
 * The worker sends most team messages and the website's webhook answers the
 * tap, so team text waits in the database both of them share. A forwarded
 * guest message (keepText false) is never written to the database: it waits
 * in Redis under a keyed hash for three days at most, and those come from the
 * webhook itself. Everything is deleted as soon as it's shown.
 */
const KEEP_SECONDS = 3 * 24 * 60 * 60;
const TIMEOUT_MS = 1_500;

export type PendingTeamMessage = { text: string; keepText: boolean };
type Stored = PendingTeamMessage & { at: number };

function redisKey(phone: string): string {
  const secret = process.env.WHATSAPP_APP_SECRET || process.env.ENCRYPTION_KEY || "lks-whatsapp";
  return `wa:pending:${createHmac("sha256", secret).update(phone).digest("hex").slice(0, 32)}`;
}

function withTimeout<T>(work: Promise<T>): Promise<T | "timeout"> {
  return Promise.race([work, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS))]);
}

/** Keeps a message to show later. False when it can't be kept, so the caller sends it another way. */
export async function keepPendingTeamMessage(phone: string, message: PendingTeamMessage, now = new Date()): Promise<boolean> {
  if (message.keepText) {
    try {
      await db.whatsAppTeamPending.create({
        data: { phone, text: message.text, expiresAt: new Date(now.getTime() + KEEP_SECONDS * 1000) },
      });
      return true;
    } catch {
      return false;
    }
  }
  const conn = getConnection();
  if (!conn) return false;
  try {
    const item: Stored = { ...message, at: now.getTime() };
    const result = await withTimeout(
      conn.multi().rpush(redisKey(phone), JSON.stringify(item)).expire(redisKey(phone), KEEP_SECONDS).exec(),
    );
    return result !== "timeout" && result !== null;
  } catch {
    return false;
  }
}

async function takeFromRedis(phone: string): Promise<Stored[]> {
  const conn = getConnection();
  if (!conn) return [];
  try {
    const result = await withTimeout(conn.multi().lrange(redisKey(phone), 0, -1).del(redisKey(phone)).exec());
    if (result === "timeout" || !result) return [];
    const raw = (result[0]?.[1] as string[] | undefined) ?? [];
    return raw.flatMap((item) => {
      try {
        const parsed = JSON.parse(item) as Partial<Stored>;
        return typeof parsed.text === "string"
          ? [{ text: parsed.text, keepText: parsed.keepText !== false, at: Number(parsed.at) || 0 }]
          : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

async function takeFromDb(phone: string, now: Date): Promise<Stored[]> {
  try {
    await db.whatsAppTeamPending.deleteMany({ where: { expiresAt: { lt: now } } });
    const rows = await db.whatsAppTeamPending.findMany({ where: { phone }, orderBy: { createdAt: "asc" } });
    if (rows.length) await db.whatsAppTeamPending.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    return rows.map((r) => ({ text: r.text, keepText: true, at: r.createdAt.getTime() }));
  } catch {
    return [];
  }
}

/** Takes every message waiting for this number, oldest first, and forgets them. */
export async function takePendingTeamMessages(phone: string, now = new Date()): Promise<PendingTeamMessage[]> {
  const [fromDb, fromRedis] = await Promise.all([takeFromDb(phone, now), takeFromRedis(phone)]);
  return [...fromDb, ...fromRedis].sort((a, b) => a.at - b.at).map(({ text, keepText }) => ({ text, keepText }));
}

/** The short title the notice carries: the message's first line without its formatting marks. */
export function noticeHeadline(text: string): string {
  const first = text.split("\n").find((line) => line.trim()) ?? "";
  const plain = first.replace(/[*_~]/g, "").replace(/\s+/g, " ").trim();
  return (plain || "New update").slice(0, 60);
}
