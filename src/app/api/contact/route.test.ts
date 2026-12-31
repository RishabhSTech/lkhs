import { beforeEach, describe, expect, it, vi } from "vitest";

const alertTeam = vi.fn();
const create = vi.fn();

vi.mock("@/lib/db", () => ({ db: { message: { create } } }));
vi.mock("@/lib/guests/match", () => ({ findGuest: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/notifications/alert", () => ({ alertTeam }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn().mockResolvedValue(null) }));

const { POST } = await import("./route");

const send = (body: unknown) =>
  POST(new Request("http://localhost/api/contact", { method: "POST", body: JSON.stringify(body) }));

describe("contact form", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends the team the whole message and where to reply", async () => {
    const message = `Hi,\n\n${"A long question about the villa. ".repeat(10)}The end.`;

    const res = await send({ name: "Asha Rao", email: "asha@example.com", message });

    expect(res.status).toBe(200);
    const { details } = alertTeam.mock.calls[0][0];
    expect(details).toContain(message);
    expect(details).toContain("Email: asha@example.com");
    expect(details).toContain("Phone: -");
  });
});
