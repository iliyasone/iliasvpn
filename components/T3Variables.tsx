import { CopyButton } from "./CopyButton";
import { Secret } from "./Secret";

function wrapField(text: string) {
  return text.split(/(?<=[_/])/).flatMap((part, i) => i ? [<wbr key={i} />, part] : [part]);
}

export function T3Variables({ provider, variables, secret }: {
  provider: string;
  variables: Record<string, string>;
  secret?: string;
}) {
  return (
    <div className="t3-variables">
      <div className="t3-path">
        <p>Настройки → Провайдеры → {provider} → Настройки запуска</p>
        <p>Переменные окружения → Добавить переменную</p>
        <details lang="en">
          <summary>English</summary>
          <p>Settings → Providers → {provider} → Launch settings</p>
          <p>Environment variables → Add variable</p>
          <p>Copy the name into <code>VARIABLE_NAME</code> and the value into <code>value</code>. Skip the equals sign.</p>
        </details>
      </div>
      <p className="step-note">
        Добавляйте по одной строке. Нажмите на имя и вставьте его в <code>VARIABLE_NAME</code>.
        Скопируйте значение отдельно в поле «значение». Знак <code>=</code> не нужен.{secret && " Оставьте замок у ключа закрытым."}
      </p>
      <div className="env-pairs">
        {Object.entries(variables).map(([name, value]) => (
          <div className="env-pair" key={name}>
            <CopyButton value={name} description={`Скопировать имя ${name}`} label={<code>{wrapField(name)}</code>} />
            <span aria-hidden>=</span>
            <CopyButton value={value} description={`Скопировать значение ${name}`}
              label={<code>{secret === value ? <Secret value={value} /> : wrapField(value)}</code>} />
          </div>
        ))}
      </div>
    </div>
  );
}
