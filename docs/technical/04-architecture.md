# 04 架构

> 文档角色：开发与维护。本文说明运行链、数据路径、生命周期和写入边界；用户无需阅读
> 这些实现细节。

> 当前版本边界：本文保留 schema 10–13 的迁移背景；当前实现为 schema 18 / 备份格式 13。
> 3.0 升级及运行细节以[升级说明](../product/upgrade-3.md)、源码和当前发行记录为准。

## 国际化边界

`src/i18n.ts` 是界面语言的唯一入口，通过 Obsidian `getLanguage()` 把 `zh-*`
映射为 `zh-CN`，其他语言映射为英文。React 界面、Setting API、Modal、Notice
和 Electron 原生文件选择器共享该入口。

国际化只存在于展示层。Repository、Service、schema 18、标准账单解析和财务计算继续
使用既有规范值；中文业务枚举在展示时映射为英文标签，提交时仍写入原规范值。
结构化错误不再依赖中文原文反向匹配英文；跨层错误统一使用
`AssetTrackError { code, status, params, cause }`，由 `i18n.ts` 根据错误码和参数渲染。
普通按钮、标题和业务标签仍使用双参数 `t()`。

## 当前运行链

```mermaid
flowchart LR
    A["Obsidian ItemView"] --> B["React + Recharts"]
    B --> C["AssetTrackService"]
    C --> D["TypeScript Repository"]
    D --> E["node:sqlite"]
    E --> F["SQLite schema 18"]
```

| 层 | 当前职责 |
|---|---|
| Obsidian 插件 | View、Ribbon、设置、文件夹选择和生命周期 |
| React | 草稿、表格交互、导航保护和实时图表 |
| Service | UI 稳定接口、账单导入、备份恢复和诊断 |
| Repository | 财务计算、校验、revision、事务和 SQL |
| DatabaseManager | 单例连接、WAL、写入队列、快照和关闭 |
| SQLite | 唯一持久化事实 |

## 产品定位对架构的约束

运行链服务的是“月度结算”，不是高频手工记账：用户按标准格式整理账单，导入时完成字段、分类、规则和重复校验，
再由 Repository 在单个 SQLite 事务中写入流水和原始账单文件。手工编辑用于纠错、补漏和特殊交易；不能因为增加快捷录入入口，
就绕过同一套校验、revision 和事务边界。

SQLite 是唯一事实层。界面草稿、分析缓存、Markdown 内容和导出文件都
必须被视为临时状态、配置或查询结果；新增财务对象必须先定义 schema、Repository
canonical rows 和领域计算，再接入 UI。不能把某个平台的账单另存为独立事实表，
也不能在页面组件中复制一套金额或资产计算。

资产对账属于数据质量闭环的一部分。新导入、规则、月末资产和分析功能都应说明它
如何影响覆盖检查、对账差额或结果追溯；只增加图表而不改善事实完整性和解释路径的
功能不应优先于结算链路。

未来的导入批次、数据源、日期覆盖和重复风险元数据，若进入正式实现，必须落在同一
SQLite 事实模型中并由同一 Service/Repository 管理；不得引入云端服务、平台专属
交易表或第二个本地账本。

插件加载时只注册 View、设置、Ribbon 和命令，不创建 Service 或打开数据库。用户
显式创建/载入数据库或打开已配置 ItemView 时才探测 `node:sqlite`。插件卸载和
恢复前关闭连接；目录切换的新库验证与设置提交完成后才关闭旧连接，
不启动子进程、不监听端口、不产生 HTTP 会话。

## 数据路径与运行时

数据库固定解析为：

```text
<Vault>/<dataDirectory>/accounting_system.db
<Vault>/<dataDirectory>/backups/
```

未配置时不创建数据库。运行时要求 Node 22.16 以上且提供 `DatabaseSync` 和
`sqlite.backup`；能力不足时只返回升级提示。最低 Obsidian 版本为 1.13.0；发布
当前版本发布前请先升级到当前最新的 1.13.x 桌面版。

插件 `data.json` 只保存数据目录、基础货币、金额格式和平账容差，不保存财务事实、账单列映射或 AI 配置。
当前版本为 schema 18 / 备份格式 13；从 2.3.5 升级时的实际转换步骤见[3.0 升级说明](../product/upgrade-3.md)。

