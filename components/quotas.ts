export type Provider = "claude" | "codex" | "antigravity";

export interface WindowLimit {
  window: "7d" | "7d_oi" | "5h";
  utilization: number | null;
  reset: number | null;
  updated_at: number;
  status: string | null;
}

export interface Account {
  id: string;
  provider: Provider;
  name: string;
  country?: string;
  plan: string | null;
  monthly_usd: number | null;
  estimated?: boolean;
  weight?: number;
  fable?: "unconfirmed" | "credits_only";
  status: "ok" | "quota" | "auth" | "error" | "banned" | "billing" | "denied" | "disabled";
  machine?: string | null;
  ip?: string | null;
  email?: string | null;
  archived?: boolean;
  double_until?: number | null;
  reset_snapshot?: { count: number; date: string; expires_at?: number } | null;
  next?: boolean;
  error?: { http_status?: number; code?: string; message?: string };
  limits: WindowLimit[];
  google_claude?: WindowLimit[];
  google_claude_status?: "ok" | "stale" | "quota" | "auth" | "error";
}

export interface Usage {
  id: number | null;
  name: string;
  color: string | null;
  share: number;
  cost: number;
}

export interface Activity {
  monday: string;
  previous: boolean;
  claude_pool?: Pick<Account, "id" | "plan" | "weight" | "estimated">[];
  pool_inferred?: boolean;
  resets: { account: string; ts: number }[];
  bars: { day: string; account: string; people: Usage[]; share: number | null; estimated: boolean; partial?: boolean; baseline?: number; returned: number }[];
}

export const brands = {
  claude: ["Claude", "/logos/claude-mark.png"],
  codex: ["ChatGPT", "/logos/openai-mark.png"],
  antigravity: ["Google AI", "/logos/antigravity.svg"],
} as const;

export function localDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString("sv-SE");
}

export function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function monday(day: string) {
  return addDays(day, -((new Date(day + "T12:00Z").getUTCDay() + 6) % 7));
}

// Resolve local midnights on the device, including DST and browser-specific time zone aliases.
export function midnights(first: string, days = 7) {
  return Array.from({ length: days + 1 }, (_, i) => new Date(addDays(first, i) + "T00:00:00").getTime() / 1000);
}

export function stamp(ts: number) {
  return new Date(ts * 1000).toLocaleString("ru-RU", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).replace(".,", " ·").replace(",", "");
}

export function until(ts: number, now: number) {
  const min = Math.max(1, Math.ceil((ts - now) / 60));
  if (min < 60) return `через ${min} мин`;
  if (min < 1440) return `через ${Math.floor(min / 60)} ч${min % 60 ? " " + min % 60 + " мин" : ""}`;
  const hours = Math.floor((min % 1440) / 60);
  const days = Math.floor(min / 1440);
  const unit = days === 1 ? "день" : days < 5 ? "дня" : "дней";
  return `через ${days} ${unit}${hours ? " " + hours + " ч" : ""}`;
}

export function pct(value: number, approximate = false) {
  const n = Math.round(value * 1000) / 10;
  if (n === 0 && value > 0) return "<0,1%";
  if (n === 100 && value < 1) return ">99,9%";
  return (approximate && n !== 0 ? "≈" : "") + String(n).replace(".", ",") + "%";
}

export function usageLabel(value: number, partial: boolean, approximate = false) {
  if (!partial) return pct(value, approximate);
  if (!value) return "—";
  const label = pct(value);
  return label.startsWith("<") ? ">0%" : label.startsWith(">") ? label : "≥" + label;
}

export function left(w: WindowLimit | undefined, now: number) {
  if (w?.utilization == null || (w.reset && w.reset <= now)) return null;
  return Math.max(0, 1 - w.utilization);
}

export function weeklyPace(a: Account, now: number) {
  const w = a.limits.find(w => w.window === "7d");
  if (a.provider !== "claude" || a.status !== "ok" || !w?.reset || w.reset <= now ||
      w.utilization == null || now - w.updated_at > 3600) return null;
  const elapsed = 1 - (w.reset - now) / (7 * 86400);
  if (elapsed < 0 || elapsed > 1) return null;
  return { elapsed, onTrack: w.utilization <= elapsed };
}

function inPool(a: Account) {
  return a.provider === "claude" && !a.archived && !["banned", "billing", "denied", "disabled"].includes(a.status);
}

export function claudeBalance(accounts: Account[], now: number) {
  const group = accounts.filter(inPool);
  if (group.length < 2 || group.some(a => a.status === "error" || a.status === "auth")) return null;
  let amount = 0, capacity = 0;
  for (const a of group) {
    const value = left(a.limits.find(w => w.window === "7d"), now);
    if (value == null || !a.weight) return null;
    amount += value * a.weight;
    capacity += a.weight;
  }
  return pct(amount / capacity, group.some(a => a.estimated));
}

