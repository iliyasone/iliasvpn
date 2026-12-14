"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Avatar } from "./Avatar";
import { CopyButton } from "./CopyButton";
import {
  DailyChart,
  type Returned,
  ModelList,
  ago,
  minutes,
  money,
  pct,
  when,
  type GeminiTotals,
  type Limit,
  type Totals,
} from "./HubUsage";
import { antigravitySetupCommand, codexSetupCommand, keyPageUrl, setupCommand, usageCommand } from "@/lib/hub-setup";

interface Day {
  date: string;
  /** Claude, dollars. */
  cost: number;
  /** Codex, dollars. */
  codex?: number;
  /** Antigravity, dollars. */
  antigravity?: number;
  /** Gemini, dollars. */
  gemini: number;
}

interface CodexUsage {
  today: Totals;
  week: Totals;
  total: Totals;
  models: { model: string; cost: number; requests: number }[];
}

interface Key {
  id: number;
  name: string;
  telegram: string | null;
  color: string;
  claude: boolean;
  codex?: boolean;
  antigravity?: boolean;
  gemini: boolean;
  blancvpn: boolean;
  admin: boolean;
  /** Id of the person's main key this key belongs to. */
  owner: number | null;
  key: string;
  key_hint: string;
  created_at: number;
  revoked_at: number | null;
  today: Totals;
  week: Totals;
  total: Totals;
  daily: Day[];
  models: { model: string; cost: number; requests: number }[];
  week_limit: number;
  codex_usage?: CodexUsage;
  antigravity_usage?: CodexUsage;
  gemini_usage: GeminiUsage;
}

interface GeminiUsage {
  today: GeminiTotals;
  week: GeminiTotals;
  month: GeminiTotals;
  total: GeminiTotals;
}

interface Overview {
  keys: Key[];
  limits: Limit[];
  week_baseline: number | null;
  week_returned?: Returned | null;
  /** Part of the weekly limit each model used this week. */
  week_models?: { model: string; share: number }[];
  week: Totals;
  today: Totals;
  total: Totals;
  daily: Day[];
  codex_usage?: CodexUsage;
  antigravity_usage?: CodexUsage;
  gemini: GeminiUsage;
  /** Claude accounts in the order the hub fills them. */
  accounts?: Account[];
  /** Ilias's Codex subscription, or null before the hub first reached it. */
  codex?: Subscription | null;
  /** The Gemini models of Ilias's Antigravity subscription, or null before the hub first reached it. */
  antigravity?: Subscription | null;
  /** The Claude models inside Ilias's Antigravity subscription, or null before the hub first reached them. */
  antigravity_claude?: Subscription | null;
}

/** A subscription: plan, weekly (7d) and 5-hour (5h) limits, and when the hub last got them. */
interface Subscription {
  plan: string | null;
  blocked: boolean;
  updated_at: number;
  limits: Account["limits"];
}

type AccountStatus = "ok" | "quota" | "banned" | "auth" | "disabled" | "error";

interface AccountError {
  http_status: number | null;
  code: string | null;
  message: string | null;
  updated_at: number | null;
}

/** A Claude account of the hub with its status, optional error and limits: weekly (7d), Fable (7d_oi) and, when it has one, 5 hours (5h). */
interface Account {
  id: string;
  name: string;
  color: string;
  /** Optional ISO 3166-1 alpha-2 country code (e.g. "nl", "ca") of the account's exit IP. */
  country?: string | null;
  blocked: boolean;
  status?: AccountStatus;
  error?: AccountError | null;
  /** The account a new request goes to. */
  next: boolean;
  limits: { window: string; utilization: number; reset: number | null; status: string | null }[];
}

const COUNTRY_RE = /^[a-z]{2}$/;

function countryCode(code: string | null | undefined) {
  const c = code?.trim().toLowerCase();
  return c && COUNTRY_RE.test(c) ? c : null;
}

function accountStatus(a: Account): AccountStatus {
  return a.status ?? (a.blocked ? "quota" : "ok");
}

function isInactiveAccount(a: Account) {
  const s = accountStatus(a);
  return s === "banned" || s === "disabled" || s === "auth";
}

/** One weekly-limit week of one account: its limit used per Moscow day, split by key (id null: a deleted key). */
interface Week {
  start: number;
  reset: number;
  /** Limit Anthropic gave back mid-week; the week's real usage is `utilization` plus its share. */
  returned?: Returned | null;
  /** Already used when the hub first saw the week (usage before the hub). */
  baseline: number | null;
  /** Last value the hub saw. */
  utilization: number | null;
  days: { date: string; keys: { id: number | null; share: number; cost: number }[] }[];
}

/** Spend of one person or key, Claude, Codex, Antigravity and Gemini together. */
interface Spend {
  today: number;
  days7: number;
  total: number;
  claudeTotal: number;
  codexTotal: number;
  codexRequests: number;
  antigravityTotal: number;
  antigravityRequests: number;
  geminiTotal: number;
  minutes: number;
  weekLimit: number;
  last: number | null;
  daily: { date: string; cost: number }[];
}

/** A person: their main key and the keys of their machines and agents. */
interface Person {
  main: Key;
  keys: Key[];
  spend: Spend;
}

type Sort = "today" | "days7" | "total";

