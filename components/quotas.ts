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
  status: "ok" | "quota" | "auth" | "error" | "banned" | "disabled";
  next?: boolean;
  error?: { message?: string };
  limits: WindowLimit[];
  google_claude?: WindowLimit[];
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
  resets: { account: string; ts: number }[];
  bars: { day: string; account: string; people: Usage[]; share: number | null; estimated: boolean; returned: number }[];
}

export const brands = {
  claude: ["Claude", "/logos/claude-mark.png"],
  codex: ["ChatGPT", "/logos/openai-mark.png"],
  antigravity: ["Google AI", "/logos/gemini-mark.png"],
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
export function midnights(first: string) {
  return Array.from({ length: 8 }, (_, i) => new Date(addDays(first, i) + "T00:00:00").getTime() / 1000);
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

export function pct(value: number) {
  const n = Math.round(value * 1000) / 10;
  if (n === 0 && value > 0) return "<0,1%";
  if (n === 100 && value < 1) return ">99,9%";
  return String(n).replace(".", ",") + "%";
}

export function left(w: WindowLimit | undefined, now: number) {
  if (w?.utilization == null || (w.reset && w.reset <= now)) return null;
  return Math.max(0, 1 - w.utilization);
}

export function claudeBalance(accounts: Account[], now: number) {
  const group = accounts.filter(a => a.provider === "claude");
  if (group.length < 2) return null;
  let amount = 0, capacity = 0;
  for (const a of group) {
    const value = left(a.limits.find(w => w.window === "7d"), now);
    if (value == null || !a.weight || !["ok", "quota"].includes(a.status)) return null;
    amount += value * a.weight;
    capacity += a.weight;
  }
  return (group.some(a => a.estimated) ? "≈" : "") + pct(amount / capacity);
}

export function combine(activity: Activity, weights: Map<string, number>, day: string) {
  const rows = new Map<number | null, Usage>();
  let total = 0, cost = 0, returned = 0;
  let observed = false, estimated = false;
  for (const b of activity.bars) {
    const weight = weights.get(b.account);
    if (!weight || b.day !== day) continue;
    if (b.share != null) {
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
  return { day, share: observed ? total : null, cost, estimated, returned, people: [...rows.values()] };
}

export async function adminData<T>(path: string, body?: object): Promise<T> {
  const res = await fetch("/api/hub/admin/" + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(35000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (!res?.ok || !json) throw new Error(json?.error ?? "Сайт не отвечает. Повторите позже.");
  return json;
}
