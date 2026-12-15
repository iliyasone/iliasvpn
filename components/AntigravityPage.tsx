import { Topbar } from "./Topbar";
import { CodeBlock } from "./CodeBlock";
import { Collapsible } from "./Collapsible";
import { CopyButton } from "./CopyButton";
import { Secret } from "./Secret";
import { DailyChart, ModelList, StatRow, ago, when } from "./HubUsage";
import { HUB_URL, type HubMe, type HubSubscription } from "@/lib/hub";
import { antigravityEnvSnippet, antigravitySetupCommand, usageCommand } from "@/lib/hub-setup";

const EMPTY_TOTAL = { cost: 0, requests: 0, tokens: 0, last_used_at: null };
const WINDOW_NAMES: Record<string, string> = { "7d": "Неделя · весь аккаунт", "5h": "Лимит на 5 часов" };
const STALE_SECONDS = 600;

function QuotaBlock({ title, sub }: { title: string; sub: HubSubscription }) {
  const stale = Date.now() / 1000 - sub.updated_at > STALE_SECONDS;
  return (
    <div style={{ marginBottom: 14 }}>
      <p className="step-note" style={{ marginBottom: 6 }}>
        <b>{title}</b>
        {sub.plan ? ` · ${sub.plan}` : ""}
      </p>
      <div className="limits">
        {sub.limits.map((l) => {
          const p = Math.min(100, Math.round(l.utilization * 100));
          const tone = p >= 90 ? " limit-fill-hot" : p >= 70 ? " limit-fill-warm" : "";
          return (
            <div key={l.window} className="limit">
              <div className="limit-head">
                <span>{WINDOW_NAMES[l.window] ?? l.window}</span>
                <span className="limit-pct">{p}%</span>
              </div>
              <div className="limit-track">
                <div className={`limit-fill${tone}`} style={{ width: `${p}%` }} />
              </div>
              <p className="limit-note">
                {l.reset ? `Сброс ${when(l.reset)} МСК` : "Окно ещё не началось"}
              </p>
            </div>
          );
        })}
      </div>
      {stale && <p className="account-stale-note">данные от {when(sub.updated_at)} МСК</p>}
    </div>
  );
}

/** /antigravity for the signed-in key: Antigravity quotas, this key's spend, and 1-command T3 Code setup. */
export function AntigravityPage({ me }: { me: HubMe }) {
  const { key } = me;
  const usage = key.antigravity_usage ?? { today: EMPTY_TOTAL, week: EMPTY_TOTAL, total: EMPTY_TOTAL, models: [] };
  const daily = key.daily.map((d) => ({ date: d.date, cost: d.antigravity ?? 0 }));
  const endpoint = `${HUB_URL}/agy/cc`;

  return (
    <div className="container">
      <Topbar back="/" />

      <div className="key-head">
        <h1 className="key-name">{key.name}</h1>
        <p className="step-note">Последний запрос Antigravity: {ago(usage.total.last_used_at)}</p>
      </div>

      <section className="section">
        <h2 className="section-title">Лимиты и расход Antigravity</h2>
        {me.antigravity && me.antigravity.limits.length > 0 ? (
          <>
            <QuotaBlock title="Gemini" sub={me.antigravity} />
            {me.antigravity_claude && me.antigravity_claude.limits.length > 0 && (
              <QuotaBlock title="Claude · Google" sub={me.antigravity_claude} />
            )}
          </>
        ) : (
          <p className="step-note">Лимиты появятся после опроса подписки Antigravity.</p>
        )}
        <StatRow today={usage.today} week={usage.week} total={usage.total} weekLabel="7 дней" />
        <Collapsible title="Расход ключа по дням и моделям">
          <DailyChart daily={daily} />
          <ModelList models={usage.models} />
          {usage.models.length === 0 && <p>За последние 7 дней запросов Antigravity не было.</p>}
        </Collapsible>
      </section>

      <section className="section">
        <h2 className="section-title">Подключение</h2>
        {!key.antigravity ? (
          <p className="step-note">Для этого ключа доступ к Antigravity не включён — включите флаг Antigravity в админке, чтобы подключиться.</p>
        ) : (
          <dl className="conn">
            <dt>Эндпоинт</dt>
            <dd className="email-chip">
              <code>{endpoint}</code>
              <CopyButton value={endpoint} label="Копировать" />
            </dd>
            <dt>Ключ хаба</dt>
            <dd className="email-chip">
              <code>
                <Secret value={key.key} />
              </code>
              <CopyButton value={key.key} label="Копировать" />
            </dd>
          </dl>
        )}
      </section>

      {key.antigravity && (
        <>
          <section className="section">
            <h2 className="section-title">Быстрая настройка T3 Code</h2>
            <ol className="steps">
              <li className="step">
                <div className="step-body">
                  <p className="step-lead">Убедитесь, что установлен официальный Antigravity (agy)</p>
                  <p className="step-note">Входить в аккаунт Google на этой машине не нужно.</p>
                </div>
              </li>
              <li className="step">
                <div className="step-body">
                  <p className="step-lead">Выполните одну команду в терминале</p>
                  <CodeBlock value={antigravitySetupCommand(HUB_URL, key.key)} secret={key.key} />
                  <p className="step-note">
                    Скрипт положит файл токена с ключом хаба, поставит обёртку для отключения телеметрии и пропишет переменные в настройки T3 Code.
                  </p>
                </div>
              </li>
              <li className="step">
                <div className="step-body">
                  <p className="step-lead">Перезапустите T3 Code и откройте Open provider setup → Sign in</p>
                  <p className="step-note">
                    Входить в Google не придётся — T3 Code просто проверит токен хаба и сразу загрузит модели. Запускать <code>agy-hub</code> напрямую в терминале не нужно. Если хаб попросит обновить версию клиента — выполните <code>agy update</code>.
                  </p>
                </div>
              </li>
            </ol>
          </section>

          <section className="section">
            <h2 className="section-title">Ручные переменные среды</h2>
            <Collapsible title="Показать переменные для ручной настройки в T3 Code">
              <p className="step-note">Settings → Providers → Antigravity → Environment:</p>
              <CodeBlock value={antigravityEnvSnippet(HUB_URL)} />
            </Collapsible>
          </section>

          <section className="section">
            <h2 className="section-title">Проверить с машины</h2>
            <p className="step-note">Лимиты и расход этого ключа текстом:</p>
            <CodeBlock value={usageCommand(HUB_URL, key.key)} secret={key.key} />
          </section>
        </>
      )}
    </div>
  );
}