const SORTS: [Sort, string][] = [
  ["today", "Сегодня"],
  ["days7", "7 дней"],
  ["total", "Всё время"],
];

function origin() {
  return typeof window === "undefined" ? "" : window.location.origin;
}

function dayTotal(d: Day) {
  return d.cost + (d.codex ?? 0) + (d.antigravity ?? 0) + (d.gemini ?? 0);
}

function spendOf(keys: Key[]): Spend {
  const daily = keys[0].daily.map((d, i) => ({
    date: d.date,
    cost: keys.reduce((sum, k) => sum + dayTotal(k.daily[i]), 0),
  }));
  const sum = (f: (k: Key) => number) => keys.reduce((s, k) => s + f(k), 0);
  const lasts = keys
    .flatMap((k) => [
      k.total.last_used_at,
      k.codex_usage?.total.last_used_at,
      k.antigravity_usage?.total.last_used_at,
      k.gemini_usage.total.last_used_at,
    ])
    .filter((t): t is number => !!t);
  return {
    today: daily.length ? daily[daily.length - 1].cost : 0,
    days7: daily.slice(-7).reduce((s, d) => s + d.cost, 0),
    total: sum(
      (k) =>
        k.total.cost +
        (k.codex_usage?.total.cost ?? 0) +
        (k.antigravity_usage?.total.cost ?? 0) +
        k.gemini_usage.total.cost,
    ),
    claudeTotal: sum((k) => k.total.cost),
    codexTotal: sum((k) => k.codex_usage?.total.cost ?? 0),
    codexRequests: sum((k) => k.codex_usage?.total.requests ?? 0),
    antigravityTotal: sum((k) => k.antigravity_usage?.total.cost ?? 0),
    antigravityRequests: sum((k) => k.antigravity_usage?.total.requests ?? 0),
    geminiTotal: sum((k) => k.gemini_usage.total.cost),
    minutes: sum((k) => k.gemini_usage.total.minutes),
    weekLimit: sum((k) => k.week_limit),
    last: lasts.length ? Math.max(...lasts) : null,
    daily,
  };
}

/** Keys grouped by person: a key with an owner goes under that owner's key. Revoked keys keep their spend there. */
function people(keys: Key[]): Person[] {
  const mains = keys.filter((k) => !k.owner || !keys.some((o) => o.id === k.owner && !o.owner));
  return mains.map((main) => {
    const own = [main, ...keys.filter((k) => k.owner === main.id && k.id !== main.id)];
    return { main, keys: own, spend: spendOf(own) };
  });
}

/** A person whose every key is revoked. */
function isRevoked(p: Person) {
  return p.keys.every((k) => k.revoked_at);
}

/** Days from the first one with spend (at least the last 7). */
function fromFirstSpend<T>(days: T[], total: (d: T) => number): T[] {
  const first = days.findIndex((d) => total(d) > 0);
  return days.slice(Math.min(Math.max(0, first), Math.max(0, days.length - 7)));
}

function shortDate(date: string) {
  return `${date.slice(8)}.${date.slice(5, 7)}`;
}

