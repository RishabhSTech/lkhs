import { describe, expect, it } from "vitest";
import { formatFromAddress } from "./provider";
import { renderEmailShell } from "./email-layout";

describe("formatFromAddress", () => {
  it("adds the brand display name to a bare address", () => {
    expect(formatFromAddress("no-reply@limekraftstays.com")).toBe('"Lime Kraft Stays" <no-reply@limekraftstays.com>');
  });
  it("keeps an address that already has a name", () => {
    expect(formatFromAddress("Team <hello@limekraftstays.com>")).toBe("Team <hello@limekraftstays.com>");
  });
  it("returns undefined for empty input", () => {
    expect(formatFromAddress("  ")).toBeUndefined();
    expect(formatFromAddress(undefined)).toBeUndefined();
  });
});

describe("email shell", () => {
  it("uses the PNG logo that exists in /public (email clients don't render SVG)", () => {
    const html = renderEmailShell({ badgeIcon: "!", headline: "Hi", bodyHtml: "" });
    expect(html).toContain("/lkhs-dark.png");
    expect(html).not.toContain(".svg");
  });

  it("never points the logo at localhost, which no inbox can load", () => {
    const html = renderEmailShell({ badgeIcon: "!", headline: "Hi", bodyHtml: "" });
    expect(html).not.toMatch(/src="https?:\/\/(localhost|127\.0\.0\.1)/);
  });
});
