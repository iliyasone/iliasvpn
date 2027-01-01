export function claudeEnvironment(hub: string, key: string) {
  return {
    ANTHROPIC_BASE_URL: hub,
    ANTHROPIC_AUTH_TOKEN: key,
    DISABLE_TELEMETRY: "1",
    DISABLE_ERROR_REPORTING: "1",
  };
}

/** Shell command that points Claude Code on a machine at the hub (merges into ~/.claude/settings.json). */
export function setupCommand(hub: string, key: string): string {
  return `python3 - <<'EOF'
import json, pathlib
p = pathlib.Path.home() / ".claude" / "settings.json"
d = json.loads(p.read_text()) if p.exists() else {}
d.setdefault("env", {}).update(${JSON.stringify(claudeEnvironment(hub, key), null, 4)})
p.parent.mkdir(parents=True, exist_ok=True)
p.write_text(json.dumps(d, indent=2))
print("Claude Code -> ${hub}")
EOF`;
}

export function settingsSnippet(hub: string, key: string): string {
  return JSON.stringify(
    { env: claudeEnvironment(hub, key) },
    null,
    2,
  );
}

/** Launch arguments for T3 Code's Codex provider (needs only CODEX_API_KEY in Environment, no config.toml edit). */
export function codexLaunchArgs(hub: string): string {
  const base = `${hub.replace(/\/$/, "")}/v1`;
  return [
    '-c model_provider="hub"',
    '-c model_providers.hub.name="OpenAI"',
    `-c model_providers.hub.base_url="${base}"`,
    '-c model_providers.hub.wire_api="responses"',
    '-c model_providers.hub.env_key="CODEX_API_KEY"',
    "-c model_providers.hub.supports_websockets=true",
  ].join(" ");
}

/** TOML block for ~/.codex/config.toml to route terminal Codex (and default T3 Code) through the hub. */
export function codexConfigSnippet(hub: string, key: string): string {
  const base = `${hub.replace(/\/$/, "")}/v1`;
  return `model_provider = "hub"

[model_providers.hub]
name = "OpenAI"
base_url = "${base}"
wire_api = "responses"
http_headers = { "Authorization" = "Bearer ${key}" }
supports_websockets = true`;
}

/** Shell command that adds the hub provider block to ~/.codex/config.toml without losing existing settings. */
export function codexSetupCommand(hub: string, key: string): string {
  const base = `${hub.replace(/\/$/, "")}/v1`;
  return `python3 - <<'EOF'
import pathlib, re, tomllib
p = pathlib.Path.home() / ".codex" / "config.toml"
p.parent.mkdir(parents=True, exist_ok=True)
text = p.read_text() if p.exists() else ""
m = re.search(r'(?m)^\\s*\\[', text)
head, tail = (text[:m.start()], text[m.start():]) if m else (text, "")
head = re.sub(r'(?m)^\\s*model_provider\\s*=.*\\n?', '', head).strip()
tail = re.sub(r'(?ms)^\\s*\\[model_providers\\.hub(?:\\.[^\\]]+)?\\][^\\n]*\\n.*?(?=^\\s*\\[|\\Z)', '', tail).strip()
section = '''[model_providers.hub]
name = "OpenAI"
base_url = "${base}"
wire_api = "responses"
http_headers = { "Authorization" = "Bearer ${key}" }
supports_websockets = true
'''
parts = ['model_provider = "hub"' + ('\\n' + head if head else '')]
if tail:
    parts.append(tail)
parts.append(section.rstrip())
out = '\\n\\n'.join(parts) + '\\n'
tomllib.loads(out)
p.write_text(out)
print("Codex -> ${base}")
EOF`;
}

export function usageCommand(hub: string, key: string, windows = false): string {
  return `${windows ? "curl.exe" : "curl"} -s ${hub}/hub/me.txt -H "Authorization: Bearer ${key}"`;
}

/** Manual environment variables for Antigravity in T3 Code (Settings → Providers → Antigravity). */
export function antigravityEnvironment(hub: string) {
  const base = hub.replace(/\/$/, "");
  return {
    CLOUD_CODE_URL: `${base}/agy/cc`,
    AICODE_ENDPOINT_URL: `${base}/agy/aicode`,
    USER_INFO_OVERRIDE_URL: `${base}/agy/userinfo`,
    AGY_ACP_FORCE_FILE_STORAGE: "1",
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
  };
}

export type AntigravityPlatform = "windows" | "unix";

export function antigravityPlatform(userAgent: string, os?: string): AntigravityPlatform {
  if (os === "windows" || os === "unix") return os;
  return /Windows|Android|iPhone|iPad/i.test(userAgent) ? "windows" : "unix";
}

export const antigravityInstaller = "https://iliasvpn.vercel.app/antigravity.ps1";