export function HubAdmin({ hub }: { hub: string }) {
  const [data, setData] = useState<Overview | null>(null);
  const [weeks, setWeeks] = useState<Week[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort>("total");
  const [showIdle, setShowIdle] = useState(false);
  const [showRevoked, setShowRevoked] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    // Both at once: the week chart should not wait for the slower overview.
    const weeksReq = fetch("/api/hub/admin/weeks", { cache: "no-store" }).catch(() => null);
    const res = await fetch("/api/hub/admin/keys", { cache: "no-store" }).catch(() => null);
    if (!res) return setError("Сайт не отвечает.");
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error ?? `Ошибка ${res.status}`);
    setError(null);
    setData(body as Overview);
    const w = await weeksReq;
    if (w?.ok) setWeeks(((await w.json()) as { weeks: Week[] }).weeks);
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  const call = useCallback(
    async (path: string, method: string, body?: unknown) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/hub/admin/${path}`, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(json.error ?? `Ошибка ${res.status}`);
          return null;
        }
        setError(null);
        await load();
        return json;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const update = useCallback((k: Key, fields: Record<string, unknown>) => call(`keys/${k.id}/update`, "POST", fields), [call]);

  async function act(k: Key, action: "revoke" | "restore" | "delete") {
    if (action === "delete" && !confirm(`Удалить ключ «${k.name}»? Статистика по нему останется без имени.`)) return;
    if (action === "delete") return call(`keys/${k.id}`, "DELETE");
    return call(`keys/${k.id}/${action}`, "POST");
  }

  if (!data) {
    return <p className={error ? "admin-error" : "step-note"}>{error ?? "Загружаю…"}</p>;
  }

  const everyone = people(data.keys).sort(
    (a, b) => b.spend[sort] - a.spend[sort] || b.spend.total - a.spend.total || a.main.name.localeCompare(b.main.name),
  );
  const all = everyone.filter((p) => !isRevoked(p));
  const used = all.filter((p) => p.spend.total > 0);
  const idle = all.filter((p) => p.spend.total === 0);
  const revoked = everyone.filter(isRevoked);
  const mains = all.map((p) => p.main);
  const g = data.gemini;
  const cx = data.codex_usage;
  const ag = data.antigravity_usage;

  const rowProps = { hub, busy, mains, onUpdate: update, onAct: act };

  return (
    <>
      <div className="admin-top">
        <section className="section admin-spend">
          <h2 className="section-title">Расход</h2>
          <div className="stats">
            <Stat
              label="Сегодня"
              claude={data.today.cost}
              codex={cx?.today.cost ?? 0}
              antigravity={ag?.today.cost ?? 0}
              gemini={g.today.cost}
            />
            <Stat
              label="7 дней"
              claude={data.daily.slice(-7).reduce((s, d) => s + d.cost, 0)}
              codex={data.daily.slice(-7).reduce((s, d) => s + (d.codex ?? 0), 0)}
              antigravity={data.daily.slice(-7).reduce((s, d) => s + (d.antigravity ?? 0), 0)}
              gemini={data.daily.slice(-7).reduce((s, d) => s + d.gemini, 0)}
            />
            <Stat
              label="Всё время"
              claude={data.total.cost}
              codex={cx?.total.cost ?? 0}
              antigravity={ag?.total.cost ?? 0}
              gemini={g.total.cost}
            />
          </div>
        </section>

        <Limits accounts={data.accounts ?? []} codex={data.codex ?? null} antigravity={data.antigravity ?? null} antigravityClaude={data.antigravity_claude ?? null} />

        <section className="section admin-week">
          <h2 className="section-title">Неделя по дням</h2>
          {weeks === null ? (
            <div className="admin-week-loading" />
          ) : weeks.length > 0 ? (
            <WeekByDay people={everyone} weeks={weeks} accounts={data.accounts ?? []} />
          ) : (
            <p className="admin-meta">Хаб ещё не видел лимит.</p>
          )}
        </section>
      </div>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Люди ({all.length})</h2>
          <button type="button" className="btn btn-outline btn-small" onClick={() => setCreating((v) => !v)}>
            {creating ? "Закрыть" : "+ Новый ключ"}
          </button>
        </div>
        {creating && <NewKey hub={hub} busy={busy} onCreate={(body) => call("keys", "POST", body)} />}
        {error && <p className="admin-error">{error}</p>}

        <div className="people-head">
          <span className="people-sort">
            {SORTS.map(([s, label]) => (
              <button key={s} type="button" className={`chip chip-small${sort === s ? " chip-on" : ""}`} onClick={() => setSort(s)}>
                {label}
              </button>
            ))}
          </span>
          <span className="people-cols">
            {SORTS.map(([s, label]) => (
              <span key={s} className={`people-col people-col-${s}`}>
                {label}
              </span>
            ))}
            <span className="people-chevron" />
          </span>
        </div>

        <ul className={`hub-list sort-${sort}`}>
          {used.map((p) => (
            <PersonRow key={p.main.id} p={p} open={open === p.main.id} onToggle={() => setOpen(open === p.main.id ? null : p.main.id)} {...rowProps} />
          ))}
        </ul>

        {idle.length > 0 && (
          <>
            <button type="button" className="linkbtn people-more" onClick={() => setShowIdle((v) => !v)}>
              {showIdle ? "Скрыть" : "Ещё"} {idle.length} без расходов {showIdle ? "▴" : "▾"}
            </button>
            {showIdle && (
              <ul className={`hub-list sort-${sort}`}>
                {idle.map((p) => (
                  <PersonRow key={p.main.id} p={p} open={open === p.main.id} onToggle={() => setOpen(open === p.main.id ? null : p.main.id)} {...rowProps} />
                ))}
              </ul>
            )}
          </>
        )}

        {revoked.length > 0 && (
          <>
            <button type="button" className="linkbtn people-more" onClick={() => setShowRevoked((v) => !v)}>
              Отозванные ({revoked.length}) {showRevoked ? "▴" : "▾"}
            </button>
            {showRevoked && (
              <ul className={`hub-list sort-${sort}`}>
                {revoked.map((p) => (
                  <PersonRow key={p.main.id} p={p} open={open === p.main.id} onToggle={() => setOpen(open === p.main.id ? null : p.main.id)} {...rowProps} />
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <p className="step-note">
        Claude, Codex и Antigravity — цена тех же токенов по тарифам API, только запросы через хаб; проценты лимита — по всему аккаунту, включая работу
        без хаба. Gemini — по минутам звука: диктовка $0.009 за минуту, файл $0.005. «7 дней» и «Сегодня» — по московскому времени.
      </p>
    </>
  );
}

function Stat({
  label,
  claude,
  codex,
  antigravity,
  gemini,
}: {
  label: string;
  claude: number;
  codex: number;
  antigravity: number;
  gemini: number;
}) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{money(claude + codex + antigravity + gemini)}</span>
      <span className="stat-sub">Claude {money(claude)}</span>
      {codex > 0 && <span className="stat-sub">Codex {money(codex)}</span>}
      {antigravity > 0 && <span className="stat-sub">Antigravity {money(antigravity)}</span>}
      <span className="stat-sub">Gemini {money(gemini)}</span>
    </div>
  );
}

const MSK = "Europe/Moscow";

function weekday(date: string) {
  return new Date(`${date}T12:00:00+03:00`).toLocaleDateString("ru-RU", { weekday: "short", timeZone: MSK });
}

function moment(ts: number) {
  return new Date(ts * 1000).toLocaleString("ru-RU", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: MSK,
  });
}

function time(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: MSK });
}

function mskDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString("sv-SE", { timeZone: MSK });
}

const WEEK = 7 * 86400;

/** The account a week belongs to: accounts reset at the same weekday and time every week. */
function accountOf(accounts: Account[], reset: number) {
  return accounts.find((a) => {
    const r = a.limits.find((l) => l.window === "7d")?.reset;
    return r != null && (r - reset) % WEEK === 0;
  });
}

/** Monday of the Moscow calendar week of a date, as YYYY-MM-DD. */
function mondayOf(date: string) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

type DayKeys = { id: number | null; share: number; cost: number }[];

/** A calendar week, Monday to Sunday: what all accounts used each day, resets and returned limit on its days. */
interface CalendarWeek {
  monday: string;
  days: { date: string; keys: DayKeys }[];
  /** Accounts the hub had that week: the even pace is this many limits a week. */
  accounts: number;
  marks: Map<string, { text: string; color: string }[]>;
  returns: string[];
}

/**
 * Accounts reset on different days, so the chart goes by calendar weeks. Each day adds up what every
 * account's week saw on it; the even pace is the limits of all accounts the hub had that week, spread over 7 days.
 * An account counts from the first day the hub saw its requests (its weeks all reset at the same weekday and
 * time); from today on, every account the hub has now counts, used or not.
 */
function calendarWeeks(weeks: Week[], accounts: Account[], today: string): CalendarWeek[] {
  const byDate = new Map<string, Map<number | null, { share: number; cost: number }>>();
  const firstSeen = new Map<number, string>();
  for (const w of weeks)
    for (const d of w.days)
      for (const k of d.keys) {
        const account = ((w.reset % WEEK) + WEEK) % WEEK;
        if ((k.share > 0 || k.cost > 0) && d.date < (firstSeen.get(account) ?? "9999")) firstSeen.set(account, d.date);
        const day = byDate.get(d.date) ?? new Map();
        const e = day.get(k.id) ?? { share: 0, cost: 0 };
        e.share += k.share;
        e.cost += k.cost;
        day.set(k.id, e);
        byDate.set(d.date, day);
      }
  const first = mondayOf([...firstSeen.values()].reduce((min, date) => (date < min ? date : min), today));
  const out: CalendarWeek[] = [];
  const liveCount = accounts.filter((a) => !isInactiveAccount(a)).length;
  for (let monday = mondayOf(today); monday >= first; monday = addDays(monday, -7)) {
    const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    const seen = (date: string) => [...firstSeen.values()].filter((first) => first <= date).length;
    const weekAccounts = dates[6] >= today ? liveCount : Math.max(1, ...dates.map(seen));
    const marks = new Map<string, { text: string; color: string }[]>();
    const mark = (date: string, text: string, color: string) => marks.set(date, [...(marks.get(date) ?? []), { text, color }]);
    const returns: string[] = [];
    for (const w of weeks) {
      const a = accountOf(accounts, w.reset);
      const color = a?.color ?? "var(--muted)";
      if (dates.includes(mskDate(w.reset))) mark(mskDate(w.reset), `↻ ${time(w.reset)}`, color);
      if (w.returned && dates.includes(mskDate(w.returned.at))) {
        mark(mskDate(w.returned.at), `+${pct(w.returned.share)}`, color);
        returns.push(`${moment(w.returned.at)} — Anthropic вернул ${pct(w.returned.share)} лимита${a ? ` ${a.name}` : ""}`);
      }
    }
    out.push({
      monday,
      days: dates.map((date) => ({
        date,
        keys: [...(byDate.get(date) ?? new Map())].map(([id, e]) => ({ id, share: e.share, cost: e.cost })),
      })),
      accounts: weekAccounts,
      marks,
      returns,
    });
  }
  return out;
}

/**
 * Part of a weekly limit used each day of a calendar week, all accounts together, each bar split by person
 * color, with arrows to past weeks. Bars share one scale across weeks; the dashed line is an even pace.
 * Under the days: the resets of the accounts and the limit Anthropic gave back. A click on a day lists who
 * used how much that day.
 */
function WeekByDay({ people, weeks, accounts }: { people: Person[]; weeks: Week[]; accounts: Account[] }) {
  // The week shown, by its Monday (null: this week), so a new week arriving on refresh doesn't move it.
  const [shown, setShown] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const now = Date.now() / 1000;
  const today = mskDate(now);
  const calendar = calendarWeeks(weeks, accounts, today);
  const index = Math.max(0, calendar.findIndex((w) => w.monday === shown));
  const week = calendar[index];

  const owner = new Map<number, Person>();
  for (const p of people) for (const k of p.keys) owner.set(k.id, p);
  const rows = (keys: DayKeys) => {
    const by = new Map<number, { id: number; name: string; color: string; share: number; cost: number }>();
    for (const k of keys) {
      const p = k.id === null ? undefined : owner.get(k.id);
      const id = p ? p.main.id : -1;
      const row = by.get(id) ?? { id, name: p ? p.main.name : "Удалённые ключи", color: p ? p.main.color : "var(--rest)", share: 0, cost: 0 };
      row.share += k.share;
      row.cost += k.cost;
      by.set(id, row);
    }
    return [...by.values()].sort((a, b) => b.share - a.share || b.cost - a.cost);
  };
  // Stack in the order of the people list, so a person's color keeps its place from day to day.
  const order = (id: number) => (id === -1 ? people.length : people.findIndex((p) => p.main.id === id));
  const total = (keys: DayKeys) => keys.reduce((s, k) => s + k.share, 0);
  const pace = week.accounts / 7;
  // One scale for all weeks, with room above the tallest bar for its label.
  const scale = Math.max(1 / 7, ...calendar.map((w) => w.accounts / 7), ...calendar.flatMap((w) => w.days.map((d) => total(d.keys)))) * 1.2;

  const days = week.days;
  const current = index === 0;
  const todayIndex = days.findIndex((d) => d.date === today);
  const busiest = days.reduce((best, d, i) => (total(d.keys) > total(days[best].keys) ? i : best), 0);
  const sel = picked ?? (todayIndex >= 0 ? todayIndex : busiest);
  const go = (i: number) => {
    setShown(i === 0 ? null : calendar[i].monday);
    setPicked(null);
  };
  const who = rows(days[sel].keys).filter((r) => r.share > 0 || r.cost > 0);

  return (
    <div className="byday">
      <div className="weeknav">
        <button type="button" className="chip chip-small" disabled={index >= calendar.length - 1} onClick={() => go(index + 1)} aria-label="Неделя раньше">
          ‹
        </button>
        <span className="weeknav-label">
          <b>
            {shortDate(days[0].date)} – {shortDate(days[6].date)}
          </b>
          <span className="admin-meta">
            {current ? "эта неделя" : "прошла"} · использовано <b className="weeknav-used">{pct(days.reduce((s, d) => s + total(d.keys), 0))}</b>
          </span>
        </span>
        <button type="button" className="chip chip-small" disabled={index === 0} onClick={() => go(index - 1)} aria-label="Неделя позже">
          ›
        </button>
      </div>
      <div className="chart-bars byday-bars weekbars">
        {pace > 0 && <span className="weekbars-pace" style={{ bottom: `${(pace / scale) * 100}%` }} />}
        {days.map((d, i) => {
          const t = total(d.keys);
          return (
            <button
              key={d.date}
              type="button"
              className={`chart-col byday-col${i === sel ? " byday-col-on" : ""}${d.date > today ? " weekbars-future" : ""}`}
              onClick={() => setPicked(i)}
              title={`${shortDate(d.date)}: ${pct(t)} лимита`}
            >
              {t > 0 && <span className="weekbars-value">{pct(t)}</span>}
              <span className="byday-stack" style={{ height: `${(t / scale) * 100}%` }}>
                {rows(d.keys).sort((a, b) => order(a.id) - order(b.id)).map((r) =>
                  r.share > 0 ? <i key={r.id} title={`${r.name}: ${pct(r.share)}`} style={{ flexGrow: r.share / t, background: r.color }} /> : null,
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="weekbars-days">
        {days.map((d, i) => (
          <span key={d.date} className={i === sel ? "weekbars-day-on" : ""}>
            {weekday(d.date)}
            <br />
            {d.date.slice(8)}
            {(week.marks.get(d.date) ?? []).map((m) => (
              <small key={m.text + m.color} className="weekbars-mark" style={{ color: m.color }}>
                {m.text}
              </small>
            ))}
          </span>
        ))}
      </div>
      {(pace > 0 || week.returns.length > 0) && (
        <p className="admin-meta weekbars-note">
          {pace > 0 && <>Пунктир — ровный темп: {pct(pace)} в день</>}
          {week.returns.map((r, i) => (
            <span key={r}>
              {(pace > 0 || i > 0) && <br />}
              {r}
            </span>
          ))}
        </p>
      )}
      <div className="byday-list">
        <p className="byday-title">
          <span>{dayTitle(days[sel].date, today)}</span>
          <span>{pct(total(days[sel].keys))}</span>
        </p>
        {who.length === 0 ? (
          <p className="admin-meta">{days[sel].date > today ? "Этот день ещё впереди." : "Хаб не видел запросов."}</p>
        ) : (
          <ul className="split">
            {who.map((r) => (
              <li key={r.id}>
                <span>
                  <i className="dot" style={{ background: r.color }} />
                  {r.name}
                </span>
                <span>
                  {pct(r.share)} <span className="admin-meta">· {money(r.cost)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const WINDOW_LABELS: Record<string, string> = { "7d": "Неделя", "7d_oi": "Fable", "5h": "5 часов" };

const STATUS_PILLS: Partial<Record<AccountStatus, { label: string; cls: string }>> = {
  quota: { label: "Исчерпан", cls: "account-pill-out" },
  banned: { label: "Забанен", cls: "account-pill-banned" },
  auth: { label: "Нужен вход", cls: "account-pill-out" },
  disabled: { label: "Отключён", cls: "account-pill-muted" },
  error: { label: "Ошибка", cls: "account-pill-out" },
};

/** Every limit card in one grid: the Claude accounts in the order the hub fills them (and which one takes the next
    request), then Codex, Gemini and Claude inside Google's subscription. */
function Limits({
  accounts,
  codex,
  antigravity,
  antigravityClaude,
}: {
  accounts: Account[];
  codex: Subscription | null;
  antigravity: Subscription | null;
  antigravityClaude: Subscription | null;
}) {
  if (accounts.length === 0 && !codex && !antigravity && !antigravityClaude) return null;
  const activeAccounts = accounts.filter((a) => !isInactiveAccount(a));
  // A blocked account, or one the hub has no weekly value for yet, adds nothing: unknown is not free.
  const left = activeAccounts.reduce((s, a) => {
    const week = a.limits.find((l) => l.window === "7d");
    return s + (week && !a.blocked ? Math.max(0, 1 - week.utilization) : 0);
  }, 0);
  return (
    <section className="section admin-limits">
      <div className="accounts-head">
        <h2 className="section-title">Лимиты</h2>
        {accounts.length > 0 && (
          <span className="admin-meta">
            {activeAccounts.length > 0 ? (
              <>
                Claude доступно сейчас <b>{pct(left)}</b> из {activeAccounts.length * 100}%
              </>
            ) : (
              "Нет активных аккаунтов Claude"
            )}
          </span>
        )}
      </div>
      <div className="accounts">
        {accounts.map((a) => {
          const status = accountStatus(a);
          const pill = STATUS_PILLS[status];
          const country = countryCode(a.country);
          const errText =
            a.error && (status === "banned" || status === "auth" || status === "error")
              ? [a.error.http_status, a.error.message || a.error.code].filter(Boolean).join(" · ")
              : null;
          return (
            <div
              key={a.id}
              className={`account${a.next ? " account-next" : ""}${a.blocked ? " account-out" : ""}${status === "banned" ? " account-banned" : ""}${status === "disabled" ? " account-disabled" : ""}`}
            >
              <div className="account-head">
                <div className="account-title">
                  <b>
                    <i className="dot" style={{ background: a.color }} />
                    <span className="account-name" title={a.name}>
                      {a.name}
                    </span>
                    {country && (
                      <img
                        className="account-flag"
                        src={`https://flagcdn.com/24x18/${country}.png`}
                        srcSet={`https://flagcdn.com/48x36/${country}.png 2x`}
                        width={16}
                        height={12}
                        alt={country.toUpperCase()}
                        title={country.toUpperCase()}
                      />
                    )}
                  </b>
                  <small>
                    Claude{a.next && <span className="account-next-label"> · следующий запрос</span>}
                  </small>
                </div>
                {pill && <span className={`account-pill ${pill.cls}`}>{pill.label}</span>}
              </div>
              {a.limits.length === 0 && status === "ok" && <p className="admin-meta">Лимиты появятся после первого запроса через этот аккаунт.</p>}
              {a.limits.map((l) => (
                <AccountLimit key={l.window} limit={l} />
              ))}
              {errText && (
                <p className="account-error-note" title={errText}>
                  {errText}
                </p>
              )}
            </div>
          );
        })}
        {codex && <SubscriptionCard title="Codex" sub={codex} />}
        {antigravity && <SubscriptionCard title="Gemini" sub={antigravity} />}
        {antigravityClaude && <SubscriptionCard title="Claude · Google" sub={antigravityClaude} />}
      </div>
    </section>
  );
}

