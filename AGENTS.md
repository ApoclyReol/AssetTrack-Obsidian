# AGENTS.md

## 项目定位

AssetTrack 是桌面版 Obsidian 插件。正式运行链为 React/TypeScript ItemView、
TypeScript Service/Repository、Obsidian Electron 内置 `node:sqlite` 和本地
SQLite。项目不再包含 Python、HTTP API、sidecar 或平台原生扩展。

产品定位不是高频手工记账，而是以月度账单导入为入口、以统一 SQLite 数据库为唯一
事实、以资产闭环验证数据质量、由用户完全私有控制的个人财务结算系统。后续功能
默认围绕“导入 → 规范 → 补充资产 → 对账验证 → 分析”迭代；手工编辑只承担纠错、
补漏和特殊流水。产品原则和非目标以 `docs/technical/01-product-requirements.md` 为准。

## 事实来源与交付边界

- 开始任务先检查实时 Git、目录、schema、数据路径和相关测试。
- 根目录插件清单与构建配置、`src/`、`tests/`、`scripts/`、`docs/` 是唯一长期源码边界。
- `build/`、`.var/`、`.venv/` 和 `node_modules/` 都是忽略内容。
- 项目只使用 `build/` 作为构建产物目录，不创建 `dist/` 或 `out/`。
- 每次构建先清空 `build/`，再将 `main.js`、`manifest.json` 和 `styles.css`
  直接放在该目录下；`build/` 不得包含子目录、ZIP 或其他文件。
- 构建不会自动升级版本号；构建前先同步 `package.json`、根目录 `manifest.json` 和
  `versions.json`，完成全部修改后重新生成最新三文件，并运行 `npm run release:check`。
  不直接编辑或复用旧的 `build/` 文件。
- 正式数据只能位于用户明确选择的 Vault 内 Asset-track 数据目录。
- 数据库路径固定为 `<数据目录>/accounting_system.db`，保护备份位于
  `<数据目录>/backups/`。

