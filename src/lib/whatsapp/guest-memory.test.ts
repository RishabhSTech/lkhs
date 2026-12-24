import { describe, expect, it } from "vitest";
import { holdingReplyDue, isNewGuestMessage } from "@/lib/whatsapp/guest-memory";

describe("guest memory without Redis", () => {
  it("never leaves a guest unanswered", async () => {
    const saved = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    expect(await isNewGuestMessage("wamid.1")).toBe(true);
    expect(await holdingReplyDue("919876543210")).toBe(true);
    if (saved) process.env.REDIS_URL = saved;
  });
});
