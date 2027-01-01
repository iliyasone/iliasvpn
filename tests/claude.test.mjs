import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeEnvironment, setupCommand, settingsSnippet } from "../lib/hub-setup.ts";

test("T3, manual JSON and the installer agree and keep unrelated settings", t => {
  const home = mkdtempSync(join(tmpdir(), "hub-setup-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = join(home, ".claude", "settings.json");
  mkdirSync(join(home, ".claude"));
  writeFileSync(file, JSON.stringify({ model: "sonnet", env: { EXAMPLE: "keep", DISABLE_TELEMETRY: "0" } }));
  const hub = "https://example.org", token = "test-key=1";
  const env = { ANTHROPIC_BASE_URL: hub, ANTHROPIC_AUTH_TOKEN: token, DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" };
  assert.deepEqual(claudeEnvironment(hub, token), env);
  assert.deepEqual(JSON.parse(settingsSnippet(hub, token)), { env });
  for (let i=0; i<2; i++) {
    execFileSync("sh", ["-c", setupCommand(hub, token)], {env:{HOME:home,PATH:process.env.PATH}, timeout:5000});
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {model:"sonnet",env:{EXAMPLE:"keep",...env}});
  }
});