export function combine(activity: Activity, weights: Map<string, number>, day: string) {
  const rows = new Map<number | null, Usage>();
  let total = 0, cost = 0, returned = 0, baseline = 0;
  let observed = false, estimated = false, missing = false, partial = false;
  for (const b of activity.bars) {
    const weight = weights.get(b.account);
    if (weight === undefined || b.day !== day) continue;
    partial ||= !!b.partial;
    baseline += weight * (b.baseline ?? 0);
    if (!weight) partial ||= !!b.share || !!b.baseline || b.people.some(p => p.cost > 0);
    else if (b.share == null && !b.baseline && b.people.some(p => p.cost > 0)) missing = true;
    if (weight && b.share != null) {
      total += weight * b.share;
      observed = true;
    }
    estimated ||= b.estimated;
    returned += weight * b.returned;
    for (const p of b.people) {
      const row = rows.get(p.id) ?? { ...p, share: 0, cost: 0 };
      row.share += weight * p.share;
      row.cost += p.cost;
      cost += p.cost;
      rows.set(p.id, row);
    }
  }
  return { day, share: observed && !missing ? total : null, cost, estimated, returned, partial: partial || missing, baseline,
    people: [...rows.values()].sort((a,b) => (a.id ?? -1) - (b.id ?? -1)) };
}

export function series(accounts: Account[], filter: string, dollars: boolean, activity: Activity, dates: string[], hideBanned = false) {
  const provider = accounts[0].provider;
  const google = provider === "antigravity" && !!accounts[0].google_claude;
  const selectable = accounts.filter(a => !a.archived && (!hideBanned || a.status !== "banned"));
  const choices = google
    ? [...(dollars ? [["both", "Все модели"]] : []), ["gemini", "Gemini"], ["antigravity-claude", "Claude"]]
    : accounts.length > 1 && selectable.length ? [["", "Все аккаунты"], ...selectable.map(a => [a.id, a.name + (a.plan ? " · " + a.plan : "")])] : [];
  const selected = choices.find(([id]) => id === filter)?.[0] ?? choices[0]?.[0] ?? "";
  const group = accounts.filter(a => a.id === selected);
  const allClaude = provider === "claude" && !selected;
  const scope = group.length ? group : allClaude ? activity.claude_pool ?? accounts.filter(inPool) : accounts;
  const pooled = scope.length > 1;
  const capacity = scope.reduce((s, a) => s + (a.weight ?? 0), 0);
  const missingPlan = pooled && scope.some(a => !a.weight);
  const weights = new Map<string, number>();
  for (const a of scope) {
    if (selected !== "antigravity-claude") {
      weights.set(a.id, missingPlan ? 0 : pooled ? a.weight! / capacity : 1);
    }
    if (google && (selected === "both" || selected === "antigravity-claude")) weights.set("antigravity-claude", 1);
  }
  if (allClaude) {
    // Keep spend outside the selected pool visible without inventing a weight.
    weights.set("claude-history", 0);
    for (const a of accounts) if (!weights.has(a.id)) weights.set(a.id, 0);
  }
  const days = dates.map(day => combine(activity, weights, day));
  const baseline = days.reduce((sum, day) => sum + day.baseline, 0);
  const partial = days.some(d => d.partial);
  const unknown = !baseline && days.every(d => d.share == null);
  const estimated = days.some(d => d.estimated);
  const inferred = allClaude && activity.pool_inferred;
  const approximate = !dollars && (estimated || inferred || (pooled && scope.some(a => a.estimated)));
  const values = days.map(d => dollars ? d.cost : d.share);
  const total = values.reduce<number>((s, v) => s + (v ?? 0), dollars ? 0 : baseline);
  const notes = [];
  if (!dollars) {
    if (missingPlan) notes.push("Неизвестен тариф");
    else if (unknown && allClaude && activity.bars.some(b => b.account === "claude-history" && (b.share != null || b.baseline)))
      notes.push("Неизвестен тариф архивного аккаунта");
    else if (unknown) notes.push("Нет замеров");
    else if (partial) notes.push("Есть пропуски");
    if (baseline) notes.push(pct(baseline) + " без разбивки по дням");
    if (inferred && scope.length) notes.push("По активным в ту неделю");
    else if (estimated) notes.push("Оценка по API");
    if (pooled && !missingPlan) notes.push(scope.map(a => a.plan + " ×" + a.weight).join(" + "));
  }
  const resets = selectable.filter(a => scope.some(member => member.id === a.id)).flatMap(a => {
    const ids = google && selected === "both" ? [a.id, "antigravity-claude"]
      : [selected === "antigravity-claude" ? selected : a.id];
    return ids.flatMap(id => {
      const claude = id === "antigravity-claude";
      const r = (claude ? a.google_claude : a.limits)?.find(w => w.window === "7d")?.reset;
      const times = activity.resets.filter(item => item.account === id).map(item => item.ts);
      if (r && !times.some(t => Math.abs(t - r) <= 60)) times.push(r);
      const name = google ? (claude ? "Claude" : "Gemini") : a.name;
      return times.map(t => ({ key: id + t, name, date: localDate(t), label: stamp(t) }));
    });
  });
  return { provider, choices, selected, days, values, total, partial, approximate, unknown, notes, resets };
}

export async function adminData<T>(path: string, body?: object): Promise<T> {
  const res = await fetch("/api/hub/admin/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(35000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok || !json) {
    const message = res?.status === 500 ? "Не удалось выполнить запрос." : json?.error;
    throw new Error(message ?? "Сайт не отвечает. Повторите позже.");
  }
  return json;
}
