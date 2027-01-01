import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeEnv, settingsSnippet, setupCommand } from "../lib/hub-setup.ts";

const hub = "https://hub.example";
const key = "sk-hub-" + "ab".repeat(24);
const env = { ANTHROPIC_BASE_URL: hub, ANTHROPIC_AUTH_TOKEN: key, DISABLE_TELEMETRY: "1" };

test("Claude setup disables telemetry in T3 and manual settings", () => {
  assert.deepEqual(claudeEnv(hub, key), env);
  assert.deepEqual(JSON.parse(settingsSnippet(hub, key)), { env });
});

test("Claude terminal setup works on first install and preserves unrelated settings on rerun", {
  skip: process.platform === "win32",
}, t => {
  const home = mkdtempSync(join(tmpdir(), "claude setup "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const path = join(home, ".claude", "settings.json");
  function install() {
    const output = execFileSync("sh", [], {
      input: setupCommand(hub, key) + "\n", env: { ...process.env, HOME: home }, timeout: 10000,
    });
    assert.ok(!output.includes(key));
    return JSON.parse(readFileSync(path, "utf8"));
  }
  assert.deepEqual(install(), { env });
  const existing = { model: "sonnet", env: { OTHER: "keep", DISABLE_TELEMETRY: "0" } };
  writeFileSync(path, JSON.stringify(existing));
  assert.deepEqual(install(), { ...existing, env: { ...existing.env, ...env } });
});
