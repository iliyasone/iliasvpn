"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ago } from "./HubUsage";
import { adminData, brands, claudeBalance, left, localDate, monday, pct, stamp, until, type Account, type WindowLimit } from "./quotas";
import { UsageWeek } from "./UsageWeek";
import "./dashboard.css";

const statuses = { ok: "", quota: "Исчерпан", auth: "Нужен вход", error: "Ошибка", banned: "Забанен", disabled: "" };

function Glyph({ icon }: { icon: "edit" | "refresh" | "save" | "cancel" }) {
  const path = {
    edit: "M14.5 5.5l4 4M4 20l5-1L21 7a2.8 2.8 0 0 0-4-4L5 15z",
    refresh: "M20 5v6h-6M20 11a8 8 0 1 0-2 6.5",
    save: "M5 12l5 5L20 6",
    cancel: "M6 6l12 12M18 6L6 18",
  }[icon];
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>;
}

function Meter({ value }: { value: number | null }) {
  return <span className="quota-rail" aria-hidden><i style={{ width: (value ?? 0) * 100 + "%" }} /></span>;
}

function Limit({ item, label, now, main, linked, sharedReset }: {
  item?: WindowLimit;
  label: string;
  now: number;
  main?: boolean;
  linked?: boolean;
  sharedReset?: boolean;
}) {
  const amount = left(item, now);
  const known = amount !== null;
  const reset = known ? item?.reset : null;
  const stale = item && now - item.updated_at > 3600;
  const emptyLabel = item?.reset && item.reset <= now ? "Сброс прошёл" : "Нет замера";
  const weekly = main || item?.window === "7d";
  return (
    <div className={`quota-line${main ? " quota-main" : ""}${stale ? " old-reading" : ""}${!known ? " unknown" : amount === 0 ? " empty" : ""}`}
      title={item ? `Замер · ${stamp(item.updated_at)}` : undefined}>
      <div>
        <span>{linked && weekly && <img src={brands.claude[1]} width={14} height={14} alt="" />}{label}</span>
        {!weekly && reset && (
          <time title={stamp(reset)} dateTime={new Date(reset * 1000).toISOString()}>
            {sharedReset ? "Сброс с неделей" : item?.window === "5h"
              ? <>Сброс в {new Date(reset * 1000).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })}
                <span className="quick-time"> · {until(reset, now)}</span></>
              : `Сброс · ${stamp(reset)}`}
          </time>
        )}
        {!weekly && !known && <time>{emptyLabel}</time>}
        <strong aria-label={known ? `Осталось ${pct(amount)}` : "Неизвестно"}>{known ? pct(amount) : "—"}</strong>
      </div>
      <Meter value={amount} />
      {weekly && (
        <div className="quota-reset">
          {reset ? <><time dateTime={new Date(reset * 1000).toISOString()}>Сброс · {stamp(reset)}</time><span>{until(reset, now)}</span></>
            : !known ? emptyLabel : amount === 1 ? "Период ещё не начался" : "Дата сброса не указана"}
        </div>
      )}
    </div>
  );
}

