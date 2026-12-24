import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Thin client for Meta's WhatsApp Cloud API, used only for the Lime Kraft
 * team (alerts, the daily plan and the team assistant). Nothing here sends
 * to guests.
 *
 * With WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID unset, sends are
 * written to the server log and reported as LOGGED - the same behaviour as
 * the rest of the site's messaging before a provider is connected.
 */

export type WhatsAppConfig = {
  token: string;
  phoneNumberId: string;
  graphVersion: string;
};

export function getWhatsAppConfig(): WhatsAppConfig | null {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return null;
  return {
    token,
    phoneNumberId,
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v23.0",
  };
}

export const WHATSAPP_IS_LIVE = Boolean(
  process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID,
);

export type WhatsAppSendResult = {
  status: "SENT" | "FAILED" | "LOGGED";
  waMessageId?: string;
  error?: string;
};

/** WhatsApp's text limit is 4,096 characters; leave room for safety. */
export const MAX_TEXT_LENGTH = 4000;

/** Splits a long reply on line breaks so no single message passes the limit. */
export function splitForWhatsApp(text: string, max = MAX_TEXT_LENGTH): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= max) return [trimmed];
  const parts: string[] = [];
  let current = "";
  for (const line of trimmed.split("\n")) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= max) {
      current = candidate;
      continue;
    }
    if (current) parts.push(current);
    // A single line longer than the limit is cut hard.
    let rest = line;
    while (rest.length > max) {
      parts.push(rest.slice(0, max));
      rest = rest.slice(max);
    }
    current = rest;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Template variables may not contain line breaks or tabs, or more than four
 * spaces in a row - Meta rejects the send. Lines are joined with " · ".
 */
export function flattenTemplateParam(text: string, max = 900): string {
  const flat = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" · ")
    .replace(/\t/g, " ")
    .replace(/ {4,}/g, "   ");
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

async function post(body: Record<string, unknown>): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config) {
    console.info(`[whatsapp:not-configured] would have sent: ${JSON.stringify(body).slice(0, 500)}`);
    return { status: "LOGGED" };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = (await res.json().catch(() => null)) as
      | { messages?: { id: string }[]; error?: { message?: string; code?: number } }
      | null;
    if (!res.ok) {
      const reason = data?.error
        ? `${data.error.code ?? res.status}: ${data.error.message ?? "unknown error"}`
        : `HTTP ${res.status}`;
      return { status: "FAILED", error: reason };
    }
    return { status: "SENT", waMessageId: data?.messages?.[0]?.id };
  } catch (error) {
    return { status: "FAILED", error: error instanceof Error ? error.message : "WhatsApp request failed" };
  }
}

/**
 * Registers the bot's number for the Cloud API with the 6-digit PIN the
 * owner picks (it also becomes the number's two-step verification PIN).
 * Needed once, before the number can send. The PIN is never logged.
 */
export async function registerWhatsAppNumber(pin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const config = getWhatsAppConfig();
  if (!config) return { ok: false, error: "WhatsApp isn't set up on the site yet: the access key or phone number id is missing." };
  if (!/^\d{6}$/.test(pin)) return { ok: false, error: "The PIN must be exactly 6 digits." };
  try {
    const res = await fetch(`https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
      // Meta can take well over 15 seconds to register a number.
      signal: AbortSignal.timeout(45_000),
    });
    return await graphResult(res);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The request to Meta failed." };
  }
}

/**
 * Subscribes this app to the team's WhatsApp Business Account so Meta sends
 * the account's incoming messages to the site's webhook. Without it the
 * webhook only ever gets Meta's dashboard tests. Safe to run more than once.
 */
export async function subscribeAppToWhatsAppAccount(): Promise<{ ok: true } | { ok: false; error: string }> {
  const config = getWhatsAppConfig();
  if (!config) return { ok: false, error: "WhatsApp isn't set up on the site yet: the access key or phone number id is missing." };
  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  if (!accountId) return { ok: false, error: "WHATSAPP_BUSINESS_ACCOUNT_ID isn't set on the site." };
  try {
    const res = await fetch(`https://graph.facebook.com/${config.graphVersion}/${accountId}/subscribed_apps`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}` },
      signal: AbortSignal.timeout(20_000),
    });
    return await graphResult(res);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The request to Meta failed." };
  }
}

export type WhatsAppConnectionStatus = {
  number: {
    status?: string;
    verifiedName?: string;
    nameStatus?: string;
    qualityRating?: string;
    platformType?: string;
  } | null;
  numberError?: string;
  subscribedApps: { id?: string; name?: string }[] | null;
  subscribedAppsError?: string;
};

/**
 * Reads back how Meta sees the team number and which apps get the account's
 * webhooks. Read-only; nothing secret is returned.
 */
