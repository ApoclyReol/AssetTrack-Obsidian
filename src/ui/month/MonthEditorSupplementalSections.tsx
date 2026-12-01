import type { App } from "obsidian";
import type {
  DebtEdit,
  DebtRecord,
  FixedAsset
} from "../../types/month";
import { MonthDebtSection } from "../MonthDebtSection";
import { FixedAssetTable } from "../TransactionTables";

export function MonthEditorSupplementalSections({
  app,
  month,
  activeSection,
  debts,
  fixedAssets,
  onDebtEdit,
  debtActionsDisabled,
  onFixedAssetUpdate,
  onFixedAssetDelete,
  onFixedAssetAdd
}: {
  app?: App;
  month: string;
  activeSection?: "debts" | "fixed_assets";
  debts: DebtRecord[];
  fixedAssets: FixedAsset[];
  onDebtEdit: (edit: DebtEdit) => Promise<void>;
  debtActionsDisabled: boolean;
  onFixedAssetUpdate: (index: number, field: keyof FixedAsset, value: string) => void;
  onFixedAssetDelete: (index: number) => void;
  onFixedAssetAdd: () => void;
}) {
  const showAllSections = activeSection === undefined;
  return (
    <>
      {(showAllSections || activeSection === "debts") && <MonthDebtSection
        app={app}
        month={month}
        rows={debts}
        onEdit={onDebtEdit}
        disabled={debtActionsDisabled}
        hideHeader={Boolean(activeSection)}
      />}
      {(showAllSections || activeSection === "fixed_assets") && <FixedAssetTable
        rows={fixedAssets}
        onUpdate={onFixedAssetUpdate}
        onDelete={onFixedAssetDelete}
        onAdd={onFixedAssetAdd}
        hideTitle={Boolean(activeSection)}
      />}
    </>
  );
}
