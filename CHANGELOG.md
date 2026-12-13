# Changelog

## 3.0.0

### English

- Import one standard monthly CSV, XLSX, or XLS statement. Successful imports are saved immediately, keep a copy of the submitted file, and reject duplicate or overlapping entries. Built-in column mapping, draft batch editing, and physical transaction merging have been retired.
- Group and review original entries by project. Apply keyword and amount rules to the current month, or review historical category changes and item, counterparty, and project renames before saving.
- Use the [Agent skills](https://github.com/ApoclyReol/AssetTrack-Obsidian/tree/3.0.0/docs/product/skills) to prepare statements, review and import them, and maintain matching rules. Find the downloads under **Settings → Asset Track → Agent workflows**. Preparing a file does not write to the ledger; imports and rule changes require your approval.
- Use the new monthly and annual reports to review spending calendars, representative projects, and item rankings. Drill down to aligned transaction tables; missing records are not treated as zero spending.
- Manage month-end accounts and loans separately, check repayments and recoveries, and use the simpler currency, backup, restore, and data-directory settings.
- Upgrade directly from 2.3.5 to database schema 19 and backup format 14. The plugin verifies a pre-upgrade snapshot before migration. Review the [upgrade and rollback guide](https://github.com/ApoclyReol/AssetTrack-Obsidian/blob/3.0.0/docs/product/upgrade-3.md) before upgrading.

### 中文

- 每月导入一份标准 CSV、XLSX 或 XLS。成功即入账，可回查提交的文件，并防止重复导入及疑似重叠流水。旧列映射、草稿批量编辑和实际合并流水已停用。
- 按项目展开并核对原始流水。关键词与金额规则可直接应用到本月；历史分类迁移、商品／对方更名及跨月项目更名可先看影响再确认。
- 提供三份 [Agent Skills](https://github.com/ApoclyReol/AssetTrack-Obsidian/tree/3.0.0/docs/product/skills)：整理标准月账单、核对并导入、维护分类与匹配规则。可从「设置 → Asset Track → Agent 协作」获取。整理不入账；导入、保存规则和应用到流水都由你确认。
- 新增月度和年度报告书，包括消费日历、代表项目与商品排行。无记录和零支出分别显示，点击可查看对齐后的逐笔流水。
- 独立维护月末账户和借款，跟踪偿还与收回。设置页简化基础货币、备份、恢复和数据目录的操作。
- 支持由 2.3.5 直接迁移至 schema 19，完整备份格式为 14。确认升级前后请核对快照和常用规则，详见[升级与回退说明](https://github.com/ApoclyReol/AssetTrack-Obsidian/blob/3.0.0/docs/product/upgrade-3.md)。

## 3.0.0-pre.6

- Add a transaction-page action that applies matching rules directly to the selected month, records the operation, and refreshes from saved data; conflicting rows remain unchanged.
- 在流水页增加“应用规则”，按月份直接写入匹配结果并刷新；冲突流水保持原样，未保存修改时禁用操作。

## 3.0.0-pre.5

- Remove the unused transaction batch/merge preview methods from the month service port; retain repository validation for historical operation logs.
- 从月度服务接口和实现中移除已无界面调用的批量编辑、标签和合并预览入口；保留历史操作日志的数据库校验。

## 3.0.0-pre.4

- Remove the unused AI classification service and the retired generic CSV column-mapping parser; retain standard CSV/XLS/XLSX statement import and source archiving.
- 更新当前开发文档，区分 3.0 标准账单导入与旧版字段映射、AI 分类设计。

## 3.0.0-pre.3

- Remove the retired transaction detail/summary editor and bulk-operation dialogs; retain the project ledger and single-row editing.
- Extract fixed-asset editing into its own table component and add focused UI coverage.
- 移除已退役的流水逐笔／汇总编辑器及批量操作弹窗，保留项目流水账本和单笔编辑。
- 固定资产表独立成组件，并补充对应界面覆盖。

## 3.0.0-pre.2

- Remove the retired CSV column-mapping import flow and its saved mapping settings; standard statement import remains unchanged.
- 移除已停用的 CSV 列映射导入流程及其映射设置，保留标准账单导入。

## 3.0.0-pre.1

- 资产账户双栏按月维护，新月份继承账户清单，金额留空。
- 现金与理财账户卡片在同一行统一高度，不随账户数量变化。
- 备份与恢复并入数据库存储，移除 AI 分类设置。保存成功统一使用气泡通知。

## 3.0.0-pre.0

- 预发布基线。标准账单导入、关键词规则和项目逐笔溯源，借款流水随账单导入。
- 重整月度和年度分析，消费与收入分开，固定资产提供摘要和台账入口。统一记录页的保存提示。
- 从 2.3.5 直接升级，先验证本地保护备份；提供[升级说明](docs/product/upgrade-3.md)和[Agent Skill](docs/product/skills/asset-track-ledger/SKILL.md)。

- Pre-release baseline for standardized statement imports, keyword rules, project drill-down, and redesigned analytics. Direct upgrades from 2.3.5 use a verified protection snapshot.

## 2.4.4

- Equalize and center the matching rule buttons, and reduce the search placeholder size.
- 匹配规则按钮统一为两字、等宽居中，缩小搜索占位文字。

## 2.4.3

### English

- Display whole-name keyword rules under the matching project when their transaction type and category agree.
- Clarify keyword examples in a hover hint in the rule editor.

### 中文

- 项目全名、收支类型及分类一致时，将同名关键词规则一并展示在项目子表中。
- 新建和编辑规则时，悬浮在问号上即可查看关键词的分项示例。

## 2.4.2

### English

- Use aligned summary and detail tables for matching rules. Rules without a project appear individually under their keywords.
- Add the Category definitions heading to Category design.

### 中文

- 匹配规则改用与流水一致的子母表，未设置项目的规则按关键词逐条显示。
- 分类设计页补上「分类定义」标题。

## 2.4.1

### English

- Use the project column in keyword conditions, or fill an uncategorized entry from a project with one eligible category.
- Browse matching rules by project, inspect category conflicts, and add rules with the project prefilled.
- Show the fixed-asset explanation and relevant save status in its header.

### 中文

- 项目列可作为关键词条件。具体规则未命中时，可用项目关联的唯一分类补齐。
- 匹配规则按项目分组，可查看分类冲突，也可在组内新建规则并带入项目名。
- 固定资产标题旁显示资产说明和相关保存状态。

## 2.4.0

### English

- Import a standard monthly statement using a built-in example and compatible column names. Optional columns include category, tags, and project. The original file stays available from imported transactions.
- Edit keyword rules in two columns. Use AND, OR and AND NOT, optionally limit the rule by an exact amount or a range, and preview matching entries from the current month.
- Group entries by project, falling back to the item name. Edit fields in place and use the row actions to edit tags, delete, or manage matching rules. Configuration opens to Category design.
- Import or enter loans in the same ledger. Record full or partial repayments and recoveries, and switch between open loans and settlement history. View investment gains for the whole portfolio.
- Updating from 2.3.5 or the schema 16 preview creates a local protection backup before migrating the ledger to schema 17.

### 中文

- 导入前可查看和下载标准账单示例。兼容常见列名，支持分类、空格分隔的标签和项目列，可回查原账单。
- 双列规则面板支持 AND、OR、AND NOT 和字段限定，可选金额单值或区间，并预览本月命中。
- 流水优先按项目名汇总，项目为空时按商品名汇总。展开后可行内编辑，单笔操作为标签、删除和规则。配置页默认打开分类设计。
- 借款台账支持账单导入和手工新增，可记录部分或全部偿还与收回。默认展示未结项，可切换查看结清记录。理财按组合计算月收益。
- 从 2.3.5 或 schema 16 试用版升级时，先生成本地保护备份，再迁入 schema 17。

## 2.3.5

### English

- Choose the month to create, including skipped and historical months. Rolling analysis uses the latest twelve months with data.
- Create matching rules in one dialog from transactions or Configuration. Match conditions and results appear side by side, amount and rewrite settings stay visible, and concise conflict notices identify existing rules. Apply rules directly to the current draft or selected transactions.
- Organize transaction actions into View, Classification and Edit groups. Edit item and counterparty together, manage tag additions and removals in one dialog, and undo draft changes. Select all beside the selection count, while keeping row-level tag editing available.
- Merge summary groups with one option to keep tagged transactions. Turning it off includes tagged transactions and removes tags from merged results. Categories are handled separately, and confirmation updates the draft.
- Manage categories, attribute definitions and tag definitions on one Category design page. Show category deletion directly and give category descriptions more space.
- Align annual and monthly tag, attribute and category analysis. Compact category buttons show amounts and percentages and open the related transactions. Simplify annual panels and reorder savings, history and fixed assets.
- Fix empty hover hints, help-icon alignment, transaction status clutter, summary amount signs, cancel behavior and layout shifts when selecting transactions.

Updating from 2.2.0 does not require a ledger upgrade. Transaction edits and merges take effect in the draft first. Save transactions to persist them.

### 中文

- 创建月份支持自主选月、跳月和补历史月，滚动分析采用最近十二个有数据的月份。
- 流水页和配置页统一使用新建规则窗口，左右展示匹配条件和处理结果，金额与重写设置直接可见，精简冲突提示并指明已有规则。规则直接应用于当前草稿或选中流水。
- 流水操作划分为视图、分类、编辑三组。商品与交易对手可集中修改，标签在同窗添加或移除，草稿修改支持撤回。全选与选择数量同行，保留每行标签编辑入口。
- 合并汇总组仅保留“保留带标签项”选项。取消后带标签项也参与合并，合并结果去除标签。不同分类分别处理，确认后进入草稿。
- 分类、属性定义和标签定义在同一“分类设计”页面管理，直接展示分类删除入口，为分类说明增加空间。
- 统一年度与月度的标签、属性、分类分析。分类按钮同时展示金额与占比，点击查看相关流水。精简年度面板，调整储蓄率、全历史趋势与固定资产顺序。
- 修复空悬浮提示、帮助图标对齐、冗余流水状态、汇总金额符号、取消操作及选择流水时的布局跳变。

从 2.2.0 更新无需升级账本。流水编辑与合并先进入草稿，点击“保存流水”后生效。

## 2.2.0

### English

- **Batch editing and undo:** Preview field changes in the same dialog, select multiple tags to add or remove, and undo up to ten unsaved transaction operations.
- **Category management:** Separate attribute editing from historical migration. Before deleting a referenced category, transfer its transactions and rules to another category of the same type, with an automatic protection backup.
- **Clearer dialogs:** Protect unsaved input, keep actions visible, simplify merge previews, and separate historical name, category, and rule tasks.
- **Fixes:** Improve action-column spacing, disabled-button explanations, dialog closing, historical rule empty states, and loading-error feedback.

Updating from 2.1.0 does not require a ledger upgrade. Undo applies only to unsaved drafts; saving, reloading, or ordinary cell edits clear the undo history.

### 中文

- **批量编辑与撤回：** 字段修改在同一窗口预览，标签支持多选添加或移除；未保存的流水操作最多可以撤回十步。
- **分类管理：** 属性编辑与历史迁移拆开。删除被引用的分类前，可将流水和规则一并转移到同类型分类，操作前自动创建保护备份。
- **弹窗整理：** 保护未提交输入，保持操作按钮可见，精简合并预览；历史名称、分类和规则按任务分别处理。
- **问题修复：** 改善操作列空间、禁用按钮说明、弹窗关闭、历史规则空状态和加载失败反馈。

从 2.1.0 更新无需升级账本。撤回仅适用于未保存草稿；保存、重载或普通单元格编辑后，撤回记录会清空。

## 2.1.0

### English

Compared with 2.0.0:

- **Transaction merging:** Merge recurring items directly from item or counterparty summaries. Preview first, keep categories and complete tag sets separate, and opt tagged transactions in when needed. Confirmation updates the draft; saving replaces the original records.
- **Amount rules:** Identify transactions by an exact amount, comparisons or ranges, with independently inclusive or exclusive endpoints. Combine amounts with item or counterparty conditions to distinguish different purchases on the same platform.
- **Fixes and improvements:** Identify conflicting rules while editing, simplify rule filters and header sorting, clarify blank rewrite behavior, remove the empty category editor section, and improve merge previews and backup validation.

After updating, open Asset Track and choose **Back up and upgrade** when prompted. The plugin creates a local protection backup and upgrades your existing ledger automatically. Existing data is preserved; choosing **Later** leaves it unchanged.

Minimum Obsidian version: 1.13.0. Use the latest 1.13.x desktop version before updating.

### 中文

相对 v2.0.0，本次更新包括：

- **流水合并：** 在商品或交易对手汇总中，将重复项目实际合并。先预览，按分类和完整标签组合分别处理，有标签流水可主动选择参与。确认后进入草稿，保存时替换原逐笔记录。
- **金额规则：** 支持精确金额、低于／不超过、高于／至少及区间，可独立设置是否包含端点。与商品或交易对手条件组合，区分同一平台上的不同消费。
- **问题修复与体验优化：** 编辑规则时指出具体冲突，精简筛选与表头排序，明确重写留空行为，移除分类编辑空区域，改善合并预览和备份校验。

更新后直接打开 Asset Track，在提示中选择 **备份并升级**。插件先创建本地保护备份，再自动升级现有账本，已有数据保留；选择 **稍后** 不会修改数据库。

最低支持 Obsidian 1.13.0，更新前请使用当前最新的 1.13.x 桌面版。

## 2.0.0

### 中文更新

- 新增“分类属性”和“流水标签”：属性用于描述分类，标签用于给出账/入账流水添加跨分类标记；支持单条和批量编辑。
- 分类、分析、规则、数据健康和商品总览页面重新整理，已有标签会在编辑时自动带出，分类名称、说明、收支和颜色可直接修改。
- 加强草稿、规则、备份和恢复保护，修复手工修改后应用规则时的匹配和 revision 问题，并简化移除确认提示。
- 导入字段未完成时会明确提示并阻止预览；表格操作列、配置保存和迁移提示进一步优化。

### 升级提示

- 本版本使用 schema 12。已有 schema 9/10/11 数据库，首次载入时可能需要升级。
- 插件会先检测并显示迁移影响，不会静默修改数据库。请在“设置 → Asset Track”选择“保留并迁移”或“清除并迁移”；确认后才创建保护备份并执行升级，取消不会修改原文件。
- 最低支持 Obsidian 1.13.0。

### English updates

- Added category attributes and transaction tags, with single-item and bulk editing for outgoing and incoming transactions.
- Refined categories, analysis, rules, data health, and item overview. Existing tags are loaded when editing; category name, description, type, and color can be edited directly.
- Strengthened draft, rule, backup, and restore protection; fixed rule matching and revision handling after manual edits; simplified removal confirmations.
- Incomplete import mappings now explain what is missing and keep preview disabled. Table alignment, configuration saves, and migration prompts were refined.

### Upgrade notice

- This release uses schema 12. Existing schema 9/10/11 databases may require an upgrade on first load.
- The plugin detects legacy databases and waits for confirmation; it does not silently modify them. In “Settings → Asset Track”, choose “Preserve and migrate” or “Clear and migrate”. A protection backup is created only after confirmation; canceling leaves the original file unchanged.
- Minimum Obsidian version: 1.13.0.

### Compatibility and validation

- Backup format 9 contains the schema 12 taxonomy tables; the standard release contains only `main.js`, `manifest.json`, and `styles.css`.
- Automated validation passed: typecheck, lint, 37 Vitest files / 314 tests, 50,000-transaction performance baseline, production build, release check, standard bundle smoke, and `git diff --check`.

## 1.9.1

### 中文更新

- 修复设置完整保存、失败回滚、运行中分析阈值同步和数据目录迁移边界。
- 补充 bundle 冒烟门禁、类型约束、回归测试和编辑器边界整理。
- 补记 v1.9.0 真实 Obsidian 验收记录。

### English updates

- Fixed settings persistence and rollback, live analysis threshold sync, and data-directory migration boundaries.
- Added bundle smoke gates, tighter types, regression coverage, and editor boundary cleanup.
- Recorded the completed v1.9.0 real Obsidian acceptance.

## 1.9.0

### 中文更新

- 导入：流程拆分为文件读取、确认映射和检查预览，增加表头、工作表、过滤原因和分类处理提示；分类不再在导入阶段报警告。
- 流水与工作台：合并状态提示，简化警告和汇总视图，并补充原始账单行回溯、月份切换和对账差额说明。
- 规则与保存：规则确认后直接进入草稿；映射保存失败不回滚已加入的流水，只提示保存结果，并补齐英文回退。

### English updates

- Import: split bill import into file reading, mapping, and preview, with clearer header, worksheet, filtering, and category guidance; categories no longer produce import-stage warnings.
- Transactions and workspace: consolidated status feedback, simplified warnings and summary views, and improved raw-row tracing, month navigation, and reconciliation explanations.
- Rules and persistence: rules enter the draft directly after confirmation; mapping failures keep the draft and report the result, with English fallbacks added for the new UI.

### Compatibility and validation

- No schema, backup-format, database-path, or settings migration is introduced. Minimum Obsidian version remains 1.13.0.
- The release remains desktop-only and uses the standard `main.js`, `manifest.json`, and `styles.css` assets.
- Final automated checks and real Obsidian smoke results are recorded in [Release v1.9.0](docs/technical/logs/release-v1.9.0.md).

## 1.8.1

### 中文更新

- 修复部分账单使用 `8/31/26 9:23` 这类两位年份日期时，交易成功但因日期无法识别而被过滤的问题。
- 日期解析支持多种格式，并允许同一份账单混用不同格式，包括：`YYYY-MM-DD`、`M/D/YYYY`、`M/D/YY`、中文年月日、`YYYYMMDD`、Excel 日期序列和带时间的日期值。

### 规则管理面板加强

- 规则列表新增搜索、收支、状态、作用域和分类筛选，常用筛选直接显示。
- 支持按状态、最近使用、流水数、分类、匹配范围和编号排序，也支持按状态、收支、作用域和分类分组。

### English updates

- Fixed valid transactions being filtered when a bill used a short-year date such as `8/31/26 9:23`.
- Date parsing supports multiple formats and allows mixed formats within the same bill, including `YYYY-MM-DD`, `M/D/YYYY`, `M/D/YY`, Chinese date notation, `YYYYMMDD`, Excel serial dates, and date-time values.

### Rule management panel improvements

- The rule list now adds search, transaction type, status, scope, and category filters, with common filters shown directly.
- Rules can be sorted by status, latest use, transaction count, category, match scope, and ID, and grouped by status, transaction type, scope, and category.

### Compatibility and validation

- No schema, backup-format, database-path, or settings migration is introduced. Minimum Obsidian version remains 1.13.0.
- The release remains desktop-only and uses the standard `main.js`, `manifest.json`, and `styles.css` assets.

## 1.7.1

### 中文更新

- 修复账单导入后错误弹出流水操作预览、导入草稿保存时报“流水预览已失效”，以及月份、子页面或草稿切换后异步结果写入旧草稿的问题。
- 生成导入预览时增加被忽略/被过滤条目的明细，帮助确认是否漏掉流水；导入确认只进入当前草稿，不自动触发流水操作预览。
- 规则匹配继续按组合 > 商品 > 交易对手的固定优先级执行；重写字段后再次命中时，同级别没有分类冲突即可继续命中，不再把同分类重写链误判为阻塞错误。
- 修复首次应用规则把“仅显示分类名称”的流水误判为已有分类的问题；规则保存、流水操作预览和月份保存之间的 revision 关系重新校验，避免旧预览阻止后续保存。
- 流水警告按阻塞性和字段优先级排序，最多显示 10 条并提示省略数量；警告只显示在流水子页面，真正阻塞保存的错误优先可见。
- 修复保存后的 canonical 草稿、多个编辑窗口缓存、备份恢复竞争、schema 迁移中的多理财账户歧义、AI 分类结果映射和历史分析归一化问题。
- 优化商品总览日期控件布局，修复日期文字与日历图标重叠；商品名称大小写和空格差异不再造成重复或误报。

### English updates

- Fixed the post-import operation-preview popup, the “transaction preview expired” error when saving an imported draft, and stale async results writing into an older month, subpage, or draft.
- Import previews now show ignored and filtered rows so users can check for missing transactions. Import confirmation only enters the current draft and does not start a transaction-operation preview.
- Rule matching keeps the fixed combination > item > counterparty priority. A rewritten field may match again when the same-level result has no category conflict; same-category rewrite chains are no longer treated as blocking errors.
- Fixed the first rule application reporting existing categories when rows only had display labels; revision checks between rule saves, operation previews, and month saves now prevent stale previews from blocking valid saves.
- Transaction issues are sorted by blocking severity and field priority, capped at 10 visible entries with an omitted-count hint, and shown only on the Transactions subpage so blocking save errors remain prominent.
- Fixed canonical draft rebuilding, multi-editor cache invalidation, restore/write races, ambiguous multi-investment-account migration, AI result mapping, and normalized historical analysis.
- Improved the Item overview date-control layout so the date text no longer overlaps the calendar icon; case and whitespace differences no longer create duplicate or false product findings.

### Compatibility and validation

- No schema, backup-format, database-path, or settings migration is introduced. Minimum Obsidian version remains 1.13.0.
- Validated with typecheck, lint, 39 Vitest files / 218 tests, the SQLite performance test, production build, release check, and the standard plugin smoke test.

## 1.7.0

### 中文更新

- 规则升级为“仅商品 / 仅交易对手 / 交易对手 + 商品”三种精确匹配范围，固定按组合规则、商品规则、交易对手规则优先匹配；重复条件、无效分类和重写链会在保存前阻止。
- 账单导入、应用规则、批量修改、收入/代付转换和历史回写统一先生成影响预览，确认后进入草稿，保存时复核月份 revision、规则 revision、前置值和最终流水。
- 流水页增加出账、入账、理财 Tab，以及逐项、按商品汇总、按交易对手汇总三种视图；支持稳定流水选择、保护范围、批量编辑和汇总组操作，操作审计保存在本地但不再显示独立按钮。
- 新增本地操作日志，记录来源、业务范围、选择范围、成功/跳过/失败数量、前后字段、规则编号和 AI 批次结果；历史统计只读取已保存月份。
- 支出与代付支持可追溯的类型转换并保留分类；当前阶段不建立代付与支出的多对多关系，也不计算个人承担额。
- 分类定义增加描述字段；数据健康直接展示商品-分类冲突；商品总览支持商品/交易对手历史汇总、筛选、编辑和规则创建。
- 新增可选 AI 分类建议：API Key 使用 Obsidian SecretStorage，只发送选中的可分类流水，结果按已分类、未分类、待确认和失败分组，支持重试，不自动生成永久规则。
- 加仓和提现可以绑定具体理财账户；月度分析按账户展示本金、本月资金流、市值、流动资金、仓位、收益率和上月对比。
- 表格列宽、复选框、下拉框和规则最近月份展示进一步统一；固定资产、分类定义和匹配规则表的主要字段更易编辑。
- 数据库升级至 schema 10，增加理财流水账户字段；schema 9 首次打开会先创建保护备份并执行可回滚的 9→10 迁移。

### English updates

- Matching rules now support three exact scopes: item only, counterparty only, and counterparty + item. Fixed priority is combination, item, then counterparty; duplicate conditions, invalid categories, and rewrite chains are blocked before saving.
- Imports, rule application, bulk edits, income/daifu conversion, and historical backfills now produce impact previews, enter the draft only after confirmation, and revalidate month revisions, rule revisions, before-values, and final rows at save time.
- The Transactions page now provides Outgoing, Incoming, and Investment tabs with individual, item-summary, and counterparty-summary views; stable row selection, protected rows, bulk edits, group rule creation, and operation history are supported.
- Added local operation logs for source, business scope, selection, success/skipped/failed counts, before/after fields, rule IDs, and AI batch results. Historical reports read saved months only.
- Income and daifu support auditable type conversion. The current release does not add many-to-many daifu/expense links or personal-share calculations.
- Category definitions now include descriptions. Data health opens item-category conflict results directly; Item overview supports historical item/counterparty summaries, filters, edits, and rule creation.
- Added optional AI classification suggestions using Obsidian SecretStorage for the API key. Only selected classifiable rows are sent; results are grouped by classified, unclassified, needs review, and error, with retry support and no automatic permanent rules.
- Investment deposits and withdrawals can now be assigned to investment accounts. Monthly analysis shows account-level principal, monthly flows, market value, liquid funds, position, return, and previous-month comparison.
- Table proportions, checkboxes, selects, and latest-month rule reporting are further standardized; key fields in fixed assets, category definitions, and matching rules are easier to edit.
- Database schema 10 adds investment-account links for investment flows. Opening schema 9 creates a protection backup before the rollback-safe 9→10 migration.

## 1.6.0

### 中文更新

- 重整主导航为“分析 / 记录 / 配置”，并将资产账户、流水、借款、固定资产拆分为独立页面。
- 各记录区块支持独立保存、放弃并重载；切换页面、月份或编辑范围时，会提示处理未保存修改。
- 数据健康直接展示商品-分类冲突处理表；商品总览支持筛选、搜索、创建规则、编辑商品和编辑分类。
- 匹配规则改为仅按收支类型和商品匹配；交易对方仍保留在流水和历史详情中，但不参与规则匹配。
- 年度分析补充年末总资产、净资产、现金、借款和当年出现过的固定资产；月度分析以总资产展示资产变化，年度与月度储蓄率及对账状态口径保持一致。
- 统一表格、输入框、下拉框和复选框的布局与样式，压缩页面顶部操作区，并在新增行后自动滚动到编辑位置。
- 补充重复规则、未来借款限制及数据健康、商品和分类编辑相关的中英文提示。

### English updates

- Reorganized the primary navigation into Analysis, Records, and Configuration, with separate pages for Accounts, Transactions, Debts, and Fixed assets.
- Each record section now supports independent save or discard-and-reload actions, with unsaved-change confirmation when switching pages, months, or editing scopes.
- Data health now opens the item-category conflict table directly. Item overview supports filtering, search, rule creation, item editing, and category editing.
- Matching rules now use only transaction type and item. Counterparty remains available in transactions and history details, but does not participate in rule matching.
- Annual analysis now shows year-end total assets, net assets, cash, debt, and fixed assets recorded during the year. Monthly analysis uses total assets for asset changes, while annual and monthly savings and reconciliation wording remain aligned.
- Standardized the layout and styling of tables, inputs, selects, and checkboxes, compacted the page action area, and auto-scrolls to newly added rows for editing.
- Added user-facing mappings for duplicate-rule validation, future-debt restrictions, and data-health, item-editing, and category-editing messages.

## 1.5.0

### 中文更新

- 借款管理整合到月流水页：上月未还借款会自动继承，用户在对应月份新增借款或勾选“本月还清”，底层仍写入全局借款事实表。
- 借款变化进入月流水顶部对账差额的实时计算，新增、还清或修改当月借款金额后不必等保存即可看到差额变化。
- 关闭未来月份已还清借款的历史月份修改入口；若历史月份修改会覆盖未来还清事实，界面和 Repository 都会拒绝。
- 代付、加仓、提现不再显示分类列、分类选择或“无需分类”占位；保存时继续拒绝特殊类型携带分类。
- 按商品汇总移除“最近日期”列，优化商品、分类等列宽，并支持按收支和分类排序。
- 保持 Obsidian 1.13.0+、SQLite schema 9、数据库路径、备份格式和既有 `data.json` 兼容字段不变。

### English updates

- Debt management is now part of the monthly transaction page. Unpaid debts carry forward automatically, and users add or mark debts as paid in the relevant month while the global debt fact table remains the source of truth.
- Debt changes now feed the live reconciliation difference in the monthly editor. Adding, repaying, or changing same-month debt amounts updates the difference before saving.
- Historical months cannot overwrite a debt that has already been paid in a future month; both the UI and Repository reject that boundary.
- Proxy payment, investment deposit, and investment withdrawal rows no longer show category columns, category selectors, or “no category required” placeholders.
- Item summary removes the Latest date column, improves item/category column proportions, and supports sorting by type and category.
- Obsidian 1.13.0+, SQLite schema 9, database paths, backup formats, and compatible `data.json` fields remain unchanged.

## 1.4.1

### 中文更新

- 优化规则匹配和历史规则分析查询，减少重复扫描，在大数据量下提升商品总览和规则工作台响应速度。
- 优化生产构建配置，减少 `main.js` 体积并改善插件加载效率；本次版本主要是性能优化和开发维护更新。
- 拆分分析页、编辑器表格、规则历史弹窗和 Repository 辅助职责，降低后续维护和迭代成本。
- 保持 Obsidian 1.13.0+、schema 9、数据库路径、`data.json` 兼容字段和备份格式不变。

### English updates

- Optimized rule matching and historical rule-analysis queries to avoid repeated scans and improve Item overview and Rules workspace responsiveness on larger datasets.
- Improved the production build configuration to reduce `main.js` size and improve plugin loading efficiency. This release is primarily a performance and development-maintenance update.
- Split the analysis pages, editor tables, rule-history modals, and Repository helpers into clearer maintenance boundaries.
- Obsidian 1.13.0+, schema 9, database paths, compatible `data.json` fields, and backup formats remain unchanged.

## 1.4.0

### 中文更新

- 最低兼容 Obsidian 版本提升至 1.13.0；安装或更新前请先升级到当前最新的 1.13.x 桌面版。
- 设置页改用 Obsidian 1.13 `getSettingDefinitions()`，数据目录使用原生文件夹控件，
  备份恢复和账户管理使用独立设置页；移除已弃用的 `PluginSettingTab.display()`。
- 移除插件对 `getAllLoadedFiles()`、`getFiles()` 和 `getMarkdownFiles()` 的调用，避免主动
  获取 Vault 中的全部文件路径。
- 分类定义仅保留历史流水数；商品冲突处理表移除交易对方数、月份数和金额字段，完整统计移至分析页“商品总览”。
- 商品总览移除健康状态和所属规则列，保留分类、交易统计和金额统计。
- 规则页移除 revision 技术信息和 SQLite 实现说明，统一分类、规则和商品历史表头样式。
- 流水编辑器优化创建月份顺序和提示；空的未编辑月份删除时不再重复确认，行号支持排序，操作列补齐表头。
- 分类定义操作按钮统一为满宽按钮，并收窄大额、颜色和流水数列；商品总览统一背景、对齐和金额显示。
- 所有表格采用固定资产摘要的响应式行为，内容自动换行并仅保留纵向滚动，避免不必要的横向滚动。
- 保持 schema 9、数据库路径、`data.json` 兼容字段和备份格式不变。

### English updates

- The minimum supported Obsidian version is now 1.13.0. Update to the latest available 1.13.x desktop release before installing or updating.
- Settings now use Obsidian 1.13 `getSettingDefinitions()` with the native folder control; backup and account management use dedicated settings pages, and the deprecated `PluginSettingTab.display()` entry point has been removed.
- The plugin no longer calls `getAllLoadedFiles()`, `getFiles()`, or `getMarkdownFiles()`, so it does not proactively enumerate every path in the Vault.
- Category definitions now keep only the historical transaction count; conflict handling no longer shows counterparty, month, or amount metrics, which are available in the new Item overview analysis tab.
- Item overview no longer includes Health or Matching rule columns; it focuses on category, transaction, and amount statistics.
- The Rules workspace removes revision and SQLite implementation details and applies consistent table-header styling across category, rule, and item-history tables.
- The transaction editor improves month creation order and messaging; deleting an unedited empty month no longer asks for repeated confirmation, row numbers are sortable, and operation headers are visible.
- Category action buttons now use the shared full-width action style, compact columns are used for large-expense flag, color, and transaction count, and Item overview aligns backgrounds, amounts, counts, and dates consistently.
- All tables follow the Fixed asset summary responsive behavior with wrapping and vertical scrolling only, avoiding unnecessary horizontal scrolling.
- SQLite schema, database paths, compatible `data.json` fields, and backup formats remain unchanged.

## 1.3.0

- 规则工作台增加商品/分类冲突与规则冲突双视图；规则冲突按重复、同条件不同分类和条件重叠分组展示，后台层级不暴露给用户。
- 商品回溯支持按收支、分类和商品搜索动态选择多个商品组并统一名称；分类迁移和商品统一均使用预览、revision 校验与 SQLite 单事务写入。
- 规则审计和实际覆盖范围分开显示；精确规则只覆盖部分交易对方时标记为“部分覆盖”，未覆盖流水仍可生成规则建议。
- 分类删除改为弹窗说明历史流水或规则引用；分类定义不再显示商品冲突字段，推荐规则排除历史/规则冲突候选。
- 规则工作台移除整体保存，分类和匹配规则分别保存并分别报告结果；推荐规则并入健康摘要中的无规则商品面板，创建确认后直接保存并刷新冲突统计。
- 商品统一支持按“分类 + 商品”或“商品”多选聚合；商品/分类回溯写入后恢复当前筛选并刷新冲突统计表。
- 账单导入允许缺少日期或保留空日期，统一默认到当前月份 1 日；空状态可选择导入，安全警告流水可以先保存，真正无效的日期、金额和收支值仍被拦截。
- 统一限制 Modal 和普通表格的最小宽度，长文本自动换行，避免商品、回溯、导入和规则表在窄窗口产生不必要的横向滚动；统一表头、正文小字号和上下居中规则。
- 流水编辑页顶部增加实时对账差额、收入和净支出摘要，月份选择器统一右对齐；对账状态改为“多消费少收入”和“少收入多支出”。
- 关闭有未保存内容的编辑视图时，取消放弃会在同一插件会话中重新打开并恢复月流水、借款、分类或规则草稿；外部 revision 变化仍会阻止旧草稿覆盖。
- 创建新月份的限制不再作为常驻提示文字显示；点击创建按钮后才提示具体原因。
- 加强英文界面的领域错误和导入错误翻译，避免未映射的中文系统错误泄漏到英文界面；移除未使用的弃用路径别名，并修复开发依赖审计中的高危锁定版本。
- 不可排序表头改用静态文本语义，不再伪装成禁用按钮；操作列继续保留隐藏的无障碍名称。
- 保持 schema 9、数据库和备份格式兼容；构建仍只生成 `build/main.js`、`build/manifest.json` 和 `build/styles.css`。

## 1.2.0

- 设置新增基础货币、标准/会计金额格式、平账容差和大额支出阈值，所有界面金额统一通过 `Intl.NumberFormat` 显示。
- 资产分析并列提供资金投入资产与市场净资产；对账继续使用本金口径，财富趋势使用市值与理财账户现金。
- 年度分析新增最近 12 个有数据月份的只读周期消费面板，按商品汇总周期分类支出。
- 月度草稿改为 reducer 动作标记 dirty，增加 React Error Boundary，并移除账单导入的 Data URL/Base64 中间副本。
- 保持 SQLite schema 9、数据库路径、备份格式和中文业务枚举不变。

## 1.1.0

- 同步 Community Plugins 审核通过状态，社区目录改为首选安装方式，手动三文件
  安装保留为备用方式；路线图转为发布后质量与功能演进。
- `release:check` 自动核对由 lockfile 和生产构建生成的第三方依赖版本、许可证、
  插件版本与 `main.js` 实际大小。
- 界面自动跟随应用语言：中文环境显示中文，其他语言回退英文；设置、编辑器、分析、
  账单导入、弹窗、系统文件选择器、提示和无障碍文本均接入统一语言层。
- 内置业务枚举提供英文显示标签，但 schema 9、数据库原值和用户创建的账户、分类、
  交易对方、商品及流水内容保持不变。
- README 完善英文说明，并新增独立 `README.zh-CN.md` 中文版本，覆盖安装、使用、
  语言、数据、备份、隐私和开发说明。

## 1.0.5

- 修正 Community Plugins 要求的英文 manifest 描述及结尾标点。
- README 改为英文优先并补齐安装、开始使用、权限与数据边界说明，同时保留中文
  快速说明。
- 移除未使用的程序化剪贴板访问；生产 React 运行时调整为 18.3.1，消除 bundle
  中被审核器判定为动态脚本注入的代码。
- 新增 tag 驱动的 GitHub Release 工作流，只发布标准三文件并生成 artifact
  attestations；发布校验增加 manifest、README 和生产 bundle 审核门禁。

## 1.0.4

- 修复异常设置、非法 Vault 相对路径和损坏 schema 9 数据库未能被完整拦截的问题；
  数据库恢复继续遵守校验后替换和失败不覆盖边界。
- 修复账单导入准备失败后草稿已被部分修改、重试可能重复追加的问题，并限制单个
  导入文件为 20 MiB。
- 修复弹出窗口中的事件归属、重复订阅和插件卸载问题；确认窗口改用 Obsidian
  Modal，并补齐 CSV 映射窗口的键盘与辅助功能行为。
- 修复大流水表全部渲染及分块编号重复扫描导致的卡顿。
- 修复主题颜色、焦点状态和窄窗口布局兼容问题，保持收入红、支出绿语义。
- 修复安装替换失败可能丢失旧插件的问题；严格 lint 达到零 warning，并补充
  三平台静态构建验证。

## 1.0.3

- 显著增强普通、主操作、选中和危险按钮的 hover 对比度、强调色外环、阴影、
  上浮与轻微放大反馈。
- 可点击按钮强制显示手型指针，禁用按钮显示禁用指针；按下时增加回落反馈。
- 增加键盘 `focus-visible` 轮廓，并在减少动态效果偏好下取消 hover 位移。

## 1.0.2

- 添加根目录 MIT License、package 许可证元数据和直接生产依赖许可证声明。
- 安全文档与数据目录、保护快照、手动 ZIP、本地导入、诊断和卸载行为保持一致。
- README 增加五步快速开始、账单格式、兼容要求、数据保留和备份责任说明。
- 增加 ESLint、Obsidian 规则、GitHub Actions 与版本、三文件、bundle 大小及
  SheetJS integrity 发布校验。
- 社区发布流程更新为 1.0.2，并把三平台真实 Obsidian smoke 保持为未完成硬门槛。
- 增强按钮 hover 的边框、背景、阴影和轻微位移反馈；可点击按钮使用指针光标，
  禁用按钮使用禁用光标并支持减少动态效果偏好。

## 1.0.1

- 插件启动只加载设置和注册界面，数据库仅在显式创建、载入或打开已配置
  ItemView 时初始化。
- 设置改为“Asset-track 数据目录”；数据库直接保存为
  `<数据目录>/accounting_system.db`，不再套用 `data/`。
- 新增未配置、初始化、就绪和错误状态；未就绪 ItemView 显示设置引导。
- 目录输入只读检查，创建、载入、迁移和切换均为显式操作。
- 切换及恢复前的保护快照统一写入当前数据目录的 `backups/`。
- 设置页将备份恢复和“打开数据目录”合并到数据库存储区域，移除数据库重开、
  复制诊断和重复路径说明。

## 1.0.0

- 流水按类型分块编号，新建流水不再默认选择分类，并完整展开编辑表。
- 账单导入增加 XLSX/XLS、交易对方和文件内动态交易状态选择。
- 交易与规则增加交易对方，规则可组合交易对方和商品精确匹配。
- 月度分析增加理财环比，分类对比排除大额分类，异常变化增加阈值。
- 分类对比将增减额与上月/本月金额并入单图；异常表改为自动换行的三列表。
- 对账差额绝对值小于 100 元标记为平账。
- 设置页隐藏内部 schema 和备份格式术语。
- 完成旧私有数据离线过渡，开发目录删除一次性迁移工具、Python 缓存、
  虚拟环境、旧 sidecar 构建和本地数据库副本。