export async function getWhatsAppConnectionStatus(): Promise<WhatsAppConnectionStatus | { error: string }> {
  const config = getWhatsAppConfig();
  if (!config) return { error: "WhatsApp isn't set up on the site yet: the access key or phone number id is missing." };
  const base = `https://graph.facebook.com/${config.graphVersion}`;
  const headers = { Authorization: `Bearer ${config.token}` };
  const result: WhatsAppConnectionStatus = { number: null, subscribedApps: null };

  try {
    const res = await fetch(
      `${base}/${config.phoneNumberId}?fields=status,verified_name,name_status,quality_rating,platform_type`,
      { headers, signal: AbortSignal.timeout(15_000) },
    );
    const data = (await res.json().catch(() => null)) as Record<string, unknown> & {
      error?: { message?: string; code?: number };
    } | null;
    if (!res.ok || data?.error) {
      result.numberError = data?.error ? `${data.error.message ?? "Meta refused it"} (code ${data.error.code ?? res.status})` : `HTTP ${res.status}`;
    } else {
      result.number = {
        status: data?.status as string | undefined,
        verifiedName: data?.verified_name as string | undefined,
        nameStatus: data?.name_status as string | undefined,
        qualityRating: data?.quality_rating as string | undefined,
        platformType: data?.platform_type as string | undefined,
      };
    }
  } catch (error) {
    result.numberError = error instanceof Error ? error.message : "The request to Meta failed.";
  }

  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  if (!accountId) {
    result.subscribedAppsError = "WHATSAPP_BUSINESS_ACCOUNT_ID isn't set on the site.";
    return result;
  }
  try {
    const res = await fetch(`${base}/${accountId}/subscribed_apps`, { headers, signal: AbortSignal.timeout(15_000) });
    const data = (await res.json().catch(() => null)) as {
      data?: { whatsapp_business_api_data?: { id?: string; name?: string } }[];
      error?: { message?: string; code?: number };
    } | null;
    if (!res.ok || data?.error) {
      result.subscribedAppsError = data?.error ? `${data.error.message ?? "Meta refused it"} (code ${data.error.code ?? res.status})` : `HTTP ${res.status}`;
    } else {
      result.subscribedApps = (data?.data ?? []).map((row) => ({
        id: row.whatsapp_business_api_data?.id,
        name: row.whatsapp_business_api_data?.name,
      }));
    }
  } catch (error) {
    result.subscribedAppsError = error instanceof Error ? error.message : "The request to Meta failed.";
  }
  return result;
}

/** Summarises a webhook body for the server log: what it carried, never who or what was said. */
export function describeWhatsAppWebhook(payload: unknown): string {
  const body = payload as {
    object?: string;
    entry?: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; messages?: unknown[]; statuses?: unknown[] } }[] }[];
  } | null;
  const parts: string[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value ?? {};
      parts.push(
        `${change.field ?? "?"}: ${v.messages?.length ?? 0} message(s), ${v.statuses?.length ?? 0} status(es) for number id ${v.metadata?.phone_number_id ?? "?"}`,
      );
    }
  }
  return `${body?.object ?? "unknown object"}; ${parts.join("; ") || "no changes"}`;
}

async function graphResult(res: Response): Promise<{ ok: true } | { ok: false; error: string }> {
  const data = (await res.json().catch(() => null)) as
    | { success?: boolean; error?: { message?: string; code?: number; error_user_msg?: string } }
    | null;
  if (!res.ok || data?.success === false) {
    const e = data?.error;
    return { ok: false, error: e ? `${e.error_user_msg ?? e.message ?? "Meta refused it"} (code ${e.code ?? res.status})` : `HTTP ${res.status}` };
  }
  return { ok: true };
}

/** Free-form text. Only delivered inside the 24 hours after the person last wrote. */
export function sendWhatsAppText(to: string, body: string) {
  return post({ to, type: "text", text: { preview_url: false, body } });
}

/** An approved template; the only kind of message allowed outside the 24-hour window. */
/** Up to three reply buttons under a message, inside the person's open chat. */
export function sendWhatsAppButtons(to: string, body: string, buttons: { id: string; title: string }[]) {
  return post({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: {
        buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })),
      },
    },
  });
}

/** A tap-to-open list of up to ten choices, inside the person's open chat. */
export function sendWhatsAppList(to: string, body: string, button: string, rows: { id: string; title: string }[]) {
  return post({
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body },
      action: {
        button: button.slice(0, 20),
        sections: [{ title: "Options", rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: r.title.slice(0, 24) })) }],
      },
    },
  });
}

export function sendWhatsAppTemplate(to: string, name: string, language: string, params: string[]) {
  return post({
    to,
    type: "template",
    template: {
      name,
      language: { code: language },
      components: params.length
        ? [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }]
        : [],
    },
  });
}

/** Checks Meta's X-Hub-Signature-256 header (HMAC-SHA256 of the raw body with the app secret). */
export function verifyWhatsAppSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const provided = header.slice("sha256=".length);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type InboundWhatsAppMessage = {
  waMessageId: string;
  from: string;
  type: string;
  /** The words of a text message or the label of a tapped button; null for media. */
  text: string | null;
  timestamp: Date;
  /** The sender's WhatsApp profile name, when Meta includes it. */
  profileName?: string;
  /** The id of a tapped reply button or list row, when the bot sent it. */
  replyId?: string;
};