/** One limit of an account: its name, when it resets, and the part used. */
function AccountLimit({ limit: l }: { limit: Account["limits"][number] }) {
  const used = Math.min(1, l.utilization);
  // Fable resets with the week: its reset time would only repeat the week's.
  const reset = l.window !== "7d_oi" && l.reset ? nearTime(l.reset) : null;
  return (
    <div className={`account-limit account-limit-${l.window}${used >= 1 ? " account-limit-out" : used === 0 ? " account-limit-zero" : ""}`}>
      <div className="account-limit-head">
        <span>
          {WINDOW_LABELS[l.window] ?? l.window}
          {/* ↻ marks a reset, as under the days of the week chart. */}
          {reset && <small> · ↻ {reset}</small>}
        </span>
        <b>{pct(used)}</b>
      </div>
      <div className="limit-track">
        <div className={`account-fill${used >= 0.9 ? " limit-fill-hot" : used >= 0.7 ? " limit-fill-warm" : ""}`} style={{ width: `${used * 100}%` }} />
      </div>
    </div>
  );
}

/** A subscription: its limits, and since when the hub has no fresh ones (Codex refreshes its sign-in only while it runs,
    and Antigravity answers only while T3 runs it). */
function SubscriptionCard({ title, sub }: { title: string; sub: Subscription }) {
  const stale = Date.now() / 1000 - sub.updated_at > 600;
  const plan = sub.plan && sub.plan[0].toUpperCase() + sub.plan.slice(1);
  return (
    <div className={`account${sub.blocked ? " account-out" : ""}${stale ? " account-stale" : ""}`}>
      <div className="account-head">
        <div className="account-title">
          <b>{title}</b>
          {/* Without a plan the line stays empty, so the rows line up with the other cards. */}
          <small title={plan || undefined}>{plan || " "}</small>
        </div>
        {sub.blocked && <span className="account-pill account-pill-out">Исчерпан</span>}
      </div>
      {sub.limits.map((l) => (
        <AccountLimit key={l.window} limit={l} />
      ))}
      {stale && <p className="account-stale-note">данные от {nearTime(sub.updated_at)}</p>}
    </div>
  );
}

