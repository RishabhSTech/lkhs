import { describe, expect, it } from "vitest";
import { maskPhone, normalizeWhatsAppPhone } from "./phone";

describe("normalizeWhatsAppPhone", () => {
  it("adds India's code to a bare 10-digit number", () => {
    expect(normalizeWhatsAppPhone("98765 43210")).toBe("919876543210");
  });
  it("keeps a number that already has a country code", () => {
    expect(normalizeWhatsAppPhone("+91 98765-43210")).toBe("919876543210");
    expect(normalizeWhatsAppPhone("+44 7700 900123")).toBe("447700900123");
  });
  it("drops a trunk 0 and a 00 prefix", () => {
    expect(normalizeWhatsAppPhone("09876543210")).toBe("919876543210");
    expect(normalizeWhatsAppPhone("0091 9876543210")).toBe("919876543210");
  });
  it("rejects empty and too-short values", () => {
    expect(normalizeWhatsAppPhone("")).toBeNull();
    expect(normalizeWhatsAppPhone(null)).toBeNull();
    expect(normalizeWhatsAppPhone("12345")).toBeNull();
  });
  it("masks all but the last four digits", () => {
    expect(maskPhone("919876543210")).toBe("…3210");
  });
});
