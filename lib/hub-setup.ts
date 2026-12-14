/** Shell command that points Claude Code on a machine at the hub (merges into ~/.claude/settings.json). */
export function setupCommand(hub: string, key: string): string {
  return `python3 - <<'EOF'
import json, pathlib
p = pathlib.Path.home() / ".claude" / "settings.json"
d = json.loads(p.read_text()) if p.exists() else {}
d.setdefault("env", {}).update({
    "ANTHROPIC_BASE_URL": "${hub}",
    "ANTHROPIC_AUTH_TOKEN": "${key}",
})
p.parent.mkdir(parents=True, exist_ok=True)
p.write_text(json.dumps(d, indent=2))
print("Claude Code -> ${hub}")
EOF`;
}

export function settingsSnippet(hub: string, key: string): string {
  return JSON.stringify(
    { env: { ANTHROPIC_BASE_URL: hub, ANTHROPIC_AUTH_TOKEN: key } },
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

export function usageCommand(hub: string, key: string): string {
  return `curl -s ${hub}/hub/me.txt -H "Authorization: Bearer ${key}"`;
}

/** Personal link of a key: signs the browser in and opens /claude, else /codex, else /gemini, else the home page. */
export function keyPageUrl(origin: string, key: string, access: { claude: boolean; codex?: boolean; gemini: boolean }): string {
  return `${origin}/${access.claude ? "claude" : access.codex ? "codex" : access.gemini ? "gemini" : ""}?key=${key}`;
}
