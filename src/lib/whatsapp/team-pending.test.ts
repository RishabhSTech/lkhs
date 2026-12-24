import { describe, expect, it } from "vitest";
import { keepPendingTeamMessage, noticeHeadline, takePendingTeamMessages } from "@/lib/whatsapp/team-pending";

describe("noticeHeadline", () => {
  it("takes the first line without formatting marks", () => {
    expect(noticeHeadline("🌙 *Tomorrow's plan · Fri 26 Dec*\n\nmore")).toBe("🌙 Tomorrow's plan · Fri 26 Dec");
    expect(noticeHeadline("\n\n_hello_")).toBe("hello");
    expect(noticeHeadline("")).toBe("New update");
  });
});

describe("without Redis", () => {
  it("keeps nothing, so the caller falls back", async () => {
    const saved = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    expect(await keepPendingTeamMessage("919876543210", { text: "x", keepText: true })).toBe(false);
    expect(await takePendingTeamMessages("919876543210")).toEqual([]);
    if (saved) process.env.REDIS_URL = saved;
  });
});
