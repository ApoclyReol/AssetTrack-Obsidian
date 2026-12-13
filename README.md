# Asset Track

[简体中文](README.zh-CN.md)

> **Import your bills once a month. Understand where your money went, what changed in your assets, and whether the picture is complete.**

Asset Track is a private, local personal finance tool for monthly settlement. It turns bills
exported from payment platforms into one organized financial record, then helps you review
spending, assets, loans, investments, and data gaps.

You do not need to record every purchase as it happens. Asset Track is built for a short,
focused monthly review: import what already exists, resolve the few things that need your
judgment, check the result, and move on.

> [!IMPORTANT]
> Current release: [**3.0.0**](https://github.com/ApoclyReol/AssetTrack-Obsidian/releases/tag/3.0.0). If you are upgrading from 2.3.5, keep a separate backup
> and read the [upgrade and rollback guide](docs/product/upgrade-3.md). The ledger is migrated only
> after you choose **Back up and upgrade** in the new version.

## Why Asset Track

- **Once a month:** replace continuous manual entry with a focused monthly routine.
- **One financial record:** different bill formats are organized into one local SQLite source of truth.
- **Checkable results:** asset changes and transaction data help reveal missing or inconsistent records.
- **Private by default:** no account, no telemetry, and local classification.

The guiding idea is simple: the system handles repetitive organization; you keep the final say.

## How it works

```text
Export your bills
        ↓
Prepare and import one standard monthly statement
        ↓
Resolve exceptions and categories
        ↓
Update month-end assets, loans, and investments
        ↓
Reconcile and review the result
```

## Who it is for

Asset Track is a good fit if you:

- mostly pay through services such as WeChat, Alipay, or bank cards;
- do not want to maintain a daily bookkeeping habit;
- are willing to spend a little time organizing bills once a month;
- care about private ownership of financial data;
- want to understand asset changes, not only see spending charts.

## What it covers

- Import one standardized CSV, XLSX, or XLS statement per month. A successful import is saved immediately, the same file cannot add duplicates, and the submitted file stays available for review.
- Group entries by project without replacing originals; expand each group to edit entries, manage tags, or apply the month's keyword rules.
- Reconcile your ledger against month-end balances and separately manage loans, investments, and fixed assets.
- Switch between monthly or annual analysis and reports. Open related entries by date, category, attribute, tag, project, or item. The spending calendar distinguishes missing records from recorded days with no spending.
- Back up, restore, and move data locally using Settings.

## Installation

1. Install **Asset Track** from **Settings → Community plugins → Browse**.

If the community directory is unavailable, download only `main.js`, `manifest.json`, and
`styles.css` from the same GitHub Release and place them in
`<Vault>/.obsidian/plugins/asset-track/`.

## Getting started

1. Open **Settings → Asset Track** and choose a dedicated folder inside the current vault.
2. Create a new database in an empty folder, or load an existing one.
3. After installation, open the editor in either of these ways:
   - Click the <img src="docs/product/assets/landmark.svg" width="18" height="18" alt="Asset Track ribbon icon"> Asset Track icon in the ribbon.
   - Press `Cmd/Ctrl + P` to open the command palette, then run `Asset Track: Open editor`.
4. Import the month’s statement, review exceptions, save month-end balances, and check reconciliation.

## Working with an Agent

Open **Settings → Asset Track → Agent workflows → Get skills** or see the [Agent skills directory](docs/product/skills/README.md). The three skills cover preparing monthly statements, checking and importing them into the local ledger, and reviewing categories and matching rules. Preparing files is read-only; authorize any ledger changes separately. Asset Track does not run an AI service.

## Data and privacy

Your financial data stays in the folder you choose inside your vault. Asset Track does not
require an account or track financial behavior. Classification runs locally. You initiate backups and restores, and disabling or uninstalling the plugin does not delete your database or backups.

### About the direct filesystem access warning

Obsidian may show a **Direct Filesystem Access** warning because Asset Track uses desktop
SQLite and local file operations. This access is used to create and open the SQLite database,
keep SQLite sidecar files safe, create protection snapshots before migrations or restores,
and export or restore complete backups.

The warning describes the capability class, not hidden behavior. Asset Track does not use it
to scan your vault or system. The normal database path is always the data directory you choose
inside the current vault: `<dataDirectory>/accounting_system.db`, with automatic protection
snapshots under `<dataDirectory>/backups/`. Files outside that directory are touched only when
you explicitly choose a backup export destination or restoration file.

## Compatibility

- Desktop Obsidian only: macOS, Windows, and Linux.
- Requires Obsidian 1.13.0 or later. Update to the latest available desktop release before installing or updating.
- The plugin does not require Python, a separate Node.js installation, or a sidecar.

## Read more

- [Upgrade and rollback guide](docs/product/upgrade-3.md)
- [UX atlas](docs/product/ux/README.md) (Chinese)
- [Quick start and monthly workflow](docs/product/user-guide.md) (Chinese)
- [Agent skills: preparing statements, importing, and maintaining rules](docs/product/skills/README.md) (Chinese)

For design, development, and releases, see the [technical documentation](docs/technical/README.md).
