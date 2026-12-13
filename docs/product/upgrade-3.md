# Asset Track 3.0 升级与使用说明

从 **2.3.5** 可以直接升级到 **3.0.0**。新版把月结集中到一份标准账单、关键词规则和按项目展开的流水。已经在本地预览版使用 schema 19 的账本不需要再迁移。旧列映射、草稿批量编辑／撤回和实际合并流水不会随旧版界面迁入。

## 升级前

1. 先在旧版保存未提交的记录，并在账本目录之外另存一份已验证的完整备份。更新插件后打开 Asset Track，核对升级窗口显示的数据目录、流水和分类数量。
2. 点击「备份并升级」。插件先在账本目录的 `backups/` 创建并验证旧库快照，再在一个事务中升级。选择「稍后」时保留原账本。
3. 升级完成后先抽查历史月份、常用规则和金额边界。确认无误后再导入新账单。当前保护文件以 `before-schema19-` 开头，保留升级前的规则和账本；当前数据库为 schema 19，完整备份格式为 14。

| 原有内容 | 升级后的行为 |
| --- | --- |
| 历史流水、账户余额、借款、固定资产、分类属性和标签 | 已保存的数据保留。历史商品、交易对方和分类保持原值；分类表里已经迁入属性关系的旧属性列会移除。 |
| 商品、交易对方和金额条件 | 旧规则转换成关键词。组合条件保留两个字段同时命中的要求，保存的金额端点按分换算，目标分类保留。单条件转为普通关键词时可匹配商品或交易对方，匹配范围和规则优先级可能变化。 |
| 商品及交易对方重写 | 商品重写迁成项目名。交易对方重写、清空设置及迁移前的规则保留在保护快照。 |
| 重复或冲突规则 | 转换后条件、金额和目标分类相同的规则可归并。项目名不一致时归并结果留空。不同目标分类保留各自规则，同优先级冲突的流水留待分类。 |

需要回到 2.3.5 时，不要直接用旧插件打开 schema 19 数据库。先保留升级后的数据，再将升级前的保护快照复制到独立目录，命名为 `accounting_system.db`，在旧版中选择该目录。升级后新写入的流水需要另行核对。

## 第一次月结

- 将标准账单整理成一个月一份。在「记录 → 流水」导入，支持支出、收入、代付、加仓、提现、借入、借出、偿还、收回。新导入的账单文件可回查。
- 展开项目核对逐笔流水，优先处理待分类和异常。项目汇总保留逐笔数据。升级前已合并的旧流水仍以当时保存的记录为准。
- 在「记录 → 资产账户」维护本月账户清单并填写月末余额。在分析中分别看消费、收入、储蓄率和对账状态。固定资产从「记录 → 固定资产」维护。

账单表头示例见[用户手册](user-guide.md)。可以把 [Agent 账单整理 Skill](skills/asset-track-ledger/SKILL.md) 与账单交给有权读取本地文件的 Agent，协助整理标准账单和检查新旧规则。

## English

Asset Track 2.3.5 ledgers can upgrade directly to schema 19. Save pending edits first. The upgrade dialog shows the target data directory and record counts. Confirming creates and verifies a local protection snapshot before a transactional migration. Choosing Later leaves the original ledger unchanged. The final schema migration removes category columns already represented by category-attribute relations; the complete backup format is 14.

Historical entries, amounts, categories, tags, balances, debts and fixed assets carry forward. Rules convert to keywords; combined conditions, effective amount boundaries and target categories carry forward. Single-condition rules can also match the other field, so review common rules before your first import. Item rewrites become project names. The original rules, including counterparty overrides and clearing settings, remain in the protection snapshot. Use a separate copy of that snapshot with 2.3.5 if you need to roll back.

Import one standard statement per calendar month. Drill down from projects to individual entries and use the separate spending and income views to review the results. The [user guide](user-guide.md) contains the statement format. The [agent skill](skills/asset-track-ledger/SKILL.md) can help prepare statements and review classification rules locally.
