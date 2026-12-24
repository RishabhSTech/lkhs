import { describe, expect, it } from "vitest";
import { displayPhone, formatGuestForward } from "./guest-format";

describe("displayPhone", () => {
  it("spaces Indian numbers and prefixes others with +", () => {
    expect(displayPhone("919876543210")).toBe("+91 98765 43210");
    expect(displayPhone("447700900123")).toBe("+447700900123");
  });
});

describe("formatGuestForward", () => {
  it("names the guest, quotes the text and says what to do", () => {
    const text = formatGuestForward({ phone: "919876543210", name: "Asha", text: "Is the villa free on 31 Dec?", type: "text" });
    expect(text).toContain("From: Asha, +91 98765 43210");
    expect(text).toContain('"Is the villa free on 31 Dec?"');
    expect(text).toContain("from your own phone");
  });
  it("says when the bot couldn't read the message", () => {
    const text = formatGuestForward({ phone: "919876543210", text: null, type: "unsupported" });
    expect(text).toContain("From: +91 98765 43210");
    expect(text).toContain("message the bot can't read");
  });
});
