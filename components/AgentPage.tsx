import { Topbar } from "./Topbar";
import { CodeBlock } from "./CodeBlock";
import { Collapsible } from "./Collapsible";
import { T3Variables } from "./T3Variables";
import { DailyChart, LimitBars, ModelList, StatRow, WeekBar, ago, when } from "./HubUsage";
import { pct } from "./quotas";
import { HUB_URL, type HubMe, type MemberAccount } from "@/lib/hub";
import { claudeEnvironment, settingsSnippet, setupCommand, usageCommand } from "@/lib/hub-setup";

const windows = { "7d": "Неделя", "5h": "5 часов", "7d_oi": "Fable" };

function MemberLimit({ item }: { item: MemberAccount["limits"][number] }) {
  const { utilization, returned = 0, mine, others, reset, updated_at } = item;
  const split = mine != null && others != null;
  const width = (share: number) => `${100 * share / (1 + returned)}%`;
  const measured = Date.now() / 1000 - updated_at > 3600;
  return (
    <div className="member-limit">
      <div className="limit-head">
        <span>{windows[item.window]}</span>
        {utilization == null ? <span>Нет свежего замера</span>
          : <span className="limit-pct">осталось {pct(Math.max(0, 1 - utilization))}</span>}
      </div>
      {utilization != null && <>
        <div className="limit-track" aria-hidden>
          {split && <i style={{ width: width(mine) }} />}
          <i style={{ width: width(others ?? utilization + returned), background: "var(--rest)" }} />
        </div>
        <div className={split ? "member-parts split-usage" : "member-parts"}>
          {split ? <>
            <span>Вы {pct(mine, true)}</span>
            <span>Остальные {pct(others, true)}</span>
          </> : <span>Использовано {pct(utilization)} · нет разбивки</span>}
          {returned > 0 && <span>Возвращено {pct(returned)}</span>}
          {reset && <span className="member-reset">Сброс {when(reset)} МСК</span>}
          {measured && <span>Замер {ago(updated_at)}</span>}
        </div>
      </>}
    </div>
  );
}

function MemberLimits({ accounts }: { accounts: MemberAccount[] }) {
  if (!accounts.length) return <p className="step-note">Нет доступных аккаунтов Claude.</p>;
  return <div className="member-accounts">
    <p className="step-note">Ваша доля учитывает все ваши ключи. Доли рассчитаны по запросам через хаб.</p>
    {accounts.map(a => <article key={a.number} className="member-account">
      <header>
        <h3>Claude {a.number}{a.plan && <> · {a.estimated && "≈"}{a.plan}</>}</h3>
        {!a.available ? <span>Недоступен</span> : a.next && accounts.length > 1 && <span>Следующий запрос</span>}
      </header>
      {a.limits.some(w => w.utilization != null)
        ? Object.keys(windows).map(kind => {
          const item = a.limits.find(w => w.window === kind);
          return item && <MemberLimit item={item} key={kind} />;
        }) : <p className="step-note">{a.limits.length
          ? `Нет свежих данных. Последний замер ${ago(Math.max(...a.limits.map(w => w.updated_at)))}.`
          : "Лимиты появятся после первого замера."}</p>}
    </article>)}
  </div>;
}

export function AgentPage({ me }: { me: HubMe }) {
  const { key } = me;
  return (
    <div className="container">
      <Topbar back="/" />

      <div className="key-head">
        <h1 className="key-name">{key.name}</h1>
        <p className="step-note">Последний запрос: {ago(key.total.last_used_at)}</p>
      </div>

      <section className="section">
        <h2 className="section-title">Общие лимиты</h2>
        {me.claude_accounts ? <MemberLimits accounts={me.claude_accounts} /> : <>
          <WeekBar limits={me.limits} segments={[{ label: "Вы", color: key.color, value: key.week_limit }]}
            returned={me.week_returned} restLabel="Остальные" />
          <LimitBars limits={me.limits} />
        </>}
        <h2 className="section-title">Расход этого ключа</h2>
        <StatRow today={key.today} week={key.week} total={key.total} weekLabel={me.claude_accounts ? "7 дней" : undefined} />
        <Collapsible title="По дням и моделям">
          <DailyChart daily={key.daily} />
          <ModelList models={key.models} />
          {key.models.length === 0 && <p>За этот период запросов не было.</p>}
        </Collapsible>
      </section>

      <section className="section">
        <h2 className="section-title">T3 Code</h2>
        <T3Variables provider="Claude" variables={claudeEnvironment(HUB_URL, key.key)} secret={key.key} />
        <p className="step-note">Две последние переменные отключают метрики и отчёты об ошибках Claude Code. После сохранения начните новый чат с этим провайдером.</p>
      </section>

      <section className="section">
        <h2 className="section-title">Claude Code в терминале</h2>
        <p className="step-note">Команда добавит настройки хаба в ~/.claude/settings.json и отключит метрики и отчёты об ошибках. Перезапустите Claude Code.</p>
        <CodeBlock value={setupCommand(HUB_URL, key.key)} secret={key.key} />
        <Collapsible title="Или вручную: ~/.claude/settings.json">
          <CodeBlock value={settingsSnippet(HUB_URL, key.key)} secret={key.key} />
        </Collapsible>
      </section>

      <section className="section">
        <h2 className="section-title">Проверить с машины</h2>
        <p className="step-note">Лимиты и расход этого ключа текстом:</p>
        <CodeBlock value={usageCommand(HUB_URL, key.key)} secret={key.key} />
      </section>
    </div>
  );
}
