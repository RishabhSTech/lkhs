import { describe, expect, it } from "vitest";
import { GUEST_COPY, TEMPLATE_DRAFTS, readGuestChoice } from "@/lib/whatsapp/guest-copy";

describe("readGuestChoice", () => {
  it("reads template buttons by their words", () => {
    expect(readGuestChoice(undefined, "Request cleaning")).toBe("menu_cleaning");
    expect(readGuestChoice(undefined, "I need more time")).toBe("menu_more_time");
    expect(readGuestChoice(undefined, "I'll be out on time")).toBe("menu_on_time");
  });
  it("reads list and button replies by id", () => {
    expect(readGuestChoice("help_wifi", "Wi-Fi")).toBe("help_wifi");
    expect(readGuestChoice("clean_morning", null)).toBe("clean_morning");
  });
  it("leaves ordinary messages alone", () => {
    expect(readGuestChoice(undefined, "Is breakfast included?")).toBeNull();
    expect(readGuestChoice("something_unknown", "hello")).toBeNull();
  });
});

describe("GUEST_COPY", () => {
  it("adds the host's number to help replies only when saved", () => {
    expect(GUEST_COPY.helpDone("Wi-Fi", null)).not.toContain("call them");
    expect(GUEST_COPY.helpDone("Wi-Fi", "Priya, +91 90000 00000")).toContain("call them directly: Priya");
  });
});

describe("TEMPLATE_DRAFTS", () => {
  it("meet Meta's rules for templates", () => {
    for (const draft of Object.values(TEMPLATE_DRAFTS)) {
      const blanks = [...draft.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
      expect(blanks).toEqual(blanks.map((_, i) => i + 1));
      expect(draft.body.trim().startsWith("{{")).toBe(false);
      expect(draft.body.trim().endsWith("}}")).toBe(false);
      expect(draft.body.length).toBeLessThanOrEqual(1024);
      expect((draft.footer ?? "").length).toBeLessThanOrEqual(60);
      for (const b of draft.buttons ?? []) expect(b.length).toBeLessThanOrEqual(25);
    }
  });
});
