import { beforeEach, describe, expect, it, vi } from "vitest";

const sendNotification = vi.fn();
const findMany = vi.fn();
const deleteMany = vi.fn();

vi.mock("web-push", () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...args: unknown[]) => sendNotification(...args) },
}));
vi.mock("@/lib/db", () => ({
  db: { pushSubscription: { findMany: () => findMany(), deleteMany: (a: unknown) => deleteMany(a) } },
}));

async function loadPush() {
  vi.resetModules();
  vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
  vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
  vi.stubEnv("VAPID_SUBJECT", "mailto:team@example.com");
  return import("./push");
}

describe("sendPushToTeam", () => {
  beforeEach(() => {
    sendNotification.mockReset().mockResolvedValue({});
    findMany.mockReset().mockResolvedValue([
      { id: "s1", endpoint: "https://web.push.apple.com/a", p256dh: "k", auth: "a" },
      { id: "s2", endpoint: "https://fcm.googleapis.com/b", p256dh: "k", auth: "a" },
    ]);
    deleteMany.mockReset().mockResolvedValue({});
  });

  it("sends the alert's own tag to every device, at high urgency", async () => {
    const { sendPushToTeam } = await loadPush();
    await sendPushToTeam({ title: "New Airbnb booking", body: "Milano, 24-27 Dec", link: "/admin/reservations", tag: "ntf_9" });

    expect(sendNotification).toHaveBeenCalledTimes(2);
    for (const [, body, options] of sendNotification.mock.calls) {
      expect(JSON.parse(body as string)).toMatchObject({ title: "New Airbnb booking", tag: "ntf_9" });
      expect(options).toMatchObject({ urgency: "high", TTL: 86400 });
    }
  });

  it("drops a device the push service says is gone and keeps the rest", async () => {
    sendNotification.mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.includes("apple")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      return {};
    });
    const { sendPushToTeam } = await loadPush();
    await sendPushToTeam({ title: "t", body: "b", tag: "x" });

    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["s1"] } } });
  });
});
