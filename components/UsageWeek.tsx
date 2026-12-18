"use client";

import { useEffect, useState } from "react";
import { money } from "./HubUsage";
import { addDays, adminData, brands, combine, localDate, midnights, pct, stamp, type Account, type Activity, type Provider } from "./quotas";

const dayNames = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const providers: Provider[] = ["claude", "codex", "antigravity"];
const pace = 1 / 7;

function short(day: string) {
  return `${day.slice(8)}.${day.slice(5, 7)}`;
}

function spend(n: number) {
  return n > 0 && n < 1 ? money(n) : "$" + Math.round(n).toLocaleString("en-US");
}

function ProviderChart({ accounts, activity, dates, today, selected, pick, dollars }: {
  accounts: Account[];
  activity: Activity;
  dates: string[];
  today: string;
  selected: number;
  pick: (n: number) => void;
  dollars: boolean;
}) {
  const provider = accounts[0].provider;
  const [filter, setFilter] = useState("");
  const google = provider === "antigravity";
  const family = google && filter === "antigravity-claude";
  const choices = google && accounts[0].google_claude
    ? [["", "Gemini"], ["antigravity-claude", "Claude"]]
    : accounts.length > 1 ? [["", "Все аккаунты"], ...accounts.map(a => [a.id, a.name + (a.plan ? " · " + a.plan : "")])] : [];
  const group = accounts.filter(a => a.id === filter);
  const scope = group.length ? group : accounts;
  const weight = scope.reduce((s, a) => s + (a.weight ?? 1), 0);
  const weights = new Map(scope.map(a => [family ? "antigravity-claude" : a.id, (a.weight ?? 1) / weight]));
  const historical = provider === "claude" && !filter && activity.bars.some(b => b.account === "claude-history");
  if (historical) weights.set("claude-history", 1);
  const days = dates.map(d => combine(activity, weights, d));
  const unknown = historical || days.every(d => d.share == null);
  const asMoney = dollars || unknown;
  const value = (d: typeof days[number]) => asMoney ? d.cost : d.share ?? 0;
  const format = asMoney ? spend : pct;
  const max = Math.max(asMoney ? 1 : 0.25, ...days.map(value)) * 1.28;
  const current = days[selected];
  const estimated = !asMoney && days.some(d => d.estimated);
  const averaged = !asMoney && scope.length > 1;
  const approximate = estimated || (averaged && scope.some(a => a.estimated || !a.weight));
  const partial = !asMoney && days.some(d => d.cost > 0 && d.share == null);
  const people = [...current.people].sort((a, b) => (asMoney ? 0 : b.share - a.share) || b.cost - a.cost);
  const [brand, icon] = brands[provider];
  const total = days.reduce((sum, d) => sum + value(d), 0);
  const resets = scope.flatMap(a => {
    const id = family ? "antigravity-claude" : a.id;
    const r = (family ? a.google_claude : a.limits)?.find(w => w.window === "7d")?.reset;
    const times = activity.resets.filter(item => item.account === id).map(item => item.ts);
    if (r && !times.includes(r)) times.push(r);
    return times.map(t => ({ key: id + t, name: a.name, date: localDate(t), label: stamp(t) }));
  });
  const notes = [
    asMoney && !dollars ? "Только стоимость по API" : null,
    estimated ? "Оценка по расходам API" : null,
    averaged ? scope.map(a => a.weight ? (a.plan + " ×" + a.weight) : a.name).join(" + ") : null,
    partial ? "— нет замера" : null,
  ].filter(Boolean);
  return (
    <article className={`usage-card ${provider}`}>
      <header>
        <img src={icon} width={21} height={21} alt="" />
        <h3>{google ? "Google" : brand}</h3>
        {choices.length > 0 && (
          <select aria-label={`Выбор · ${brand}`} value={filter} onChange={e => setFilter(e.target.value)}>
            {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <strong title={partial ? "Только дни с известным расходом лимита" : undefined}>
          {approximate ? "≈" : ""}{format(total)}
        </strong>
      </header>
      <div className="daily-plot">
        {!asMoney && <i className="daily-pace" style={{ bottom: 100 * pace / max + "%" }} />}
        {days.map((day, i) => {
          const v = value(day);
          const future = day.day > today;
          const marks = resets.filter(r => r.date === day.day);
          const label = future ? "" : !asMoney && day.share == null && day.cost > 0 ? "—" : format(v);
          return (
            <button type="button" className="daily-col" key={day.day} onClick={() => pick(i)} aria-pressed={i === selected}
              aria-label={`${dayNames[i]} ${short(day.day)} · ${label || "впереди"}`}
              title={[short(day.day), ...marks.map(r => `Сброс · ${r.name} · ${r.label}`)].join(" · ")}>
              <span className="daily-bar" style={{ height: 100 * v / max + "%" }}>
                <b>{label}</b>
                {v > 0 && <span className="daily-stack" aria-hidden>
                  {day.people.map(p => {
                    const amount = asMoney ? p.cost : p.share;
                    return amount > 0 && <i key={String(p.id)} style={{ flex: amount / v, background: p.color || "var(--rest)" }}
                      title={p.name + " · " + format(amount)} />;
                  })}
                </span>}
              </span>
              <span className="daily-label">
                {dayNames[i]} <em>{day.day.slice(8)}</em>
                {!!marks.length && <span aria-label="Сброс">↻</span>}
              </span>
            </button>
          );
        })}
      </div>
      <div className="daily-meta">{notes.join(" · ")}</div>
      {resets.filter(r => r.date === current.day).map(r => <p className="daily-meta" key={r.key}>Сброс · {r.name} · {r.label}</p>)}
      <div className="daily-detail">
        <b>{current.day === today ? "Сегодня" : dayNames[selected] + ", " + short(current.day)}</b>
        <span>{!asMoney && current.share != null && `${approximate ? "≈" : ""}${pct(current.share)} · `}{money(current.cost)}</span>
      </div>
      {current.returned > 0 && <p className="daily-meta">Провайдер вернул {pct(current.returned)} лимита</p>}

      {!people.length ? <p className="daily-meta">{current.day > today ? "День ещё не начался" : "Запросов через хаб нет"}</p> : (
        <ul className="daily-people">
          {people.map(p => <li key={String(p.id)}>
            <span><i className="dot" style={{ background: p.color || "var(--rest)" }} />{p.name}</span>
            <span>{!asMoney && p.share > 0 && <b>{approximate ? "≈" : ""}{pct(p.share)}</b>} {p.id !== null && money(p.cost)}</span>
          </li>)}
        </ul>
      )}
    </article>
  );
}

export function UsageWeek({ accounts, today, current, zone }: {
  accounts: Account[]; today: string; current: string; zone: string;
}) {
  const [shown, show] = useState<string | null>(null);
  const [picked, pick] = useState<number | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState(false);
  const [dollars, setDollars] = useState(false);
  const week = shown ?? current;
  useEffect(() => {
    let live = true;
    const get = async () => {
      try {
        const data = await adminData<Activity>("activity?" + new URLSearchParams({ monday: week, days: midnights(week).join(",") }));
        if (live) { setActivity(data); setError(false); }
      } catch {
        if (live) setError(true);
      }
    };
    void get();
    const timer = setInterval(get, 60000);
    return () => { live = false; clearInterval(timer); };
  }, [week, zone]);
  const move = (offset: number) => {
    const next = addDays(week, offset);
    pick(null);
    show(next === current ? null : next);
    setError(false);
  };
  const dates = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const selected = picked ?? (dates.includes(today) ? dates.indexOf(today) : 0);
  const groups = providers.map(p => accounts.filter(a => a.provider === p)).filter(g => g.length);
  return (
    <section className="usage-week">
      <div className="usage-toolbar">
        <h2>Расход по дням</h2>
        <div className="usage-period">
          <button type="button" disabled={!activity?.previous || activity.monday !== week} aria-label="Неделя раньше" onClick={() => move(-7)}>‹</button>
          <b>{short(week)} – {short(dates[6])}</b>
          <button type="button" disabled={week >= current} aria-label="Неделя позже" onClick={() => move(7)}>›</button>
        </div>
        {!dollars && activity?.bars.some(b => b.share != null) && <span className="pace-key" title="Одна седьмая от суммарного недельного лимита">100% ÷ 7 = 14,3% в день</span>}
        <div className="usage-unit">
          <button type="button" aria-pressed={!dollars} onClick={() => setDollars(false)}>Лимит</button>
          <button type="button" aria-pressed={dollars} onClick={() => setDollars(true)}>API, $</button>
        </div>
      </div>
      {error && <p role="alert" className="admin-error">Не удалось обновить графики.</p>}
      <div className="usage-grid">
        {activity?.monday === week ? groups.map(group => <ProviderChart key={group[0].provider} accounts={group}
          activity={activity} dates={dates} today={today} selected={selected} pick={pick} dollars={dollars} />)
          : !error && <p className="step-note">Загружаю графики…</p>}
      </div>
    </section>
  );
}
