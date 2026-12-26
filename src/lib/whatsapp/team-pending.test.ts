import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; phone: string; text: string; expiresAt: Date; createdAt: Date };
const rows: Row[] = [];

vi.mock("@/lib/db", () => ({
  db: {
    whatsAppTeamPending: {
      create: async ({ data }: { data: Omit<Row, "id" | "createdAt"> }) => {
        const row = { ...data, id: String(rows.length + 1), createdAt: new Date(Date.now() + rows.length) };
        rows.push(row);
        return row;
      },
      findMany: async ({ where }: { where: { phone: string } }) => rows.filter((r) => r.phone === where.phone),
      deleteMany: async ({ where }: { where: { id?: { in: string[] }; expiresAt?: { lt: Date } } }) => {
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i]!;
          if ((where.id && where.id.in.includes(r.id)) || (where.expiresAt && r.expiresAt < where.expiresAt.lt)) rows.splice(i, 1);
        }
        return { count: 0 };
      },
    },
  },
}));
vi.mock("@/lib/queue", () => ({ getConnection: () => null }));

const { keepPendingTeamMessage, noticeHeadline, takePendingTeamMessages } = await import("@/lib/whatsapp/team-pending");

describe("noticeHeadline", () => {
  it("takes the first line without formatting marks", () => {
    expect(noticeHeadline("🌙 *Tomorrow's plan · Fri 26 Dec*\n\nmore")).toBe("🌙 Tomorrow's plan · Fri 26 Dec");
    expect(noticeHeadline("\n\n_hello_")).toBe("hello");
    expect(noticeHeadline("")).toBe("New update");
  });
});

describe("pending team messages", () => {
  beforeEach(() => rows.splice(0, rows.length));

  it("keeps team text in the shared database and hands it back once, oldest first", async () => {
    expect(await keepPendingTeamMessage("919876543210", { text: "first", keepText: true })).toBe(true);
    expect(await keepPendingTeamMessage("919876543210", { text: "second", keepText: true })).toBe(true);
    expect(await keepPendingTeamMessage("919000000000", { text: "someone else's", keepText: true })).toBe(true);
    expect((await takePendingTeamMessages("919876543210")).map((m) => m.text)).toEqual(["first", "second"]);
    expect(await takePendingTeamMessages("919876543210")).toEqual([]);
    expect((await takePendingTeamMessages("919000000000")).map((m) => m.text)).toEqual(["someone else's"]);
  });

  it("never writes a forwarded guest message to the database", async () => {
    expect(await keepPendingTeamMessage("919876543210", { text: "guest words", keepText: false })).toBe(false);
    expect(rows).toHaveLength(0);
  });

  it("drops messages older than three days", async () => {
    const then = new Date("2026-12-20T00:00:00Z");
    await keepPendingTeamMessage("919876543210", { text: "old", keepText: true }, then);
    expect(await takePendingTeamMessages("919876543210", new Date("2026-12-26T00:00:00Z"))).toEqual([]);
  });
});