以下 schema 10–13 内容用于保留 2.x 迁移背景，不描述当前版本的升级目标：
schema 10 在流水和自动规则中分别保存 `counterparty`；加仓、提现流水还通过可空的
`transactions.account_key` 指向理财账户。流水字段继续作为事实和统计数据使用，规则可以按交易对手、
商品或二者组合做精确匹配。schema 11 放宽 `auto_rules.transaction_type`，允许代付拥有独立规则，
但代付规则仍使用支出分类。schema 12→13 为一次完整规则升级，schema 9/10/11 先走既有历史迁移。
打开 ItemView 时只读检测并弹出原生确认，确认后建立 `before-schema13-*.db` 保护备份，再由 `DatabaseManager` 在同一事务中提交。
多个 ItemView 共用一个待确认 Promise；取消保留升级引导，确认前改目录或卸载插件会丢弃过期选择。
规则作用域无法判定、重复、分类无效或数据库完整性校验失败时阻止完成，不静默选择。
进入插件后只读检测并展示迁移影响，用户选择“备份并升级”或“稍后”；schema 12 一步升级到 13。schema 9/10/11 的旧分类属性默认保留并转换，如需清除仍可在设置页选择；稍后处理保持原文件不变。本地开发结构的兼容识别见[规则中心架构](11-rule-center-architecture.md)。
schema 13 的五张 taxonomy 表由同一 Repository 事务和外键维护。

资产账户、固定资产和配置编辑器仍以 reducer 草稿标记 dirty，保存后以 canonical workspace 和新 revision 重置。
流水导入、单笔修改、标签编辑、借款操作和应用规则均直接写入数据库并从 canonical workspace 刷新。账单文件以
`ArrayBuffer` 读取，不再构造 Data URL/Base64 中间副本。

设置页使用 Obsidian 1.13 的 `getSettingDefinitions()` 声明设置项；数据目录使用
原生 `folder` 控件，备份恢复和账户管理使用独立 `SettingPage`。目录选择只更新
设置页草稿，只有创建、载入或迁移成功后才写入 `data.json`。插件代码不调用
`getAllLoadedFiles()`、`getFiles()` 或 `getMarkdownFiles()`，不主动枚举 Vault 中的
全部文件。

当前结构边界：

### taxonomy 数据边界

`attribute_groups`、`attribute_options`、`category_attributes`、`tags` 和
`transaction_tags` 是同一个 SQLite 事实层中的独立表。`AssetTrackRepository` 读取规范化的
属性和标签工作区；`saveCategories()` 只在调用方明确提供 `attribute_keys` 时同步分类属性，
`saveTaxonomy()` 使用属性和标签各自的 revision，并对被引用定义执行停用优先策略。
月份读写用关联查询还原 `Transaction.tag_keys`，单笔标签编辑由月度写事务校验目标标签并直接提交。分析读模型分别计算分类、属性和标签，
标签视角允许重叠但不参与资产、对账或收支总额计算。

- `AssetTrackEditorApp.tsx` 只负责 ItemView 路由、页面导航和唯一的切换确认入口；顶部主栏、
  分析/记录/配置上下文导航和月度摘要位于 `AssetTrackEditorToolbar.tsx`，空月份引导位于
  `AssetTrackEditorEmptyState.tsx`；
  `AssetTrackEditorView.ts` 只负责 Obsidian 生命周期、关闭拦截和必要草稿恢复。
  `MonthEditor.tsx` 的会话事实位于 `useMonthEditorSession.ts`，流水操作和账单导入分别位于
  `TransactionLedger.tsx`、`StatementImportModal.tsx` 和 `LedgerRecordModal.tsx` 承担流水展示、标准账单导入与单笔编辑；资产、借款和固定资产区块位于 `src/ui/month/`；
- `RulesEditor.tsx` 负责配置页渲染和保存动作；`useConfigurationSession.ts` 统一分类/规则 dirty
  状态，`useRuleAnalytics.ts` 负责健康统计。分类定义表与匹配规则表位于 `src/ui/rules/`，
  数据健康、商品总览和历史迁移位于 `src/ui/configuration/`；`RuleHistoryModal.tsx` 只保留
  旧内部导入的 re-export，不再提供第二个 Modal 外壳或关闭入口；
- `AssetTrackRepository.ts` 是 application-facing persistence facade、读取协调和事务上下文入口。月份、账户余额、流水、借款、
  固定资产写入位于 `monthWriteRepository.ts`，分类、规则和账户定义写入位于
  `configurationWriteRepository.ts`，分类回溯和商品名称统一位于 `historyWriteRepository.ts`。
  规则读取进一步拆为 `ruleReportReadModel.ts` 和 `productHistoryReadModel.ts`，由
  `ruleHistoryReadModel.ts` facade 协调；操作审计写入位于 `operationLogRepository.ts`，
  规则与操作日志校验契约位于 `src/domain/rules.ts` 与 `transactionOperations.ts`。所有写侧模块都接收 facade 传入的同一个
  `DatabaseSync` 上下文；每个公开写入入口仍只调用一次 `manager.write()`，不得让子模块自行打开连接。
  UI 通过 `MonthEditorPort`、`ConfigurationEditorPort`、`AnalysisPort`、`BackupPort` 等能力端口依赖
  Service；`LocalAssetTrackService` 仍是唯一运行时实现，不拆成多个 Service 类；
