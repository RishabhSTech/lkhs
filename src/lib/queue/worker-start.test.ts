import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");

/**
 * The worker runs outside Next.js, where a plain `import "server-only"`
 * throws on load. This loads every job the worker runs with the exact
 * flags of `npm run worker`, so a server-only import can't crash it again.
 */
describe("background worker start-up", () => {
  it("loads every job processor with the flags `npm run worker` uses", () => {
    const script: string = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts.worker;
    const flags = script.split(/\s+/).filter((part) => part.startsWith("--"));

    const dir = mkdtempSync(path.join(tmpdir(), "worker-start-"));
    const entry = path.join(dir, "load.mts");
    const processors = ["channel-sync", "reservation-expiry", "recurring-expenses", "mailbox-poll"].map((name) =>
      path.join(root, "src/lib/queue/processors", `${name}.ts`),
    );
    writeFileSync(entry, processors.map((p) => `await import(${JSON.stringify(p)});`).join("\n") + '\nconsole.log("loaded");\n');

    const output = execFileSync(path.join(root, "node_modules/.bin/tsx"), [...flags, "--tsconfig", path.join(root, "tsconfig.json"), entry], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://user:pass@127.0.0.1:1/none" },
      encoding: "utf8",
    });
    expect(output).toContain("loaded");
  }, 120_000);
});