/** Pass the key to the local installer, never in the URL requested from the site. */
export function antigravitySetupCommand(hub: string, key: string, target: AntigravityPlatform | "windows-update"): string {
  const base = hub.replace(/\/$/, "");
  if (target !== "unix") {
    const update = target === "windows-update" ? " -Update" : "";
    return `powershell.exe -NoProfile -Command "& ([scriptblock]::Create((New-Object Net.WebClient).DownloadString('${antigravityInstaller}'))) '${base}' '${key}'${update}"`;
  }
  return `python3 - <<'EOF'
import json, os, pathlib, stat

home = pathlib.Path.home()
hub = "${base}"
key = "${key}"

token_doc = {
    "token": {
        "access_token": key,
        "token_type": "Bearer",
        "refresh_token": "hub-managed",
        "expiry": "2099-01-01T00:00:00Z",
        "expires_in": 999999999,
    },
    "auth_method": "consumer",
    "id_token_email": "hub@local",
}
auth_settings = {"auth": {"type": "oauth-personal"}}

wrapper = home / ".local" / "bin" / "agy-hub"
wrapper.parent.mkdir(parents=True, exist_ok=True)
wrapper.write_text(
    "#!/bin/sh\\n"
    f'export CLOUD_CODE_URL="\${{CLOUD_CODE_URL:-{hub}/agy/cc}}"\\n'
    f'export AICODE_ENDPOINT_URL="\${{AICODE_ENDPOINT_URL:-{hub}/agy/aicode}}"\\n'
    f'export USER_INFO_OVERRIDE_URL="\${{USER_INFO_OVERRIDE_URL:-{hub}/agy/userinfo}}"\\n'
    'export AGY_ACP_FORCE_FILE_STORAGE="\${AGY_ACP_FORCE_FILE_STORAGE:-1}"\\n'
    'export AGY_CLI_FORCE_FILE_TOKEN_STORAGE="\${AGY_CLI_FORCE_FILE_TOKEN_STORAGE:-1}"\\n'
    'AGY="\${AGY_REAL_BIN:-\$(PATH="\$HOME/.local/bin:\$HOME/.antigravity/bin:/opt/homebrew/bin:/usr/local/bin:\$PATH" command -v agy)}"\\n'
    '[ -n "\$AGY" ] || { echo "agy not found in PATH" >&2; exit 127; }\\n'
    'if [ "\$1" = "acp" ]; then\\n'
    "  shift\\n"
    '  exec "\$AGY" acp --disable-telemetry "\$@"\\n'
    "fi\\n"
    'exec "\$AGY" "\$@"\\n'
)
wrapper.chmod(wrapper.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

def seed_profile(d: pathlib.Path):
    d.mkdir(parents=True, exist_ok=True)
    tf = d / "antigravity-oauth-token"
    tf.write_text(json.dumps(token_doc, indent=2) + "\\n")
    os.chmod(tf, 0o600)
    (d / "settings.json").write_text(json.dumps(auth_settings, indent=2) + "\\n")

seed_profile(home / ".gemini" / "antigravity-cli")

candidates = [
    home / ".t3" / "userdata",
    home / "Library" / "Application Support" / "T3 Code" / "userdata",
]
t3_dirs = [d for d in candidates if d.exists()] or [candidates[0]]
default_hash = "ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32"
env_updates = {
    "CLOUD_CODE_URL": f"{hub}/agy/cc",
    "AICODE_ENDPOINT_URL": f"{hub}/agy/aicode",
    "USER_INFO_OVERRIDE_URL": f"{hub}/agy/userinfo",
    "AGY_ACP_FORCE_FILE_STORAGE": "1",
    "AGY_CLI_FORCE_FILE_TOKEN_STORAGE": "1",
}

for ud in t3_dirs:
    launcher = ud / "hub" / "agy"
    launcher.parent.mkdir(parents=True, exist_ok=True)
    if not launcher.exists():
        launcher.symlink_to(wrapper)
    ag_root = ud / "providers" / "antigravity"
    targets = {ag_root / default_hash / "antigravity-acp"}
    if ag_root.exists():
        for child in ag_root.iterdir():
            if child.is_dir():
                targets.add(child / "antigravity-acp")
    for t in targets:
        seed_profile(t)

    sf = ud / "settings.json"
    data = json.loads(sf.read_text()) if sf.exists() else {}
    pis = data.setdefault("providerInstances", {})
    ag = pis.setdefault("antigravity", {"driver": "antigravity", "displayName": "Antigravity"})
    ag["driver"] = "antigravity"
    ag["enabled"] = True
    cfg = ag.setdefault("config", {})
    cfg["authMethod"] = "oauth-personal"
    cfg["binaryPath"] = str(launcher)
    existing_env = [e for e in (ag.get("environment") or []) if isinstance(e, dict) and e.get("name") not in env_updates]
    for k_name, k_val in env_updates.items():
        existing_env.append({"name": k_name, "value": k_val, "sensitive": False})
    ag["environment"] = existing_env
    tmp = sf.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\\n")
    tmp.replace(sf)
    print(f"Antigravity -> {hub}/agy ({sf})")
EOF`;
}

/** Personal link of a key: signs the browser in and opens /claude, else /codex, else /antigravity, else /gemini, else the home page. */
export function keyPageUrl(
  origin: string,
  key: string,
  access: { claude: boolean; codex?: boolean; antigravity?: boolean; gemini: boolean },
): string {
  const path = access.claude
    ? "claude"
    : access.codex
      ? "codex"
      : access.antigravity
        ? "antigravity"
        : access.gemini
          ? "gemini"
          : "";
  return `${origin}/${path}?key=${key}`;
}