## 常用命令

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
npm run notices:update
npm run release:check
bash scripts/smoke_test_plugin.sh build
```

## 分层边界

```text
src/domain/                             财务计算、账单解析、规则和校验
src/database/                           schema 19、连接管理和 Repository
src/services/                           本地 Service、备份恢复
src/ui/、src/views/                     React 界面与 ItemView
scripts/                                插件构建、安装和冒烟
tests/                                  按 domain/database/import/ui/services/performance 分层的测试
docs/product/                          新手手册、Agent Skill 和产品文档资源
docs/technical/                        设计、开发、验证、发行与历史资料
```

## 当前开发状态

- 当前目标为 3.0.0；本地发行准备中。验收与上线状态以 `docs/technical/logs/release-v3.0.0.md` 为准。schema 18→19 移除分类表旧字段；当前 schema 19 / 备份格式 14。流水规则仍直接写入并刷新，旧批量编辑和流水合并的领域写入路径已删除；历史审计记录保留为只读数据。
- v2.3.5 已正式发布，汇总自由选月、规则与合并简化、流水三分区和集中编辑、同页分类设计及统一年／月分析。用户验收、main 和 tag 三平台 CI、Release 标题、三文件哈希及来源证明均通过。schema 13 / 备份格式 12，见 `docs/technical/logs/release-v2.3.5.md`。
- 本地 v2.3.0～v2.3.4 为本轮迭代记录，最终汇入 v2.3.5。原记录保留各阶段代码、界面检查和用户反馈范围。

- v2.2.0 已正式发布：统一弹窗、分类依赖清理、同窗批量预览和流水草稿撤回已完成个人库安装与用户验收；main 与 tag 的三平台 CI、Release 工作流、正式三文件哈希及独立来源签名核验全部通过。schema 13 / 备份格式 12 不变。完整发布及来源证明核验状态见 `docs/technical/logs/release-v2.2.0.md`。

- v2.1.0：以 v2.0.0 为基准汇总金额规则、重写留空设置和独立于规则的汇总合并；当时使用 schema 13 / 备份格式 12。
- 当前规则精确金额 > 区间 > 不限金额，同档组合 > 商品 > 交易对手；同一文字条件的区间交集阻止保存。合并先进入草稿、月份事务实际替换，不提供拆分还原。
- 重写默认保留原值，可显式选择清空；合并只保留单组入口，按当前分类分别处理，默认保留有标签流水，取消保留后合并结果去除标签。汇总字段保留，另一名称相同则保留，不同则留空。
- v2.1.0 已正式发布，三平台 CI 和三文件来源证明通过；发行、实装、兼容及验收记录见 `docs/technical/logs/release-v2.1.0.md`。
- 下列 v1.9.0 handoff 为历史背景；当前源码、schema 常量和编号文档优先。

## 历史 handoff

- Asset Track 已在 Community Plugins 上线，社区目录是推荐安装与更新方式；
  v1.9.0 是当前稳定版，要求 Obsidian 1.13.0+，并在发布声明中要求用户使用当前最新的
  1.13.x 桌面版；继续保持核心对账口径，在既有月度结算基础上维护通用规则、三类流水 Tab、
  汇总选择、操作日志和可选 AI 建议。
- 确认操作使用 Obsidian 原生 Modal，CSV 映射窗口支持焦点陷阱、Escape 和状态
  播报；流水逐项表按可视行渲染，分块编号为线性预计算。
- schema 8 私有数据已在 2026-07-28 使用一次性离线流程迁移并核验；schema 9→10 和
  schema 10→11 的在线迁移包含保护备份、规则作用域/规范化唯一键、
  分类描述、流水来源、理财流水账户、操作日志和代付规则类型。迁移工具及旧 Python/sidecar
  目录不在开发仓库中；当时正式路径为 schema 11。
- 流水按类型分块编号并完整展开；人工新建流水分类为空，账单导入确认只将接受行进入当前
  草稿，规则应用由流水页独立预览确认。月度分析增加理财环比，分类
  对比排除大额分类，异常变化使用 30% 与 100 元双阈值；对账差额绝对值小于
  100 元显示为平账。
- 插件实例共享 `DatabaseManager`、Repository、Service、写入队列和数据变更事件；
  每个 ItemView 仍独立保存草稿与 dirty 状态。
- 记录 → 流水按出账、入账、理财分 Tab，并支持逐项、商品汇总、交易对手汇总；批量
  规则、编辑、类型转换和 AI 建议都先预览，确认后进入当前草稿，保存时写入同一事务
  的操作日志。P3 代付与支出关系模型仍未实现。
- 继续维护前先读 `docs/technical/README.md`、`docs/technical/01-product-requirements.md` 和
  `docs/technical/09-roadmap.md`；稳定版实现、兼容边界、测试和后续注意事项详见
  `docs/technical/logs/release-v1.9.0.md`，未发布维护修复详见 `docs/technical/logs/maintenance-audit-2026-09-16.md`。
- 后续每次正式更新都在 `docs/technical/logs/` 新增 `release-vN.N.N.md`，并同步修改受影响
  的编号长期文档，不把当前事实只留在 release 日志中。

## 数据与编辑约束

- React 只保存未提交草稿、dirty 状态和当前编辑会话；保存后用 Repository canonical
  rows 和新 revision 重建 clean 草稿。
- 月份保存携带 `expected_revision`，校验和写入必须在同一事务。
- 持久化行使用数据库 `id`，新草稿使用 `client_id`。
- 有质检错误时前端不得调用保存 Service，Repository 再次以结构化 422 拒绝。
- 未保存导航必须允许用户确认放弃后继续原操作。
- 恢复备份前先完整验证，失败不得覆盖当前数据库。
- 插件不执行定时或联网备份；目录切换、迁移和恢复前自动创建本地保护快照，
  手动 ZIP 备份和恢复只从设置页执行。

## 财务口径

- 理论消费 = 上月现金 + 本月收入 + 借款变动 - 本月现金 - 理财加仓 + 理财提现。
- 对账差额 = 实际流水净支出 - 理论消费。
- 总资产 = 现金 - 借款余额 + 理财投入本金。
- 固定资产不进入总资产、对账、年度趋势或储蓄率。
- 加仓是支出，提现是收入；两者不使用消费分类。
- 正向增长和收入使用红色，下降和支出使用绿色。
- 金额写库保留两位，界面显示一位。

## 正式数据修改协议

```text
确认实际数据库
→ 创建一致性手动备份
→ 只读统计影响
→ 展示映射与冲突
→ 获得用户确认
→ 单事务写入
→ 校验行数、唯一性和抽样
→ 保留回退产物
```

## 提交前检查

- 插件 test、typecheck、build 和 `git diff --check`。
- 标准三文件 bundle、`node:sqlite`、安装目录、备份和数据库锁释放冒烟。
- 检查 Git 不包含数据库、备份、日志、密钥、Vault、构建或依赖目录。
- 检查工作树不残留 `backend/`、Python 测试、虚拟环境、旧 sidecar 构建和真实
  数据库副本。

## 发布门禁

- 每次发布按 `docs/technical/07-release.md` 执行。Release 标题必须显式设置为
  `Asset Track <manifest 版本号>`，创建和更新 Release 都必须传入 `--title`。
- 发布后分别读取远端 `name` 与 `tag_name`；标题为空、`null`、缺少版本号或远端
  未核验时，不得宣布发布完成。工作流成功和 tag 正确不能代替标题核验。
