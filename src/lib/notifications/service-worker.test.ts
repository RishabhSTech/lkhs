import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

type Shown = { title: string; options: { tag?: string; icon?: string; body?: string } };

/** Loads public/sw.js in a sandbox and returns a function that fires a push. */
function loadServiceWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const shown: Shown[] = [];
  const self = {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    registration: {
      showNotification: async (title: string, options: Shown["options"]) => {
        shown.push({ title, options });
      },
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const source = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
  runInNewContext(source, { self, Date, JSON });

  async function push(payload: object) {
    let pending: Promise<unknown> = Promise.resolve();
    listeners.push({
      data: { json: () => payload },
      waitUntil: (p: Promise<unknown>) => {
        pending = p;
      },
    });
    await pending;
  }
  return { push, shown };
}

describe("admin push service worker", () => {
  it("gives every alert its own tag so a new one never replaces an earlier one", async () => {
    const sw = loadServiceWorker();
    await sw.push({ title: "New Airbnb booking", body: "a", tag: "ntf_1" });
    await sw.push({ title: "New Booking.com message", body: "b", tag: "ntf_2" });

    expect(sw.shown.map((n) => n.options.tag)).toEqual(["ntf_1", "ntf_2"]);
  });

  it("still keeps alerts apart when an older server sends no tag", async () => {
    const sw = loadServiceWorker();
    await sw.push({ title: "One", body: "a" });
    await new Promise((resolve) => setTimeout(resolve, 2));
    await sw.push({ title: "Two", body: "b" });

    const [first, second] = sw.shown.map((n) => n.options.tag);
    expect(first).toBeTruthy();
    expect(first).not.toEqual(second);
  });

  it("uses an icon file that exists in /public", async () => {
    const sw = loadServiceWorker();
    await sw.push({ title: "x", body: "y", tag: "t" });
    const icon = sw.shown[0].options.icon!;
    expect(() => readFileSync(new URL(`../../../public${icon}`, import.meta.url))).not.toThrow();
  });
});
