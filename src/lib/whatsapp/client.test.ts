import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { flattenTemplateParam, parseWhatsAppWebhook, splitForWhatsApp, verifyWhatsAppSignature } from "./client";

describe("verifyWhatsAppSignature", () => {
  const body = JSON.stringify({ hello: "world" });
  const sig = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;

  it("accepts Meta's signature for the exact body", () => {
    expect(verifyWhatsAppSignature(body, sig, "s3cret")).toBe(true);
  });
  it("refuses a changed body, a wrong secret or a missing header", () => {
    expect(verifyWhatsAppSignature(`${body} `, sig, "s3cret")).toBe(false);
    expect(verifyWhatsAppSignature(body, sig, "other")).toBe(false);
    expect(verifyWhatsAppSignature(body, null, "s3cret")).toBe(false);
    expect(verifyWhatsAppSignature(body, "md5=abc", "s3cret")).toBe(false);
  });
});

describe("parseWhatsAppWebhook", () => {
  it("reads text messages, button taps and delivery updates", () => {
    const parsed = parseWhatsAppWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  { id: "wamid.1", from: "919876543210", type: "text", timestamp: "1797900000", text: { body: " today? " } },
                  { id: "wamid.2", from: "919876543210", type: "button", button: { text: "YES" } },
                  { id: "wamid.3", from: "919876543210", type: "image" },
                ],
                statuses: [{ id: "wamid.out", status: "failed", errors: [{ code: 131047, title: "Re-engagement message" }] }],
              },
            },
          ],
        },
      ],
    });
    expect(parsed.messages.map((m) => m.text)).toEqual(["today?", "YES", null]);
    expect(parsed.messages[0].timestamp.toISOString()).toBe(new Date(1797900000 * 1000).toISOString());
    expect(parsed.statuses).toEqual([{ waMessageId: "wamid.out", status: "failed", error: "131047 Re-engagement message" }]);
  });
  it("ignores bodies it doesn't recognise", () => {
    expect(parseWhatsAppWebhook(null)).toEqual({ messages: [], statuses: [] });
    expect(parseWhatsAppWebhook({ entry: [{ changes: [{ field: "account_update", value: {} }] }] })).toEqual({
      messages: [],
      statuses: [],
    });
  });
});

describe("flattenTemplateParam", () => {
  it("puts lines on one line, as Meta requires for template variables", () => {
    expect(flattenTemplateParam("*New booking*\nGather\n\n  Dates: 23 Dec\tok")).toBe("*New booking* · Gather · Dates: 23 Dec ok");
  });
  it("never sends more than four spaces in a row", () => {
    expect(flattenTemplateParam("a        b")).toBe("a   b");
  });
  it("cuts long text", () => {
    expect(flattenTemplateParam("x".repeat(2000), 100)).toHaveLength(100);
  });
});

describe("splitForWhatsApp", () => {
  it("keeps short text whole and splits long text on line breaks", () => {
    expect(splitForWhatsApp("hi")).toEqual(["hi"]);
    const parts = splitForWhatsApp(["a".repeat(6), "b".repeat(6), "c".repeat(6)].join("\n"), 13);
    expect(parts).toEqual(["aaaaaa\nbbbbbb", "cccccc"]);
    expect(splitForWhatsApp("z".repeat(25), 10)).toEqual(["z".repeat(10), "z".repeat(10), "z".repeat(5)]);
  });
});

describe("registerWhatsAppNumber", () => {
  it("refuses before WhatsApp is set up, without calling Meta", async () => {
    const { registerWhatsAppNumber } = await import("./client");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "");
    const result = await registerWhatsAppNumber("123456");
    expect(result.ok).toBe(false);
    vi.unstubAllEnvs();
  });

  it("refuses a PIN that isn't 6 digits", async () => {
    const { registerWhatsAppNumber } = await import("./client");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await registerWhatsAppNumber("12345")).toEqual({ ok: false, error: "The PIN must be exactly 6 digits." });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    vi.unstubAllEnvs();
  });
});

describe("subscribeAppToWhatsAppAccount", () => {
  it("refuses without the business account id, without calling Meta", async () => {
    const { subscribeAppToWhatsAppAccount } = await import("./client");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const result = await subscribeAppToWhatsAppAccount();
    expect(result.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  it("posts to the account's subscribed_apps and reports Meta's answer", async () => {
    const { subscribeAppToWhatsAppAccount } = await import("./client");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "999");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Bad token", code: 190 } }), { status: 400 }),
      );
    expect(await subscribeAppToWhatsAppAccount()).toEqual({ ok: true });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/999\/subscribed_apps$/);
    expect(init?.method).toBe("POST");
    expect(await subscribeAppToWhatsAppAccount()).toEqual({ ok: false, error: "Bad token (code 190)" });
    fetchSpy.mockRestore();
    vi.unstubAllEnvs();
  });
});

describe("describeWhatsAppWebhook", () => {
  it("counts what a webhook carried without its contents", async () => {
    const { describeWhatsAppWebhook } = await import("./client");
    const summary = describeWhatsAppWebhook({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "42" }, messages: [{ from: "919999999999", text: { body: "secret plan" } }] } }] }],
    });
    expect(summary).toBe("whatsapp_business_account; messages: 1 message(s), 0 status(es) for number id 42");
    expect(summary).not.toContain("secret");
    expect(summary).not.toContain("9199");
  });
});

describe("parseWhatsAppWebhook profile names", () => {
  it("picks up the sender's profile name", async () => {
    const { parseWhatsAppWebhook } = await import("./client");
    const { messages } = parseWhatsAppWebhook({
      entry: [{ changes: [{ field: "messages", value: {
        contacts: [{ wa_id: "919876543210", profile: { name: "Asha" } }],
        messages: [{ id: "wamid.1", from: "919876543210", type: "text", timestamp: "1798000000", text: { body: "Hi" } }],
      } }] }],
    });
    expect(messages[0].profileName).toBe("Asha");
  });
});
