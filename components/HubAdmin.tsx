"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { addDays, localDate, midnights, pct } from "./quotas";
import { Avatar } from "./Avatar";
import { CopyButton } from "./CopyButton";
import {
  DailyChart,
  ModelList,
  ago,
  minutes,
  money,
  when,
  type GeminiTotals,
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
  claude_share_7d?: number;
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
  week: Totals;
  today: Totals;
  total: Totals;
  daily: Day[];
  codex_usage?: CodexUsage;
  antigravity_usage?: CodexUsage;
  gemini: GeminiUsage;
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
    weekLimit: sum((k) => k.claude_share_7d ?? 0),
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

export function HubAdmin({ hub }: { hub: string }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(0);
  const revision = useRef(0);
  const [saving, setSaving] = useState<string[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort>("total");
  const [showIdle, setShowIdle] = useState(false);
  const [showRevoked, setShowRevoked] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    if (pending.current) return;
    const version = revision.current;
    const first = addDays(localDate(Date.now() / 1000), -29);
    const query = new URLSearchParams({ first, days: midnights(first, 30).join(",") });
    const res = await fetch("/api/hub/admin/keys?" + query, {
      cache: "no-store", signal: AbortSignal.timeout(45000),
    }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    if (version !== revision.current) return;
    if (!res) return setError("Сайт не отвечает.");
    if (!res.ok) return setError(body.error ?? `Ошибка ${res.status}`);
    setError(null);
    setData(body as Overview);
  }, []);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  const call = useCallback(
    async (path: string, method: string, body?: unknown, waitForStats = true) => {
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
        revision.current++; // a report requested before this change is out of date
        const stats = load();
        if (waitForStats) await stats;
        return json;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  const update = useCallback((k: Key, fields: Record<string, unknown>) => call(`keys/${k.id}/update`, "POST", fields), [call]);

  async function toggle(k: Key, service: Service, checked: boolean) {
    const id = k.id + service;
    function patch(value: boolean) {
      revision.current++;
      setData(prev => prev && ({ ...prev, keys: prev.keys.map(row =>
        row.id === k.id ? { ...row, [service]: value } : row) }));
    }
    pending.current++;
    setError(null);
    setSaving(prev => [...prev, id]);
    patch(checked);
    try {
      const res = await fetch(`/api/hub/admin/keys/${k.id}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [service]: checked }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok || !(await res.json()).ok) throw new Error();
    } catch {
      patch(!checked);
      setError(`Не удалось подтвердить изменение доступа для «${k.name}».`);
    } finally {
      pending.current--;
      setSaving(prev => prev.filter(item => item !== id));
    }
  }

  async function act(k: Key, action: "revoke" | "restore" | "delete") {
    if (action === "delete" && !confirm(`Удалить ключ «${k.name}»? Статистика по нему останется без имени.`)) return;
    if (action === "delete") return call(`keys/${k.id}`, "DELETE");
    return call(`keys/${k.id}/${action}`, "POST");
  }

  if (!data) {
    return error ? <p className="admin-error">{error}</p> : null;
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

  const rowProps = { hub, busy: busy || saving.length > 0, saving, toggle, mains, onUpdate: update, onAct: act };

  return (
    <>
      <section className="section admin-spend">
        <h2 className="section-title">По ценам API</h2>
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

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Люди ({all.length})</h2>
          <button type="button" className="btn btn-outline btn-small" onClick={() => setCreating((v) => !v)}>
            {creating ? "Закрыть" : "+ Новый ключ"}
          </button>
        </div>
        {creating && <NewKey hub={hub} busy={busy || saving.length > 0} onCreate={(body) => call("keys", "POST", body, false)} />}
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
        Суммы в долларах показывают стоимость запросов через хаб по ценам API. Доли участников рассчитаны по расходу.
        Аудио Gemini стоит $0.009 за минуту диктовки и $0.005 за минуту файла.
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
      {codex > 0 && <span className="stat-sub">ChatGPT {money(codex)}</span>}
      {antigravity > 0 && <span className="stat-sub">Google AI {money(antigravity)}</span>}
      <span className="stat-sub">Аудио Gemini {money(gemini)}</span>
    </div>
  );
}

type Service = (typeof SERVICES)[number][0];
const SERVICES = [
  ["claude", "Claude"],
  ["codex", "Codex"],
  ["antigravity", "Antigravity"],
  ["gemini", "Gemini"],
  ["blancvpn", "BlancVPN"],
] as const;

function AntigravityCommands({ hub, token }: { hub: string; token: string }) {
  return (
    <>
      <CopyButton value={antigravitySetupCommand(hub, token, "windows")} label="Antigravity для Windows" />
      <CopyButton value={antigravitySetupCommand(hub, token, "unix")} label="Antigravity для macOS и Linux" />
    </>
  );
}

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
          placeholder="@ник в Telegram (необязательно)"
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
              <AntigravityCommands hub={hub} token={created.key} />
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
  saving: string[];
  toggle: (k: Key, service: Service, checked: boolean) => void;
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
            {spend.weekLimit > 0 && <span className="admin-meta">Claude {pct(spend.weekLimit, true)}</span>}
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
                  <span className="stat-label">ChatGPT, всё время</span>
                  <span className="stat-value">{money(spend.codexTotal)}</span>
                  <span className="stat-sub">{spend.codexRequests.toLocaleString("ru-RU")} запр.</span>
                </div>
              )}
              {spend.antigravityTotal > 0 && (
                <div className="stat">
                  <span className="stat-label">Google AI, всё время</span>
                  <span className="stat-value">{money(spend.antigravityTotal)}</span>
                  <span className="stat-sub">{spend.antigravityRequests.toLocaleString("ru-RU")} запр.</span>
                </div>
              )}
              <div className="stat">
                <span className="stat-label">Аудио Gemini, всё время</span>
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

function KeyCard({ k, person, hub, busy, saving, toggle, mains, onUpdate, onAct }: RowProps & { k: Key; person: Person }) {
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
            <input type="checkbox" checked={Boolean(k[service])} disabled={saving.length ? saving.includes(k.id + service) : busy} onChange={(e) => toggle(k, service, e.target.checked)} />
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
            {k.antigravity && <AntigravityCommands hub={hub} token={k.key} />}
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
