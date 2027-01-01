"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ago } from "./HubUsage";
import { adminData, brands, claudeBalance, left, localDate, monday, pct, stamp, until, weeklyPace, type Account, type WindowLimit } from "./quotas";
import { UsageWeek } from "./UsageWeek";
import "./dashboard.css";

const statuses = { ok: "", quota: "Исчерпан", auth: "Нужен вход", error: "Ошибка", banned: "Забанен", billing: "Проверить оплату", denied: "Нет доступа", disabled: "" };

function Glyph({ icon }: { icon: "edit" | "refresh" | "save" | "cancel" }) {
  const path = {
    edit: "M14.5 5.5l4 4M4 20l5-1L21 7a2.8 2.8 0 0 0-4-4L5 15z",
    refresh: "M20 5v6h-6M20 11a8 8 0 1 0-2 6.5",
    save: "M5 12l5 5L20 6",
    cancel: "M6 6l12 12M18 6L6 18",
  }[icon];
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>;
}

type Identity = Pick<Account, "name" | "machine" | "ip" | "email">;
type Archived = Identity & Pick<Account, "id" | "status" | "plan" | "estimated"> & { inactive?: "disabled" | "removed" };

function Registration({ account: a }: { account: Identity }) {
  const [reveal, setReveal] = useState(false);
  return (
    <div className="registration">
      {a.machine ? <button type="button" className="machine" aria-label={`Место регистрации · ${a.machine}`}
        onClick={e => e.currentTarget.focus()}>{a.machine}
        {a.ip && <span role="tooltip">{a.ip}</span>}
      </button> : <span>Место регистрации неизвестно</span>}
      {a.email ? <button type="button" className="account-email" aria-pressed={reveal}
        aria-label={reveal ? `Скрыть почту · ${a.email}` : `Показать почту · ${a.name}`}
        onClick={() => setReveal(!reveal)} onBlur={() => setReveal(false)}>
        <span aria-hidden={!reveal}>{reveal ? a.email : "••••••••@••••••.•••"}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
          <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
          {reveal && <path d="M3 3l18 18" />}
        </svg>
      </button> : <span>Почта неизвестна</span>}
    </div>
  );
}

function Benefits({ account, now }: { account: Account; now: number }) {
  const { double_until: end, reset_snapshot: resets } = account;
  return <div className="claude-benefits">
    {end && end > now && <details>
      <summary>Праздничная акция <b>×2</b> до {stamp(end)}</summary>
      <p>Новые сообщения расходуют вдвое меньше пятичасового и недельного лимитов. Уже потраченное не меняется.</p>
    </details>}
    <div>Бесплатные сбросы{resets
      ? <> на {new Date(resets.date + "T12:00").toLocaleDateString("ru", { day: "numeric", month: "short" })} — {resets.count}
        {resets.expires_at && <> · до {stamp(resets.expires_at)}</>}</>
      : " — нет данных"}</div>
  </div>;
}

