"use client";

import { useEffect, useState } from "react";
import { money } from "./HubUsage";
import { addDays, adminData, brands, midnights, pct, series, usageLabel, type Account, type Activity, type Provider } from "./quotas";

const dayNames = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const providers: Provider[] = ["claude", "codex", "antigravity"];
const pace = 1 / 7;

function short(day: string) {
  return `${day.slice(8)}.${day.slice(5, 7)}`;
}

function spend(n: number) {
  return n > 0 && n < 1 ? money(n) : "$" + Math.round(n).toLocaleString("en-US");
}

function ProviderChart({ chart, max, setFilter, today, selected, pick, dollars }: {
  chart: ReturnType<typeof series>;
  max: number;
  setFilter: (filter: string) => void;
  today: string;
  selected: number;
  pick: (n: number) => void;
  dollars: boolean;
}) {
  const { provider, choices, days, partial, notes, approximate, unknown, total, resets } = chart;
  const format = dollars ? spend : pct;
  const current = days[selected];
  const people = [...current.people].sort((a, b) => (dollars ? 0 : b.share - a.share) || b.cost - a.cost);
  const [brand, icon] = brands[provider];
  const showShare = !dollars && current.share != null;
  const missing = !dollars && unknown;
  return (
    <article className={`usage-card ${provider}`}>
      <header>
        <img src={icon} width={21} height={21} alt="" />
        <h3>{brand}</h3>
        {choices.length > 0 && (
          <select aria-label={`Выбор · ${brand}`} value={chart.selected} onChange={e => setFilter(e.target.value)}>
            {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <strong title="Расход за выбранную неделю">
          {missing ? "—" : dollars ? spend(total) : usageLabel(total, partial, approximate)}
        </strong>
      </header>
      <div className="daily-plot">
        {!dollars && !missing && <i className="daily-pace" style={{ bottom: 100 * pace / max + "%" }} />}
        {days.map((day, i) => {
          const v = chart.values[i] ?? 0;
          const labelHeight = !dollars && !missing && pace > v && (pace - v) / max < .1 ? pace : v;
          const future = day.day > today;
          const marks = resets.filter(r => r.date === day.day);
          const label = future ? "" : !dollars && day.share == null ? (day.cost > 0 ? "—" : "")
            : dollars ? spend(v) : usageLabel(v, day.partial);
          const described = future ? "впереди" : label === "—" ? "нет замера" : label || "нет запросов";
          return (
            <button type="button" className="daily-col" key={day.day} onClick={() => pick(i)} aria-pressed={i === selected}
              aria-label={[`${dayNames[i]} ${short(day.day)} · ${described}`, ...marks.map(r => `Сброс ${r.name} · ${r.label}`)].join(" · ")}
              title={[short(day.day), ...marks.map(r => `Сброс · ${r.name} · ${r.label}`)].join(" · ")}>
              {label && <b style={{ bottom: `calc(${100 * labelHeight / max}% + 4px)` }}>{label}</b>}
              <span className="daily-bar" style={{ height: 100 * v / max + "%" }}>
                {v > 0 && <span className="daily-stack" aria-hidden>
                  {day.people.map(p => {
                    const amount = dollars ? p.cost : p.share;
                    return amount > 0 && <i key={String(p.id)} style={{ flex: amount / v, background: p.color || "var(--rest)" }}
                      title={p.name + " · " + format(amount)} />;
                  })}
                </span>}
              </span>
              <span className="daily-label">
                <span>{dayNames[i]}</span> {day.day.slice(8)}
                {!!marks.length && <svg width="11" height="11" viewBox="0 0 16 16" aria-label="Сброс" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <rect x="2" y="3" width="12" height="11" rx="2" /><path d="M5 1v4m6-4v4M2 7h12" />
                </svg>}
              </span>
            </button>
          );
        })}
      </div>
      <div className="daily-meta">{notes.join(" · ")}</div>
      <div className="usage-breakdown">
        {resets.filter(r => r.date === current.day).map(r => <p className="daily-meta" key={r.key}>Сброс · {r.name} · {r.label}</p>)}
        <div className="daily-detail">
          <b>{current.day === today ? "Сегодня" : dayNames[selected] + ", " + short(current.day)}</b>
          {people.length > 1 && <span>{showShare && `${usageLabel(current.share!, current.partial, approximate)} · `}{money(current.cost)}</span>}
        </div>
        {current.returned > 0 && <p className="daily-meta">Провайдер вернул {pct(current.returned)} лимита</p>}

        {!people.length ? <p className="daily-meta">{current.day > today ? "День ещё не начался" : "Запросов через хаб нет"}</p> : (
          <ul className="daily-people">
            {people.map(p => <li key={String(p.id)}>
              <span><i className="dot" style={{ background: p.color || "var(--rest)" }} />{p.name}</span>
              <span>{showShare && p.share > 0 && <b>{pct(p.share, approximate || people.length > 1)}</b>} {p.id !== null && money(p.cost)}</span>
            </li>)}
          </ul>
        )}
      </div>
    </article>
  );
}

export function UsageWeek({ accounts, today, current, zone, revision, hideBanned }: {
  hideBanned: boolean;
  accounts: Account[]; today: string; current: string; zone: string; revision: number;
}) {
  const [shown, show] = useState<string | null>(null);
  const [picked, pick] = useState<number | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState(false);
  const [dollars, setDollars] = useState(false);
  const [filters, setFilters] = useState<Partial<Record<Provider, string>>>({});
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
  }, [week, zone, revision]);
  const move = (offset: number) => {
    const next = addDays(week, offset);
    pick(null);
    show(next === current ? null : next);
    setError(false);
  };
  const dates = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const selected = picked ?? (dates.includes(today) ? dates.indexOf(today) : 0);
  const charts = activity?.monday === week ? providers.flatMap(p => {
    const group = accounts.filter(a => a.provider === p);
    return group.length ? [series(group, filters[p] ?? "", dollars, activity, dates, hideBanned)] : [];
  }) : [];
  const max = Math.max(dollars ? 1 : .25, ...charts.flatMap(c => c.values.map(v => v ?? 0))) * 1.28;
  return (
    <section className="usage-week">
      <div className="usage-toolbar">
        <h2 className="section-title">Расход с пн по вс</h2>
        <div className="usage-period">
          <button type="button" className="chip chip-small" disabled={!activity?.previous || activity.monday !== week} aria-label="Неделя раньше" onClick={() => move(-7)}>‹</button>
          <b>{short(week)} – {short(dates[6])}</b>
          <button type="button" className="chip chip-small" disabled={week >= current} aria-label="Неделя позже" onClick={() => move(7)}>›</button>
        </div>
        {!dollars && charts.some(c => !c.unknown) && <span className="pace-key" title="Одна седьмая от суммарного недельного лимита">Ровный темп · 14,3% в день</span>}
        <div className="usage-unit">
          <button type="button" className={`chip chip-small${!dollars ? " chip-on" : ""}`} aria-pressed={!dollars} onClick={() => setDollars(false)}>Лимит</button>
          <button type="button" className={`chip chip-small${dollars ? " chip-on" : ""}`} aria-pressed={dollars} onClick={() => setDollars(true)}>API, $</button>
        </div>
      </div>
      {error && <p role="alert" className="admin-error">Не удалось обновить графики.</p>}
      <div className="usage-grid">
        {charts.map(chart => <ProviderChart key={chart.provider} chart={chart} max={max}
          setFilter={id => setFilters(prev => ({ ...prev, [chart.provider]: id }))}
          today={today} selected={selected} pick={pick} dollars={dollars} />)}
        {!charts.length && !error && <div className="usage-placeholder" aria-busy="true" aria-label="Загрузка графиков" />}
      </div>
    </section>
  );
}
