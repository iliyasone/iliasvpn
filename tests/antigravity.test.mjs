import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import {
  antigravityEnvSnippet, antigravityInstaller, antigravityPlatform, antigravitySetupCommand, usageCommand,
} from "../lib/hub-setup.ts";

const hub = "https://hub.example";
const key = "sk-hub-" + "ab".repeat(24);

test("Antigravity defaults to the current desktop and allows configuring a different machine", () => {
  assert.equal(antigravityPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(antigravityPlatform("Mozilla/5.0 (X11; Linux x86_64)"), "unix");
  assert.equal(antigravityPlatform("Macintosh; Intel Mac OS X"), "unix");
  assert.equal(antigravityPlatform("Windows", "unix"), "unix");
  assert.equal(antigravityPlatform("Linux", "windows"), "windows");
});

test("Windows gets one cmd/PowerShell line and keeps the key out of the download URL", () => {
  const cmd = antigravitySetupCommand(hub + "/", key, "windows");
  assert.match(cmd, /^powershell\.exe -NoProfile -Command /);
  assert.doesNotMatch(cmd, /[\r\n]|python|<<|\/bin\/sh/i);
  assert.ok(cmd.includes(`DownloadString('${antigravityInstaller}')`));
  assert.ok(cmd.endsWith(`'${hub}' '${key}'"`));
  assert.equal(antigravitySetupCommand(hub, key, "windows-update"), cmd.slice(0, -1) + ' -Update"');
  assert.match(usageCommand(hub, key, true), /^curl\.exe /);
});

test("the native installer merges T3 settings, supports renewal and uses a recognized launcher", t => {
  const windows = process.platform === "win32";
  const home = mkdtempSync(join(tmpdir(), "agy тест "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, ".t3");
  const data = join(root, "userdata");
  const settings = join(data, "settings.json");
  const other = { driver: "codex", enabled: false };
  const proxy = { name: "HTTPS_PROXY", value: "", sensitive: true, valueRedacted: true };
  const ag = { displayName: "Пример", environment: [proxy, { name: "CLOUD_CODE_URL", value: "old" }] };
  mkdirSync(data, { recursive: true });
  writeFileSync(settings, JSON.stringify({ providerInstances: { codex: other, antigravity: ag } }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, T3CODE_HOME: root, LOCALAPPDATA: home };
  if (windows) {
    mkdirSync(join(home, "agy", "bin"), { recursive: true });
    copyFileSync(process.execPath, join(home, "agy", "bin", "agy.exe"));
    writeFileSync(join(home, "update"), 'require("node:fs").writeFileSync("version", "current")');
    writeFileSync(join(home, "version"), "outdated");
  }
  function install(token, target) {
    const cmd = antigravitySetupCommand(hub, token, target);
    const local = new URL("../public/antigravity.ps1", import.meta.url).href;
    execFileSync(windows ? "cmd.exe" : "sh", windows ? ["/d", "/q"] : [], {
      env, cwd: home, input: cmd.replace(antigravityInstaller, local) + (windows ? "\r\nexit %errorlevel%\r\n" : "\n"),
      timeout: 30000,
    });
  }
  const platform = windows ? "windows" : "unix";
  install("sk-hub-" + "1".repeat(48), platform);
  install(key, platform);
  if (windows) {
    assert.equal(readFileSync(join(home, "version"), "utf8"), "outdated");
    install(key, "windows-update");
    assert.equal(readFileSync(join(home, "version"), "utf8"), "current");
  }
  const raw = readFileSync(settings, "utf8");
  assert.ok(!raw.includes(key));
  const providers = JSON.parse(raw).providerInstances;
  assert.deepEqual(providers.codex, other);
  const a = providers.antigravity;
  assert.equal(a.enabled, true);
  assert.equal(a.displayName, ag.displayName);
  assert.equal(a.config.authMethod, "oauth-personal");
  assert.equal(basename(a.config.binaryPath), windows ? "agy.cmd" : "agy");
  // Use Node as a fake CLI to observe the arguments that reach the child process.
  writeFileSync(join(home, "acp"), 'require("node:fs").writeFileSync("args.json", JSON.stringify(process.argv.slice(2)))');
  const vars = Object.fromEntries(a.environment.map(e => [e.name, e.value]));
  if (!windows) vars.AGY_REAL_BIN = process.execPath;
  execFileSync(windows ? "cmd.exe" : a.config.binaryPath, windows ? ["/d", "/q"] : ["acp", "--gemini-dir", home], {
    env: { ...env, ...vars, LAUNCHER: a.config.binaryPath }, cwd: home, timeout: 10000,
    input: windows ? '"%LAUNCHER%" acp --gemini-dir "%USERPROFILE%"\r\nexit %errorlevel%\r\n' : undefined,
  });
  const args = JSON.parse(readFileSync(join(home, "args.json"), "utf8"));
  assert.deepEqual(args.filter(arg => arg !== "--disable-telemetry"), ["--gemini-dir", home]);
  assert.equal(args.length, 3);
  assert.deepEqual(a.environment.find(e => e.name === proxy.name), proxy);
  for (const line of antigravityEnvSnippet(hub).split("\n")) {
    const [name, value] = line.split("=");
    assert.deepEqual(a.environment.filter(e => e.name === name).map(e => e.value), [value]);
  }
  const id = createHash("sha256").update("antigravity").digest("hex");
  const file = join(data, "providers", "antigravity", id, "antigravity-acp", "antigravity-oauth-token");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).token.access_token, key);
});
