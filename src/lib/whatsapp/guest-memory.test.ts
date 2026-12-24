import { describe, expect, it } from "vitest";
import { CODE_TRIES_PER_DAY, codeTryAllowed } from "@/lib/whatsapp/guest-memory";

describe("codeTryAllowed", () => {
  it("allows a few codes a day", () => {
    expect(CODE_TRIES_PER_DAY).toBe(3);
  });
  it("never blocks a guest when Redis isn't there", async () => {
    const saved = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    expect(await codeTryAllowed("919876543210")).toBe(true);
    if (saved) process.env.REDIS_URL = saved;
  });
});
