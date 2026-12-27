import { describe, expect, it } from "vitest";
import { canDeliverCodeTo, mayRevealCode } from "./otp-policy";

describe("canDeliverCodeTo", () => {
  it("delivers to email addresses only while email is live", () => {
    expect(canDeliverCodeTo("guest@example.com", { emailLive: true })).toBe(true);
    expect(canDeliverCodeTo("guest@example.com", { emailLive: false })).toBe(false);
  });

  it("never delivers to phone numbers while SMS has no provider", () => {
    expect(canDeliverCodeTo("+919876543210", { emailLive: true })).toBe(false);
    expect(canDeliverCodeTo("+919876543210", { emailLive: true, smsLive: true })).toBe(true);
  });
});

describe("mayRevealCode", () => {
  it("never shows a code on screen in production, delivered or not", () => {
    expect(mayRevealCode({ delivered: false, nodeEnv: "production" })).toBe(false);
    expect(mayRevealCode({ delivered: true, nodeEnv: "production" })).toBe(false);
  });

  it("shows an undelivered code only outside production", () => {
    expect(mayRevealCode({ delivered: false, nodeEnv: "development" })).toBe(true);
    expect(mayRevealCode({ delivered: false, nodeEnv: undefined })).toBe(true);
    expect(mayRevealCode({ delivered: true, nodeEnv: "development" })).toBe(false);
  });
});
