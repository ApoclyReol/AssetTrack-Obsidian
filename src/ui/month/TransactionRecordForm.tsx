import { useState } from "react";
import { ruleCategoryType } from "../../domain/rules";
import { transactionTypesForTab } from "../../domain/transactionOperations";
import { businessLabel, t } from "../../i18n";
import type { CategoryDefinition, TagDefinition } from "../../types/configuration";
import type { TransactionBusinessTab } from "../../types/operations";
import type { Transaction, TransactionEdit } from "../../types/transactions";
import { LedgerAmountField, LedgerDateField, LedgerForm, ledgerDate } from "./LedgerRecordModal";

function activeOrSelectedTags(tags: TagDefinition[], selected: string[]): TagDefinition[] {
  return tags.filter(item => item.is_active || selected.includes(item.tag_key));
}

function LedgerTagOptions({ choices, value, onChange }: {
  choices: TagDefinition[]; value: string[]; onChange: (keys: string[]) => void;
}) {
  return <div className="asset-track-ledger-tag-options">{choices.map(item => <label key={item.tag_key}>
    <input type="checkbox" checked={value.includes(item.tag_key)} onChange={event =>
      onChange(event.target.checked ? [...value, item.tag_key] : value.filter(key => key !== item.tag_key))} />
    {item.name}
  </label>)}</div>;
}

export function TransactionTagsForm({ row, tags, onSave, onClose }: {
  row: Transaction; tags: TagDefinition[]; onSave: (row: Transaction) => Promise<void>; onClose: () => void;
}) {
  const [tagKeys, setTagKeys] = useState(row.tag_keys ?? []);
  const choices = activeOrSelectedTags(tags, row.tag_keys ?? []);
  if (!choices.length) return <>
    <p>{t("请先在分类设计中添加标签。", "Add tags in category design first.")}</p>
    <div className="asset-track-rule-create-actions"><button type="button" onClick={onClose}>{t("关闭", "Close")}</button></div>
  </>;
  return <LedgerForm onClose={onClose} saveText={t("保存标签", "Save tags")} onSave={async () => {
    const initial = row.tag_keys ?? [];
    if (tagKeys.length !== initial.length || tagKeys.some(key => !initial.includes(key))) {
      await onSave({ ...row, tag_keys: tagKeys });
    }
  }}>
    <div className="asset-track-ledger-wide"><LedgerTagOptions choices={choices} value={tagKeys} onChange={setTagKeys} /></div>
  </LedgerForm>;
}

export function TransactionRecordForm({ month, tab, row, categories, tags, onEdit, onClose, onRemember }: {
  month: string;
  tab: TransactionBusinessTab;
  row?: Transaction;
  categories: CategoryDefinition[];
  tags: TagDefinition[];
  onEdit: (edit: TransactionEdit) => Promise<void>;
  onClose: () => void;
  onRemember: (row: Transaction) => void;
}) {
  const types = transactionTypesForTab(tab);
  const [type, setType] = useState(row?.type ?? types[0]);
  const [date, setDate] = useState(row?.transaction_date ?? ledgerDate(month));
  const [amount, setAmount] = useState(row ? String(row.amount) : "");
  const [product, setProduct] = useState(row?.product ?? "");
  const [counterparty, setCounterparty] = useState(row?.counterparty ?? "");
  const [categoryKey, setCategoryKey] = useState(row?.category_key ?? "");
  const [tagKeys, setTagKeys] = useState(row?.tag_keys ?? []);
  const [remember, setRemember] = useState(false);
  const categoryType = ruleCategoryType(type);
  const categoryChoices = categories.filter((item) => item.transaction_type === categoryType
    && (item.is_active || item.category_key === row?.category_key));
  const category = categoryChoices.find(item => item.category_key === categoryKey);
  const canRemember = Boolean(category?.is_active && categoryKey !== row?.category_key && (product.trim() || counterparty.trim()));
  const tagChoices = activeOrSelectedTags(tags, row?.tag_keys ?? []);
  const id = row?.id;

  return <LedgerForm onClose={onClose} saveText={t("保存流水", "Save transaction")}
    remove={id === undefined ? undefined : () => onEdit({ action: "delete", id })}
    deleteText={t("删除流水", "Delete transaction")}
    deleteMessage={row?.import_id
      ? t("删除当前这笔入账流水？原账单将保留。", "Delete this transaction? The source statement will be kept.")
      : t("删除当前这笔流水？", "Delete this transaction?")}
    onSave={async () => {
      const next: Transaction = {
        id, type, transaction_date: date, amount: Number(amount), product: product.trim(),
        counterparty: counterparty.trim(), category_key: category?.category_key ?? null,
        category: category?.name ?? "", tag_keys: tagKeys
      };
      await onEdit({ action: "save", row: next });
      if (remember && canRemember) return () => onRemember(next);
    }}>
    <label>{t("类型", "Type")}
      <select value={type} disabled={Boolean(row)} onChange={(event) => { setType(event.target.value); setCategoryKey(""); }}>
        {(row ? [row.type] : types).map(value => <option key={value} value={value}>{businessLabel(value)}</option>)}
      </select>
    </label>
    <LedgerDateField month={month} date={date} onChange={setDate} />
    <LedgerAmountField amount={amount} onChange={setAmount} />
    <label>{t("商品", "Item")}<input value={product} onChange={(event) => setProduct(event.target.value)} /></label>
    <label>{t("交易对方", "Counterparty")}<input value={counterparty} onChange={(event) => setCounterparty(event.target.value)} /></label>
    {categoryType && <label>{t("分类", "Category")}<select value={categoryKey} onChange={(event) => setCategoryKey(event.target.value)}>
      <option value="">{t("未分类", "Uncategorized")}</option>
      {categoryChoices.map(item => <option key={item.category_key} value={item.category_key}>{item.name}</option>)}
    </select></label>}
    {tagChoices.length > 0 && <div className="asset-track-ledger-wide">
      <strong>{t("标签", "Tags")}</strong>
      <LedgerTagOptions choices={tagChoices} value={tagKeys} onChange={setTagKeys} />
    </div>}
    {canRemember && <label className="asset-track-ledger-wide asset-track-ledger-check">
      <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
      {t("保存后记为规则", "Create a rule after saving")}
    </label>}
  </LedgerForm>;
}