export type WhatsAppStatusUpdate = {
  waMessageId: string;
  status: string;
  error?: string;
};

type WebhookValue = {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: {
    id?: string;
    from?: string;
    type?: string;
    timestamp?: string;
    text?: { body?: string };
    button?: { text?: string; payload?: string };
    interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
  }[];
  statuses?: {
    id?: string;
    status?: string;
    errors?: { code?: number; title?: string; message?: string }[];
  }[];
};

/** Pulls messages and delivery updates out of a Cloud API webhook body. Unknown shapes are skipped. */
export function parseWhatsAppWebhook(payload: unknown): {
  messages: InboundWhatsAppMessage[];
  statuses: WhatsAppStatusUpdate[];
} {
  const messages: InboundWhatsAppMessage[] = [];
  const statuses: WhatsAppStatusUpdate[] = [];
  const entries = (payload as { entry?: { changes?: { field?: string; value?: WebhookValue }[] }[] } | null)?.entry;
  if (!Array.isArray(entries)) return { messages, statuses };

  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      if (change.field && change.field !== "messages") continue;
      const value = change.value ?? {};
      for (const m of value.messages ?? []) {
        if (!m.id || !m.from) continue;
        const text =
          m.text?.body ??
          m.button?.text ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title ??
          null;
        const replyId = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id ?? undefined;
        const seconds = Number(m.timestamp);
        const profileName = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name?.trim();
        messages.push({
          waMessageId: m.id,
          from: m.from,
          type: m.type ?? "unknown",
          text: text?.trim() ? text.trim() : null,
          timestamp: Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date(),
          ...(profileName ? { profileName } : {}),
          ...(replyId ? { replyId } : {}),
        });
      }
      for (const s of value.statuses ?? []) {
        if (!s.id || !s.status) continue;
        const err = s.errors?.[0];
        statuses.push({
          waMessageId: s.id,
          status: s.status,
          error: err ? `${err.code ?? ""} ${err.title ?? err.message ?? ""}`.trim() : undefined,
        });
      }
    }
  }
  return { messages, statuses };
}

let displayNumberCache: { digits: string; at: number } | null = null;

/**
 * The bot number's own digits as Meta shows them (for wa.me links), read
 * from Meta rather than kept in the code. Cached for a day.
 */
export async function getWhatsAppDisplayNumber(): Promise<string | null> {
  if (displayNumberCache && Date.now() - displayNumberCache.at < 24 * 60 * 60 * 1000) return displayNumberCache.digits;
  const config = getWhatsAppConfig();
  if (!config) return null;
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}?fields=display_phone_number`,
      { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(15_000) },
    );
    const data = (await res.json().catch(() => null)) as { display_phone_number?: string } | null;
    const digits = data?.display_phone_number?.replace(/\D/g, "") ?? "";
    if (!res.ok || !digits) return null;
    displayNumberCache = { digits, at: Date.now() };
    return digits;
  } catch {
    return null;
  }
}

let templateStatusCache: { at: number; approved: Set<string> } | null = null;

/** Names of the account's approved templates, read from Meta. Cached for 30 minutes. */
export async function getApprovedTemplateNames(): Promise<Set<string> | null> {
  if (templateStatusCache && Date.now() - templateStatusCache.at < 30 * 60 * 1000) return templateStatusCache.approved;
  const config = getWhatsAppConfig();
  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  if (!config || !accountId) return null;
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.graphVersion}/${accountId}/message_templates?fields=name,status&limit=200`,
      { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(15_000) },
    );
    const data = (await res.json().catch(() => null)) as { data?: { name?: string; status?: string }[] } | null;
    if (!res.ok || !data?.data) return null;
    const approved = new Set(data.data.filter((t) => t.status === "APPROVED" && t.name).map((t) => t.name as string));
    templateStatusCache = { at: Date.now(), approved };
    return approved;
  } catch {
    return null;
  }
}

export type WhatsAppTemplateComponent = {
  type: string;
  format?: string;
  text?: string;
  buttons?: { type?: string; text?: string }[];
};

export type WhatsAppTemplate = {
  name: string;
  status: string;
  language: string;
  category?: string;
  components: WhatsAppTemplateComponent[];
};

/** Every template on the account with its words and buttons, whatever its review status. Not cached. */
export async function getMessageTemplates(): Promise<WhatsAppTemplate[] | null> {
  const config = getWhatsAppConfig();
  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  if (!config || !accountId) return null;
  try {
    const res = await fetch(
      `https://graph.facebook.com/${config.graphVersion}/${accountId}/message_templates?fields=name,status,language,category,components&limit=200`,
      { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(15_000) },
    );
    const data = (await res.json().catch(() => null)) as { data?: Partial<WhatsAppTemplate>[] } | null;
    if (!res.ok || !data?.data) return null;
    return data.data
      .filter((t): t is WhatsAppTemplate => Boolean(t.name && t.status))
      .map((t) => ({ ...t, components: t.components ?? [], language: t.language ?? "en" }));
  } catch {
    return null;
  }
}