- 设置页修改平账容差后，由插件通过 `updateRuntimeSettings()` 同步到已打开的
  Repository/分析模型，并触发数据版本失效，避免设置显示与分析结果使用不同口径；
- 全局类型按 statement、transactions、month、configuration、rules、history、analysis 和 operations
  分域位于 `src/types/`，不保留一个重新导出全部类型的公共 barrel；
- 结构化错误和请求级流水操作校验位于 `src/application/errors.ts` 与
  `src/domain/transactionOperations.ts`，Repository 仍在事务内执行 revision、before/after 和
  操作日志最终校验；
- 账单解析仍在主线程执行，尚未迁入 Worker；

后续重构必须保持 schema、Service/Repository 接口、月度事务和标准账单导入契约稳定，
不得把结构整理与财务事实迁移混在同一变更中。

## 实例与写入边界

- 插件实例共享 DatabaseManager、Repository、Service、写入队列和数据变更事件。
- 每个 ItemView 独立保存当前页面、月份、排序、筛选和一个编辑会话快照；dirty 由当前会话
  `hasUnsavedChanges()` / `getDraftSnapshot()` 派生，不再由 View、Shell 和子编辑器分别维护。
- ItemView 仅为仍需保存的资产、固定资产、分类和规则编辑接收可序列化草稿快照。由于
  Obsidian 的 `onClose()` 不能取消关闭，用户取消放弃时由插件内存中的一次性恢复令牌
  重新打开同一模式并恢复草稿；令牌不写数据库、设置或 workspace layout，插件卸载时清空。
  恢复后仍以草稿携带的旧 revision 保存，数据库 revision 已变化时只提示外部修改，不覆盖草稿。
- 月份、月内借款、规则、分类和账户保存均携带 revision。
- 月份校验、revision 检查、所有月度表更新和 revision 增加位于同一
  `BEGIN IMMEDIATE` 事务。
- 规则工作台首次使用 `ruleWorkspaceShell()` 读取轻量分类、规则和 revision，数据健康和商品总览按需要
  通过 `productHistoryIndex()` / `productOverview()` 加载；筛选变化后自动刷新，具体商品详情才打开回溯 Modal。
  商品总览默认使用最近 1 年，日期筛选可显式扩大业务分析窗口；数据健康固定使用最近 5 年，匹配规则使用最近 1 年，并把
  实际起止日期返回给界面。月度分析固定使用当前月加前 11 个月，年度分析先计算月份索引，再按需读取年度、
  滚动和趋势抽样月份。
  商品编辑通过 `previewProductRename()` / `applyProductRename()` 只修改商品字段；分类迁移 Modal 直接使用
  `category_key` 加载源分类商品。所有商品历史只读取 `month_status.status='saved'` 的月份。
  规则解析共享 `src/domain/rules.ts`，按收支类型和交易对手/商品三种作用域索引；旧 `RuleConflictGroup` 和规则覆盖诊断仍由
  后端诊断模型派生，不新增数据库结构，也不作为当前数据健康页面的独立问题类型。
- 分析、规则统计和历史统计只读取分类定义元数据；匹配规则页的流水数和最近月份由近 1 年统计结果回填，分类删除引用校验仍在写事务内按分类键检查全历史。
  分析页容器在进入年度/月度页面或切换年份、月份时预加载结果，并按“数据版本 + 查询键”复用内存缓存；年度、月度子组件只负责渲染，不再自行发起查询。月度分析使用独立的轻量 `monthOverview()` 读取入口，完整 `getMonth()` 只用于月度编辑器。
  年度、月度和规则工作台结果在当前数据版本内按查询键复用内存缓存，保存或收到数据变更事件后整体失效。
- 年度/月份分析在一次读取中共享已经限定范围的流水快照：月度计算、异常变化和上一月对比不重复读取同一批流水；年度成本审计、周期消费和年度行也复用同一快照。商品总览、数据健康和规则统计在各自的历史窗口内复用流水，再交给规则报告计算覆盖状态。
- 商品历史把规则审计与实际覆盖范围分开派生：`rule_coverage` 为 `none`、`partial` 或
  `full`，同时记录命中、未命中和冲突次数。无规则筛选包含完全未覆盖和部分覆盖商品；
  建议只使用未覆盖且没有未解决规则冲突的流水计算。
  规则解析使用固定优先级“限定金额优先，同档交易对手 + 商品 > 商品 > 交易对手”，每笔流水只解析一轮；不同
  作用域的正常覆盖不会被当成硬冲突；同条件重复和最高优先级目标指向不同分类的重写链在保存前阻止，
  同分类字段规范化链允许保存。