function AccountCard({ account: a, now, change }: {
  account: Account; now: number; change: (id: string, name?: string, plan?: string) => Promise<string | null>;
}) {
  const [editing, edit] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [info, setInfo] = useState(false);
  const [brand, logo] = brands[a.provider];
  const week = a.limits.find(w => w.window === "7d");
  const fable = a.limits.find(w => w.window === "7d_oi");
  const short = a.limits.find(w => w.window === "5h");
  const linked = a.google_claude?.find(w => w.window === "7d");
  const update = week?.updated_at;
  const linkedOld = linked && (a.google_claude_status === "stale" || !update || update - linked.updated_at > 60);
  const older = [short, fable].filter((w): w is WindowLimit =>
    !!w && w.utilization != null && !!update && update - w.updated_at > 3600 && ago(update) !== ago(w.updated_at));
  const stale = !update || linkedOld || [...a.limits, ...a.google_claude ?? []]
    .some(w => now - w.updated_at > 3600 || left(w, now) === null);
  const details = [a.error?.http_status, a.error?.message || a.error?.code].filter(Boolean).join(" · ");
  const title = [brand, a.plan].filter(Boolean).join(" ");
  const planChoice = a.estimated || !a.plan ? "auto" : a.plan;
  const flag = a.country && /^[a-z]{2}$/.test(a.country) ? a.country : null;
  const google = a.provider === "antigravity";
  const linkedBlocked = a.google_claude_status === "quota" &&
    a.google_claude?.some(w => w.status === "rejected" && left(w, now) != null);
  const status = linkedBlocked && a.status === "ok" ? (linked?.status === "rejected" ? "Лимит Claude" : "Claude · 5 ч")
    : linkedBlocked && a.status === "quota" ? "Лимиты исчерпаны"
    : a.status !== "quota" ? statuses[a.status]
    : week?.status === "rejected" && left(week, now) != null ? (google ? "Лимит Gemini" : "Исчерпан")
    : short?.status === "rejected" && left(short, now) != null ? (google ? "Gemini · 5 ч" : "Лимит 5 ч") : "Ограничен";
  const label = a.provider === "antigravity" ? "Gemini · неделя" : a.provider === "codex" ? "ChatGPT + Codex · неделя" : "Неделя";
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(""), 6000);
    return () => clearTimeout(t);
  }, [message]);

  async function save(name?: string, plan?: string) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      const note = await change(a.id, name, plan);
      edit(false);
      if (note) setMessage(note);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Не удалось обновить.");
    } finally { setPending(false); }
  }

  return (
    <article className={`quota-card ${a.provider}`} aria-label={title + " · " + a.name}>
      <div className="quota-head">
        <img src={logo} width={24} height={24} alt="" />
        {a.estimated ? (
          <button type="button" className="plan-info" aria-expanded={info} onClick={() => setInfo(!info)}
            aria-label={`${title} · оценка тарифа`}><b>{brand} ≈{a.plan}</b></button>
        ) : <b>{title}</b>}
        {status ? <span className={a.status === "quota" || linkedBlocked ? "quota-wait" : "quota-alert"}>{status}</span>
          : a.next && <span className="quota-next" title="Приоритет для нового сеанса">Следующий</span>}
      </div>
      {info && <p className="plan-hint">Тариф оценён по расходу Opus. Цена без налогов.</p>}
      {editing ? (
        <form className="quota-edit" onSubmit={e => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const plan = fields.get("plan");
          void save(String(fields.get("name")).trim(), typeof plan === "string" && plan !== planChoice ? plan : undefined);
        }}
          onKeyDown={e => { if (e.key === "Escape") edit(false); }}>
          <input name="name" aria-label="Имя аккаунта" autoFocus defaultValue={a.name} required maxLength={48} disabled={pending} />
          <button disabled={pending} aria-label="Сохранить"><Glyph icon="save" /></button>
          <button type="button" aria-label="Отменить" onClick={() => edit(false)}><Glyph icon="cancel" /></button>
          {a.provider === "claude" && <label>Тариф
            <select name="plan" defaultValue={planChoice} disabled={pending}>
              <option value="auto">Определять автоматически</option>
              {["Pro", "Max", "Ultra"].map(plan => <option key={plan}>{plan}</option>)}
            </select>
          </label>}
        </form>
      ) : (
        <div className="quota-identity">
          <button type="button" disabled={pending} onClick={() => edit(true)} title={`Переименовать · ${a.name}`} aria-label={`Переименовать ${a.name}`}>
            {flag && <img src={`https://flagcdn.com/w40/${flag}.png`} width={16} height={11} alt={flag.toUpperCase()} />}
            <span>{a.name}</span><Glyph icon="edit" />
          </button>
          {a.monthly_usd != null && <span className="quota-price"
            title={a.estimated ? "Тариф оценён по расходу" : "Базовая цена в США за месяц"}>
            {(a.estimated || google) && "≈"}${a.monthly_usd}<small>/мес.</small>
          </span>}
        </div>
      )}
      <Limit main label={label} item={week} now={now} />
      {short && <Limit label="5 часов" item={short} now={now} />}
      {a.provider === "claude" && (a.plan === "Pro"
        ? <p className="quota-locked">Fable · {a.fable === "unconfirmed" ? "уточните тариф" : "только за кредиты"}</p>
        : (fable || a.plan) && <Limit label="Fable" item={fable} now={now} sharedReset={fable?.reset === week?.reset} />)}
      {a.google_claude && <div className="quota-linked">
        <Limit label="Claude · неделя" item={linked} now={now} linked />
        {a.google_claude.filter(w => w.window === "5h").map(w => (
          <Limit key={w.window} label="5 часов" item={w} now={now} />
        ))}
      </div>}
      <div className={`quota-footer${stale ? " needs-update" : ""}`}>
        <div role="status" title={update ? stamp(update) : undefined}>
          {message || (pending ? "Обновление…" : <>
            {details && <p className="quota-alert">{details}</p>}
            {update && `Замер ${ago(update)}`}
            {linkedOld && <small>Claude · замер {ago(linked.updated_at)}</small>}
            {older.map(w => <small key={w.window}>{w.window === "5h" ? "5 часов" : "Fable"} · замер {ago(w.updated_at)}</small>)}
          </>)}
        </div>
        <button type="button" onClick={() => save()} disabled={pending || editing}
          aria-label={`Обновить лимиты · ${a.name} · ${title}`} title={a.provider === "claude" ? "Проверить лимиты коротким запросом Haiku" : "Обновить лимиты"}>
          <Glyph icon="refresh" />
        </button>
      </div>
    </article>
  );
}

