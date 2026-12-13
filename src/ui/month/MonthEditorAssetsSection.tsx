import type { MonthWorkspace } from "../../types/month";
import { t } from "../../i18n";
import { NumberField, number, Section } from "../editorPrimitives";

type Cash = MonthWorkspace["cash_accounts"];
type Investment = MonthWorkspace["investment_accounts"];

export function MonthEditorAssetsSection({ draft, disabled, onCashChange, onInvestmentChange }: {
  draft: MonthWorkspace;
  disabled: boolean;
  onCashChange: (rows: Cash) => void;
  onInvestmentChange: (rows: Investment) => void;
}) {
  const cash = draft.cash_accounts;
  const investments = draft.investment_accounts;
  const updateCash = (index: number, updates: Partial<Cash[number]>) =>
    onCashChange(cash.map((row, item) => item === index ? { ...row, ...updates } : row));
  const updateInvestment = (index: number, updates: Partial<Investment[number]>) =>
    onInvestmentChange(investments.map((row, item) => item === index ? { ...row, ...updates } : row));
  const fields = [
    ["principal", t("本金", "Principal")],
    ["market_value", t("市值", "Market value")],
    ["cash_balance", t("流动现金", "Liquid cash")]
  ] as const;
  return (
    <fieldset className="asset-track-assets-grid" disabled={disabled}>
      <Section>
        <div className="asset-track-assets-heading">
          <h3>{t("现金账户", "Cash accounts")}</h3>
          <button type="button" onClick={() => onCashChange([...cash,
            { account_key: crypto.randomUUID(), account: "", balance: 0 }
          ])}>{t("新增", "Add")}</button>
        </div>
        <div className="asset-track-table-scroll asset-track-assets-table">
          <table aria-label={t("现金账户", "Cash accounts")}>
            <thead><tr><th>{t("账户", "Account")}</th><th className="asset-track-balance-column">{t("余额", "Balance")}</th><th>{t("操作", "Actions")}</th></tr></thead>
            <tbody>{cash.map((row, index) => {
              const name = row.account ?? row.name ?? "";
              return <tr key={row.account_key}>
                <td><input aria-label={t(`现金账户 ${index + 1} 名称`, `Cash account ${index + 1} name`)}
                  placeholder={t("账户名称", "Account name")} value={name} onChange={(event) => updateCash(index, { account: event.target.value })} /></td>
                <td className="asset-track-balance-column"><NumberField label={t(`现金账户 ${index + 1} 余额`, `Cash account ${index + 1} balance`)}
                  value={row.balance} onChange={(value) => updateCash(index, { balance: number(value) })} /></td>
                <td><button type="button" onClick={() => onCashChange(cash.filter((_, item) => item !== index))}>{t("移除", "Remove")}</button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </Section>
      <Section>
        <div className="asset-track-assets-heading">
          <h3>{t("理财账户", "Investment accounts")}</h3>
          <button type="button" onClick={() => onInvestmentChange([...investments,
            { account_key: crypto.randomUUID(), name: "", principal: 0, market_value: 0, cash_balance: 0 }
          ])}>{t("新增", "Add")}</button>
        </div>
        <div className="asset-track-table-scroll asset-track-assets-table is-investment">
          <table aria-label={t("理财账户", "Investment accounts")}>
            <thead><tr><th>{t("账户", "Account")}</th>{fields.map(([field, label]) => <th key={field} className="asset-track-balance-column">{label}</th>)}
              <th>{t("操作", "Actions")}</th></tr></thead>
            <tbody>{investments.map((row, index) => <tr key={row.account_key}>
              <td><input aria-label={t(`理财账户 ${index + 1} 名称`, `Investment account ${index + 1} name`)}
                placeholder={t("账户名称", "Account name")} value={row.name ?? ""} onChange={(event) => updateInvestment(index, { name: event.target.value })} /></td>
              {fields.map(([field, label]) => (
                <td key={field} className="asset-track-balance-column"><NumberField label={t(`理财账户 ${index + 1} ${label}`, `Investment account ${index + 1} · ${label}`)}
                  value={row[field]} onChange={(value) => updateInvestment(index, { [field]: number(value) })} /></td>
              ))}
              <td><button type="button" onClick={() => onInvestmentChange(investments.filter((_, item) => item !== index))}>{t("移除", "Remove")}</button></td>
            </tr>)}</tbody>
          </table>
        </div>
      </Section>
    </fieldset>
  );
}