/** A time near now: only the time today (Moscow), else the date and the time. */
function nearTime(ts: number) {
  return mskDate(ts) === mskDate(Date.now() / 1000) ? time(ts) : when(ts);
}

function dayTitle(date: string, today: string) {
  return date === today ? "Сегодня" : `${weekday(date)}, ${shortDate(date)}`;
}

const SERVICES = [
  ["claude", "Claude"],
  ["codex", "Codex"],
  ["antigravity", "Antigravity"],
  ["gemini", "Gemini"],
  ["blancvpn", "BlancVPN"],
] as const;

function NewKey({
  hub,
  busy,
  onCreate,
}: {
  hub: string;
  busy: boolean;
  onCreate: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [telegram, setTelegram] = useState("");
  const [access, setAccess] = useState({ claude: true, codex: false, antigravity: false, gemini: false, blancvpn: false });
  const [created, setCreated] = useState<{ name: string; key: string; access: typeof access } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    const res = await onCreate({ name: clean, telegram: telegram.trim(), ...access });
    if (res) {
      setName("");
      setTelegram("");
      setCreated({ ...(res as { name: string; key: string }), access });
    }
  }

  return (
    <div className="new-key">
      <form className="admin-create" onSubmit={submit}>
        <input
          className="gate-input"
          type="text"
          placeholder="Имя, машина или агент"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
        <input
          className="gate-input"
          type="text"
          placeholder="Telegram: @username"
          value={telegram}
          onChange={(e) => setTelegram(e.target.value)}
          disabled={busy}
        />
        <div className="access">
          {SERVICES.map(([service, label]) => (
            <label key={service}>
              <input
                type="checkbox"
                checked={access[service]}
                onChange={(e) => setAccess({ ...access, [service]: e.target.checked })}
                disabled={busy}
              />
              {label}
            </label>
          ))}
        </div>
        <button className="btn btn-dark" type="submit" disabled={busy || !name.trim()}>
          Выпустить
        </button>
      </form>
      {created && (
        <div className="latest latest-claude">
          <p className="latest-label">Ключ для {created.name}</p>
          <p className="step-note">Личная ссылка: вход на сайт, лимиты, расход и инструкция.</p>
          <div className="admin-link">{keyPageUrl(origin(), created.key, created.access)}</div>
          <div className="latest-meta">
            <CopyButton value={keyPageUrl(origin(), created.key, created.access)} label="Копировать ссылку" />
            {created.access.claude && (
              <CopyButton
                value={setupCommand(hub, created.key)}
                label={created.access.codex || created.access.antigravity ? "Команда Claude" : "Копировать команду установки"}
              />
            )}
            {created.access.codex && (
              <CopyButton value={codexSetupCommand(hub, created.key)} label="Команда Codex" />
            )}
            {created.access.antigravity && (
              <CopyButton value={antigravitySetupCommand(hub, created.key)} label="Команда Antigravity" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface RowProps {
  hub: string;
  busy: boolean;
  /** Main keys of all people, for "whose key". */
  mains: Key[];
  onUpdate: (k: Key, fields: Record<string, unknown>) => Promise<unknown>;
  onAct: (k: Key, action: "revoke" | "restore" | "delete") => void;
}

function PersonRow({ p, open, onToggle, ...props }: RowProps & { p: Person; open: boolean; onToggle: () => void }) {
  const { main, spend } = p;
  const revoked = isRevoked(p);
  const meta = [
    main.telegram && `@${main.telegram}`,
    revoked ? `отозван ${when(main.revoked_at)}` : ago(spend.last),
    p.keys.length > 1 && `${p.keys.length} ${p.keys.length < 5 ? "ключа" : "ключей"}`,
  ].filter(Boolean);
  return (
    <li className={`hub-row${revoked ? " admin-row-revoked" : ""}${open ? " hub-row-open" : ""}`}>
      <button type="button" className="hub-row-head person-head" onClick={onToggle} aria-expanded={open}>
        <Avatar name={main.name} telegram={main.telegram ?? undefined} color={main.color} />
        <span className="hub-row-name">
          <span className="admin-name">{main.name}</span>
          <span className="admin-meta">{meta.join(" · ")}</span>
        </span>
        <span className="badges">
          {SERVICES.map(([s, label]) => (
            <span key={s} className={`badge${p.keys.some((k) => !k.revoked_at && k[s]) ? " badge-on" : ""}`}>
              {label}
            </span>
          ))}
        </span>
        <span className="people-cols">
          <span className="people-col people-col-today">{money(spend.today)}</span>
          <span className="people-col people-col-days7">
            {money(spend.days7)}
            {spend.weekLimit > 0 && <span className="admin-meta">{pct(spend.weekLimit)} лимита</span>}
          </span>
          <span className="people-col people-col-total">{money(spend.total)}</span>
          <span className="people-chevron" aria-hidden>
            ›
          </span>
        </span>
      </button>
      {open && (
        <div className="hub-row-body">
          <div className="person-summary">
            <div className="stats">
              <div className="stat">
                <span className="stat-label">Claude, всё время</span>
                <span className="stat-value">{money(spend.claudeTotal)}</span>
                <span className="stat-sub">{p.keys.reduce((s, k) => s + k.total.requests, 0).toLocaleString("ru-RU")} запр.</span>
              </div>
              {spend.codexTotal > 0 && (
                <div className="stat">
                  <span className="stat-label">Codex, всё время</span>
                  <span className="stat-value">{money(spend.codexTotal)}</span>
                  <span className="stat-sub">{spend.codexRequests.toLocaleString("ru-RU")} запр.</span>
                </div>
              )}
              {spend.antigravityTotal > 0 && (
                <div className="stat">
                  <span className="stat-label">Antigravity, всё время</span>
                  <span className="stat-value">{money(spend.antigravityTotal)}</span>
                  <span className="stat-sub">{spend.antigravityRequests.toLocaleString("ru-RU")} запр.</span>
                </div>
              )}
              <div className="stat">
                <span className="stat-label">Gemini, всё время</span>
                <span className="stat-value">{money(spend.geminiTotal)}</span>
                <span className="stat-sub">{minutes(spend.minutes)}</span>
              </div>
            </div>
            <DailyChart daily={fromFirstSpend(spend.daily, (d) => d.cost)} />
          </div>
          {p.keys.map((k) => (
            <KeyCard key={k.id} k={k} person={p} {...props} />
          ))}
        </div>
      )}
    </li>
  );
}

/** Text field that saves on Enter or when it loses focus. */
function InlineInput({
  value,
  placeholder,
  disabled,
  onCommit,
}: {
  value: string;
  placeholder?: string;
  disabled: boolean;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  return (
    <input
      className="gate-input inline-input"
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(value);
      }}
    />
  );
}

/** Color input that saves once the picker settles, not on every move. */
function ColorPick({ value, disabled, onCommit }: { value: string; disabled: boolean; onCommit: (c: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return;
    const t = window.setTimeout(() => onCommit(draft), 600);
    return () => window.clearTimeout(t);
  }, [draft, value, onCommit]);
  return <input type="color" value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value)} />;
}

function KeyCard({ k, person, hub, busy, mains, onUpdate, onAct }: RowProps & { k: Key; person: Person }) {
  const own = spendOf([k]);
  const isMain = k.id === person.main.id;
  const hasKeys = isMain && person.keys.length > 1;
  const owners = mains.filter((m) => m.id !== k.id);
  const onColor = useCallback((c: string) => onUpdate(k, { color: c }), [k, onUpdate]);
  return (
    <div className="key-card">
      <div className="key-card-head">
        <span className="key-card-title">
          {person.keys.length > 1 && <Avatar name={k.name} telegram={k.telegram ?? undefined} color={k.color} size={22} />}
          <span className="admin-meta">
            {k.key_hint} · создан {when(k.created_at)}
            {k.admin && " · админ"}
            {k.revoked_at && ` · отозван ${when(k.revoked_at)}`}
          </span>
        </span>
        {person.keys.length > 1 && (
          <span className="admin-meta">
            {money(own.total)} всего · {money(own.days7)} за 7 дней
          </span>
        )}
      </div>
      <div className="key-fields">
        <label>
          <span>Имя</span>
          <InlineInput value={k.name} disabled={busy} onCommit={(v) => v && onUpdate(k, { name: v })} />
        </label>
        <label>
          <span>Telegram</span>
          <InlineInput value={k.telegram ? `@${k.telegram}` : ""} placeholder="@username" disabled={busy} onCommit={(v) => onUpdate(k, { telegram: v })} />
        </label>
        {!hasKeys && !k.revoked_at && (
          <label>
            <span>Чей ключ</span>
            <select
              className="gate-input inline-input"
              value={k.owner ?? ""}
              disabled={busy}
              onChange={(e) => onUpdate(k, { owner: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Отдельный человек</option>
              {owners.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="access">
        <label>
          <ColorPick value={k.color} disabled={busy} onCommit={onColor} />
          Цвет
        </label>
        {SERVICES.map(([service, label]) => (
          <label key={service}>
            <input type="checkbox" checked={Boolean(k[service])} disabled={busy} onChange={(e) => onUpdate(k, { [service]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>
      <ModelList models={[...k.models, ...(k.codex_usage?.models ?? []), ...(k.antigravity_usage?.models ?? [])]} />
      <div className="hub-actions">
        {!k.revoked_at && (
          <>
            <CopyButton value={keyPageUrl(origin(), k.key, k)} label="Ссылка" />
            {k.claude && (
              <CopyButton
                value={setupCommand(hub, k.key)}
                label={k.codex || k.antigravity ? "Команда Claude" : "Команда установки"}
              />
            )}
            {k.codex && <CopyButton value={codexSetupCommand(hub, k.key)} label="Команда Codex" />}
            {k.antigravity && <CopyButton value={antigravitySetupCommand(hub, k.key)} label="Команда Antigravity" />}
            <CopyButton value={usageCommand(hub, k.key)} label="Команда расхода" />
            <CopyButton value={k.key} label="Ключ" />
          </>
        )}
        <span className="hub-actions-end">
          {k.revoked_at ? (
            <>
              <button className="linkbtn" disabled={busy} onClick={() => onAct(k, "restore")}>
                Вернуть
              </button>
              <button className="linkbtn linkbtn-danger" disabled={busy} onClick={() => onAct(k, "delete")}>
                Удалить
              </button>
            </>
          ) : (
            <button className="linkbtn linkbtn-danger" disabled={busy} onClick={() => onAct(k, "revoke")}>
              Отозвать
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