type ResponseData = { accounts: Account[]; message?: string; warning?: string };

export function ProviderDashboard() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const request = useRef(0);
  const [revision, bump] = useState(0);

  const load = useCallback(async () => {
    setNow(Date.now() / 1000);
    const id = ++request.current;
    try {
      const result = await adminData<ResponseData>("accounts");
      if (request.current !== id) return;
      setAccounts(result.accounts);
      setError(result.warning ?? "");
    } catch {
      if (request.current === id) setError("Не удалось загрузить лимиты.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      await load();
      if (active) timer = window.setTimeout(poll, 30000);
    }
    void poll();
    return () => { active = false; clearTimeout(timer); request.current++; };
  }, [load]);

  async function change(id: string, name?: string, plan?: string) {
    const res = await adminData<ResponseData>(name === undefined ? "accounts/refresh" : "accounts/rename", { id, name, plan });
    request.current++;
    setAccounts(res.accounts);
    if (name === undefined || plan !== undefined) bump(n => n + 1);
    setNow(Date.now() / 1000);
    setError(res.warning ?? "");
    return res.message ?? null;
  }

  if (!accounts && !error) return <p className="step-note">Загружаю лимиты…</p>;
  const live = (accounts ?? []).filter(a => a.status !== "disabled");
  const balance = claudeBalance(live, now);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneLabel = new Intl.DateTimeFormat("ru", { timeZoneName: "longGeneric" })
    .formatToParts().find(p => p.type === "timeZoneName")?.value.split(",")[0];
  const offset = new Intl.DateTimeFormat("ru", { timeZoneName: "shortOffset" }).formatToParts().find(p => p.type === "timeZoneName")?.value;
  return (
    <div className="provider-dashboard">
      <div className="dashboard-heading">
        <h1 className="section-title">Остаток лимитов</h1>
        {balance && <div className="combined-balance" title="Остаток по всем подпискам Claude с учётом их недельных лимитов">
          У Claude осталось <b>{balance}</b>
        </div>}
        <span title={zone}>{zoneLabel} · {offset}</span>
      </div>
      {error && <p className="admin-error" role="alert">{error} <button className="linkbtn" onClick={load}>Повторить</button></p>}
      {accounts && !live.length && !error && <p className="step-note">Нет активных подписок.</p>}
      {live.length > 0 && <>
        <div className="quota-grid">{live.map(a => <AccountCard key={a.id} account={a} now={now} change={change} />)}</div>
        <UsageWeek accounts={live} today={localDate(now)} current={monday(localDate(now))} zone={zone} revision={revision} />
      </>}
    </div>
  );
}