function Limit({ item, label, now, main, linked, sharedReset, used, promo, pace }: {
  used: boolean;
  promo?: boolean;
  pace?: ReturnType<typeof weeklyPace>;
  item?: WindowLimit;
  label: string;
  now: number;
  main?: boolean;
  linked?: boolean;
  sharedReset?: boolean;
}) {
  const remaining = left(item, now);
  const amount = used && remaining !== null ? 1 - remaining : remaining;
  const known = amount !== null;
  const reset = known ? item?.reset : null;
  const stale = item && now - item.updated_at > 3600;
  const emptyLabel = item?.reset && item.reset <= now ? "Сброс прошёл" : "Нет замера";
  const weekly = main || item?.window === "7d";
  return (
    <div className={`quota-line${main ? " quota-main" : ""}${stale ? " old-reading" : ""}${!known ? " unknown" : remaining === 0 ? " empty" : ""}`}
      title={item ? `Замер · ${stamp(item.updated_at)}` : undefined}>
      <div>
        <span>{linked && weekly && <img src={brands.claude[1]} width={14} height={14} alt="" />}{label}{promo && <b className="double-badge">×2</b>}</span>
        {!weekly && reset && (
          <time title={stamp(reset)} dateTime={new Date(reset * 1000).toISOString()}>
            {sharedReset ? "Сброс с неделей" : item?.window === "5h"
              ? <>Сброс в {new Date(reset * 1000).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" })}
                <span className="quick-time"> · {until(reset, now)}</span></>
              : `Сброс · ${stamp(reset)}`}
          </time>
        )}
        {!weekly && !known && <time>{emptyLabel}</time>}
        {!weekly && !reset && remaining === 1 && <time>С первого сообщения</time>}
        <strong aria-label={known ? `${used ? "Потрачено" : "Осталось"} ${pct(amount)}` : "Неизвестно"}>{known ? pct(amount) : "—"}</strong>
      </div>
      <span className="quota-rail" aria-hidden>
        <i style={{ width: (amount ?? 0) * 100 + "%" }} />
        {pace && <span style={{ left: (used ? pace.elapsed : 1 - pace.elapsed) * 100 + "%" }} />}
      </span>
      {weekly && (
        <div className="quota-reset">
          {reset ? <><time dateTime={new Date(reset * 1000).toISOString()}>Сброс · {stamp(reset)}</time><span>{until(reset, now)}</span></>
            : !known ? emptyLabel : remaining === 1 ? "Период ещё не начался" : "Дата сброса не указана"}
        </div>
      )}
    </div>
  );
}

type Update = { name: string; plan?: string } | { archived: boolean };
type Change = (id: string, update?: Update) => Promise<string | null>;

function AccountCard({ account: a, now, change, used }: {
  used: boolean;
  account: Account; now: number; change: Change;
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
  const pace = weeklyPace(a, now);
  const promo = (a.double_until ?? 0) > now;
  const details = a.status === "billing" ? "После продления обновите лимиты."
    : a.status === "banned" ? "Anthropic заблокировал аккаунт."
    : a.status === "auth" && a.error?.message?.includes("token has been revoked") ? "Токен отозван. Войдите в Claude заново."
    : a.error?.code === "account_on_hold" ? "Anthropic ограничил доступ к аккаунту."
    : a.status === "denied" ? "Доступ отклонён. Причина не указана."
    : [a.error?.http_status, a.error?.message || a.error?.code].filter(Boolean).join(" · ");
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

  async function save(update?: Update) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      const note = await change(a.id, update);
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
        {status ? <span className={a.status === "quota" || a.status === "billing" || linkedBlocked ? "quota-wait" : "quota-alert"}>{status}</span>
          : a.next && <span className="quota-next" title="Приоритет для нового сеанса">Следующий</span>}
      </div>
      {info && <p className="plan-hint">Тариф оценён по расходу Opus. Цена без налогов.</p>}
      {editing ? (
        <form className="quota-edit" onSubmit={e => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const plan = fields.get("plan");
          void save({ name: String(fields.get("name")).trim(), plan: typeof plan === "string" && plan !== planChoice ? plan : undefined });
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
      {a.provider === "claude" && <Registration key={a.email} account={a} />}
      <Limit used={used} main label={label} item={week} now={now} promo={promo} pace={pace} />
      {pace && <p className={pace.onTrack ? "pace-note quota-next" : "pace-note quota-wait"}
        title={`Прошло ${pct(pace.elapsed)} недели`}>
        {pace.onTrack ? "При таком темпе хватит до сброса" : "Расход опережает недельный темп"}
      </p>}
      {(short || a.provider === "claude") && <Limit used={used} label="5 часов" item={short} now={now} promo={promo} />}
      {a.provider === "claude" && (a.plan === "Pro"
        ? <p className="quota-locked">Fable · {a.fable === "unconfirmed" ? "уточните тариф" : "только за кредиты"}</p>
        : (fable || a.plan) && <Limit used={used} label="Fable" item={fable} now={now} sharedReset={fable?.reset === week?.reset} />)}
      {a.provider === "claude" && <Benefits account={a} now={now} />}
      {a.google_claude && <div className="quota-linked">
        <Limit used={used} label="Claude · неделя" item={linked} now={now} linked />
        {a.google_claude.filter(w => w.window === "5h").map(w => (
          <Limit used={used} key={w.window} label="5 часов" item={w} now={now} />
        ))}
      </div>}
      {a.archived === false && ["banned", "auth", "denied", "billing"].includes(a.status) &&
        <button type="button" className="archive-action" disabled={pending || editing}
          aria-label={`В архив · ${a.name}`} onClick={() => save({ archived: true })}>В архив</button>}
      <div className={`quota-footer${stale ? " needs-update" : ""}`}>
        <div role="status" title={update ? stamp(update) : undefined}>
          {message || (pending ? "Обновление…" : <>
            {details && <p className={a.status === "billing" ? "quota-wait" : "quota-alert"}>{details}</p>}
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

type Notice = { id: number; name: string; state: "banned" | "billing"; started_at: number; ended_at: number | null };
type ResponseData = { accounts: Account[]; archive?: Archived[]; notices?: Notice[]; message?: string; warning?: string };

function Archive({ items, change }: { items: Archived[]; change: Change }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function restore(id: string) {
    setPending(true);
    setError("");
    try { await change(id, { archived: false }); }
    catch (e) { setError(e instanceof Error ? e.message : "Не удалось вернуть аккаунт."); }
    finally { setPending(false); }
  }

  if (!items.length) return null;
  return <details className="account-archive">
    <summary>Архив Claude ({items.length})</summary>
    {items.map(a => <div key={a.id} className="archived-account">
      <div><b>{a.name}</b><span> · {a.estimated && "≈"}{a.plan ?? "Тариф неизвестен"}</span>
        <small>{[a.inactive === "removed" ? "Удалён из хаба" : a.inactive ? "Отключён" : "",
          statuses[a.status]].filter(Boolean).join(" · ")}</small>
      </div>
      <Registration account={a} />
      {!a.inactive && <button className="archive-action" type="button" disabled={pending}
        aria-label={`Вернуть на дашборд · ${a.name}`} onClick={() => restore(a.id)}>Вернуть на дашборд</button>}
    </div>)}
    {error && <p className="admin-error" role="alert">{error}</p>}
  </details>;
}

function Notifications({ items }: { items: Notice[] }) {
  const [seen, setSeen] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { setSeen(Number(localStorage.getItem("claude-notices-seen")) || 0); }, []);
  const newest = items[0]?.id ?? 0;
  useEffect(() => {
    if (open && newest > seen) {
      localStorage.setItem("claude-notices-seen", String(newest));
      setSeen(newest);
    }
  }, [open, newest, seen]);
  const unread = items.filter(item => item.id > seen).length;
  return <div className="hub-notices" onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button className="notice-button" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M5 10a7 7 0 0 1 14 0c0 3 2 5 2 7H3c0-2 2-4 2-7ZM10 20a2 2 0 0 0 4 0" />
      </svg>
      Уведомления<span aria-live="polite">{unread > 0 && <b>{unread}</b>}</span>
    </button>
    {open && <div className="notice-list" tabIndex={0}>
      {!items.length && <p>Уведомлений пока нет.</p>}
      {items.map(n => <div key={n.id}>
        <b>{n.name}</b>
        <p className={n.ended_at ? "" : n.state === "banned" ? "quota-alert" : "quota-wait"}>
          {n.ended_at ? (n.state === "banned" ? "Блокировка аккаунта Claude" : "Проблема с подпиской Claude")
            : n.state === "banned" ? "Аккаунт Claude заблокирован" : "Подписка Claude недоступна. Проверьте оплату."}
        </p>
        <small>{stamp(n.started_at)}{n.ended_at && <> · Закрыто {stamp(n.ended_at)}</>}</small>
      </div>)}
    </div>}
  </div>;
}

export function ProviderDashboard() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [retired, setRetired] = useState<Archived[]>([]);
  const [hideBanned, setHideBanned] = useState(false);
  const [used, setUsed] = useState(false);
  useEffect(() => { setHideBanned(localStorage.getItem("claude-hide-banned") === "1"); }, []);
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
      setRetired(result.archive ?? []);
      setNotices(result.notices ?? []);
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

  async function change(id: string, update?: Update) {
    const action = !update ? "refresh" : "archived" in update ? "archive" : "rename";
    const res = await adminData<ResponseData>("accounts/" + action, { id, ...update });
    request.current++;
    setAccounts(res.accounts);
    setRetired(res.archive ?? []);
    setNotices(res.notices ?? []);
    if (!update || "archived" in update || update.plan !== undefined) bump(n => n + 1);
    setNow(Date.now() / 1000);
    setError(res.warning ?? "");
    return res.message ?? null;
  }

  if (!accounts && !error) return <p className="step-note">Загружаю лимиты…</p>;
  const live = (accounts ?? []).filter(a => a.status !== "disabled");
  const active = live.filter(a => !a.archived);
  const history: Account[] = [...live, ...retired.map(a => ({
    ...a, provider: "claude" as const, archived: true, limits: [], monthly_usd: null,
  }))];
  const banned = active.filter(a => a.status === "banned").length;
  const visible = active.filter(a => !hideBanned || a.status !== "banned");
  const balance = claudeBalance(live, now);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneLabel = new Intl.DateTimeFormat("ru", { timeZoneName: "longGeneric" })
    .formatToParts().find(p => p.type === "timeZoneName")?.value.split(",")[0];
  const offset = new Intl.DateTimeFormat("ru", { timeZoneName: "shortOffset" }).formatToParts().find(p => p.type === "timeZoneName")?.value;
  return (
    <div className="provider-dashboard">
      <div className="dashboard-heading">
        <h1 className="section-title">Лимиты</h1>
        <div className="limit-mode">
          <button type="button" aria-pressed={!used} onClick={() => setUsed(false)}>Осталось</button>
          <button type="button" aria-pressed={used} onClick={() => setUsed(true)}>Потрачено</button>
        </div>
        {balance && <div className="combined-balance" title="Остаток по всем подпискам Claude с учётом их недельных лимитов">
          У Claude осталось <b>{balance}</b>
        </div>}
        <span title={zone}>{zoneLabel} · {offset}</span>
        {banned > 0 && <button className="ban-toggle" type="button" onClick={() => {
          localStorage.setItem("claude-hide-banned", hideBanned ? "0" : "1");
          setHideBanned(!hideBanned);
        }}>{hideBanned ? "Показать" : "Скрыть"} забаненные ({banned})</button>}
        <Notifications items={notices} />
      </div>
      {error && <p className="admin-error" role="alert">{error} <button className="linkbtn" onClick={load}>Повторить</button></p>}
      {accounts && !active.length && !error && <p className="step-note">Нет активных подписок.</p>}
      {visible.length > 0 && <div className="quota-grid">{visible.map(a => <AccountCard used={used} key={a.id} account={a} now={now} change={change} />)}</div>}
      <Archive items={[...live.filter(a => a.archived), ...retired]} change={change} />
      {history.length > 0 && <UsageWeek accounts={history} hideBanned={hideBanned} today={localDate(now)} current={monday(localDate(now))} zone={zone} revision={revision} />}
    </div>
  );
}