- `previewCategoryBackfill()` / `applyCategoryBackfill()` 携带流水 ID 和每月 revision，在一个 SQLite
  事务中只更新分类字段，并对所有受影响月份各增加一次 revision；商品名称统一使用同样的事务边界，
  只更新 `transactions.product`。
- 规则页面分别通过 `saveCategories()` 与 `saveRules()` 保存分类和自动规则，各自校验对应 revision；
  不再暴露 `saveRuleWorkspace()`、`ruleWorkspace()` 或 `ruleInsights()` 等旧公共接口。
- 应用规则作为直接写入命令，在单个 `manager.write()` 内读取最新月份流水和当前已保存规则；调用方不传旧 revision，
  规则匹配、流水更新和 `operation_logs` 写入处于同一个事务。规则匹配冲突的流水保持原值。
- 单笔流水编辑也立即写入；内部月度 revision 用于阻止旧页面覆盖并发更新，不是业务版本，也不在界面展示。
  规则应用不依赖调用方 revision，使用事务内读取的最新数据。
- 当前规则应用审计保存来源页面、业务 Tab、流水范围、成功/失败/跳过数量、前后字段和规则编号。历史批量／类型转换日志
  仍可读取，但当前界面不提供对应批量操作入口；日志不参与分析或对账。
- 直接写入后使用 Repository canonical rows 重建 clean 页面状态；仍有保存草稿的区块按其各自 revision 提交。
- 标准账单解析校验通过后，在单个数据库事务中直接写入流水并归档原文件；同月追加必须确认，重复文件检测不去重其他账单行。
- 恢复先校验、staging 和安全快照，再关闭连接并原子替换；失败恢复原数据库。

## Repository 当前拆分状态

Repository 的第一轮读写拆分已经完成，`AssetTrackRepository` 继续作为 Service 依赖的持久化 facade：

```text
src/database/
├─ AssetTrackRepository.ts          # 对外 facade、事务入口和跨域写入编排
├─ monthWriteRepository.ts          # 月份、账户余额、流水、借款、固定资产写入
├─ configurationWriteRepository.ts  # 分类、规则、账户定义写入
├─ historyWriteRepository.ts        # 分类回溯、商品名称统一及 revision 校验
├─ analysisReadModel.ts             # 年度、月度和资产只读分析
├─ ruleReportReadModel.ts           # 规则定义、匹配预览、冲突报告和规则候选
├─ productHistoryReadModel.ts       # 商品历史、分类统计和商品详情
├─ ruleHistoryReadModel.ts          # 规则历史跨模型健康汇总
└─ operationLogRepository.ts         # 当前规则应用审计与历史操作日志读取
```

写入拆分通过 `repositoryWriteContext.ts` 传递三个最小依赖接口：
`MonthWriteDependencies`、`ConfigurationWriteDependencies`、`HistoryWriteDependencies`。
数据库连接仍由每个写方法显式传入；子模块只执行传入连接上的 SQL 和校验；
facade 的每个公开写入方法只调用一次 `manager.write()`：

- `saveMonth()`、`saveMonthSection()` 及借款/固定资产写入必须继续共享月度 revision 和同一事务；
- 分类保存和规则保存分别校验各自 revision；月份保存、操作日志和历史回写仍保持各自的原子事务边界；
- 分类回溯、商品名称统一必须继续在一个事务中校验所有受影响月份并逐月增加 revision；
- `saveAccounts()` 的账户定义和月度账户余额属于不同 revision 边界，不能为了文件拆分而合并；
- 月度账户余额、流水、借款和固定资产共享月份 revision，但分别由月份写模块中的方法执行；
- 数据库回归测试已经按生命周期、月份、配置、规则、历史、分析、操作和舍入拆分；共享 fixture
  位于 `tests/database/databaseTestFixtures.ts`，数据库测试按生命周期、月份、配置、规则、历史、分析、操作和
  schema 边界组织；其他测试按 domain、import、ui、services 和 performance 分层。

后续只在业务边界继续增长时拆分，不为降低单文件行数而重新组织 facade 或只读模型。

## 发布边界

正式运行不依赖 Python、FastAPI、Pandas、Uvicorn、PyInstaller、sidecar、原生
扩展或 CPU 架构包。安装目录只包含：

```text
main.js
manifest.json
styles.css
```

金额匹配优先级及历史结构性操作校验见 [规则中心补充](11-rule-center-architecture.md)。
其中独立汇总合并接口与合并来源说明是 v2 历史设计；当前流水页不提供物理合并入口，历史审计仍可读取。
