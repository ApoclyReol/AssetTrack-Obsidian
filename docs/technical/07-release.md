# 07 构建与发行

> 文档角色：开发与维护。本文服务发布、安装验证和发行门禁；用户安装请按 README 或
> [用户指南](../product/user-guide.md)操作。

当前发行版本为 v2.3.5，汇总自由选月、规则与合并简化、流水三分区和集中编辑、同页分类设计及年／月分析整理。
用户验收、三平台 CI、发布标题、三文件和来源证明已核验通过，发布说明与验证记录见 [Release v2.3.5](logs/release-v2.3.5.md)。
使用 schema 13 / 备份格式 12，从 v2.2.0 更新无需升级账本。云端工作流与发布产物核验结果写入对应日志。

v2.1.0 以 v2.0.0 为基准一次汇总金额规则、实际流水合并与规则编辑更新。
先前本地 2.1.0～2.4.0 迭代均未独立发布，已归并；说明及验收边界见
[Release v2.1.0](logs/release-v2.1.0.md)。发布号不替代 schema/备份格式，本次使用 schema 13 / 格式 12。
从 v2.0.0 更新后，进入插件并选择“备份并升级”，账本由 schema 12 一步升级到 13；选择“稍后”保持原文件不变。

正式发布版本的 tag 必须使用不带 `v` 的版本号，并与 `package.json`、`manifest.json` 和
`versions.json` 完全一致。发布前除标准命令外，应在中英文界面检查金额设置、
双资产趋势、周期消费表、容错导入、数据健康、商品总览、商品统一、
月流水借款区块、出账/入账/理财 Tab、理财流水账户、按账户月度分析、逐项/商品/交易对手三种流水视图、
批量预览与本地审计记录、通用规则、收入/代付转换、AI 分类预览和统一表格布局。

当前版本要求 Obsidian `1.13.0` 或更高版本；安装或更新前建议先使用最新可用的
Obsidian 桌面版。本轮本地界面检查使用 1.15.0，最终版本已获用户验收。发布文案见
[Release v2.3.5](logs/release-v2.3.5.md)。

## 安装产物

GitHub Release 直接上传 `main.js`、`manifest.json` 和 `styles.css`。三个文件
组成统一桌面插件，不包含 sidecar、Python、平台二进制或架构目录。

## 构建与验证

```bash
npm run typecheck
npm run lint
npm test
npm run notices:update
npm run build
npm run release:check
bash scripts/smoke_test_plugin.sh build
```

项目只使用 `build/` 作为产物目录，不创建 `dist/` 或 `out/`。构建前会清空
`build/`；完成后其根部只包含 `main.js`、`manifest.json` 和 `styles.css`，
不生成 ZIP 或子目录。发布 workflow 直接上传这三个文件。

## 每次构建的版本同步规则

`npm run build` 不会自动增加版本号，而是把根目录 `manifest.json` 原样复制到
`build/manifest.json`。所以每次构建必须确保产物对应当前最新版本：

1. 先同步 `package.json`、根目录 `manifest.json` 和 `versions.json` 的目标版本；
2. 完成全部代码、文档和发行配置修改后，把 `npm run build` 作为最后的产物生成步骤；
3. 紧接着运行 `npm run release:check`，确认版本、三文件内容和生产 bundle 均为本次构建结果；
4. 发布或手动安装只取同一次构建生成的三个文件，不手工修改 `build/`，也不沿用旧产物。

版本未改变时也必须在最终修改后重新构建；版本改变时不能只改 build 中的 manifest，必须先
修改三个版本源文件，再重新生成整个 `build/`。

## 本地安装

正常用户应从 Community Plugins 目录直接安装。以下手动流程仅用于开发验证或社区
目录不可用时的备用安装。

退出 Obsidian 后，在 `<Vault>/.obsidian/plugins/asset-track/` 中放入同一
Release 的 `main.js`、`manifest.json` 和 `styles.css`。更新时保留已有
`data.json`，然后重新启动 Obsidian。

## GitHub Release

- tag 与 manifest 版本完全一致，使用不带 `v` 前缀的当前版本号；
- Release 标题（API 的 `name` 字段）必须显式填写为 `Asset Track <版本号>`，例如
  `Asset Track 2.3.5`；标题与 tag 是独立字段，不得用 tag 正确代替标题核验；
- 推送版本 tag 后由 `.github/workflows/release.yml` 重新执行完整验证和生产构建；
- `scripts/release-notes.mjs` 从 CHANGELOG 提取本版本的 English/中文说明；workflow 使用该文案创建或更新 Release，不自动拼接提交记录；
- 只上传 `main.js`、`manifest.json` 和 `styles.css`，不上传插件 ZIP；
- 对标准三文件生成 GitHub artifact attestations；
- 仓库根目录保留 `versions.json`，声明各版本最低兼容 Obsidian 版本；
- 首次正式版先使用复制 Vault，真实数据测试前创建并校验 ZIP 备份；
- 发布后的质量验证和功能演进见
  [发布后质量与功能路线](10-community-release-plan.md)。

### Release 标题与发布完成门禁

创建和更新 Release 的两条路径都必须显式传入
`--title "Asset Track ${version}"`，其中 `version` 从根目录 `manifest.json` 读取，
并先核对与 tag 一致。不得依赖 GitHub 页面对空标题的显示回退。
`.github/workflows/release.yml` 的创建与更新两条路径均显式设置标题，后续维护须同时保留。

发布后必须读取远端 Release 元信息，分别核验 `tag_name` 和 `name`；例如：

```bash
version="$(node -p "require('./manifest.json').version")"
gh api "repos/ApoclyReol/AssetTrack-Obsidian/releases/tags/${version}" \
  --jq '{tag_name, name, draft, prerelease, html_url}'
```

正式发布只有以下项目全部满足后才能记录为完成：

1. `tag_name` 与 manifest 版本完全一致，tag 指向预期源码提交；
2. `name` 为 `Asset Track <版本号>`，不得为空、`null` 或缺少本次版本号；
3. Release 不是草稿或预发布，发布说明与用户审阅通过的文案一致；
4. 标准三文件的列表、下载内容、SHA-256 和来源证明核验通过，相关 CI 与 Release 工作流通过。

远端查询失败时记录为“未核验”，不得用本地版本检查或工作流成功替代。
标题核验失败时，应在已有发布授权范围内修正标题并重新读取确认；若当前仅获准检查，
先报告问题，不修改远端。标题缺失本身不要求升级插件版本、移动 tag 或重新上传产物。

## 发布前验证

界面发布前的实际点击测试按[界面回归测试协议](16-ui-regression-protocol.md)执行。至少完成
启动/重载、导入主链、流水 Tab、标签编辑、分类属性分栏独立保存、数据健康和商品总览操作列、历史迁移、
月度保存与放弃、分析空状态、中文/英文、深色/浅色、窄窗口和键盘焦点；测试结果必须按协议格式
记录，不得把自动化测试或源码检查替代为界面通过。

- 新安装、schema 9→10→11→12→13 与各版本直接打开、迁移保护备份、属性保留/清除/取消选择、未配置门禁和根目录切换；
- dirty 导航、多 ItemView、禁用/启用和 Obsidian 重启；
- CSV/XLSX/XLS 映射、增量不去重、覆盖草稿、规则和账户；
- 缺少日期、空状态、警告保存、无效导入统计；
- 数据健康商品-分类冲突、商品名称统一、分类迁移和多月份 revision 回溯；
- 商品/交易对手/组合规则创建、重复规则和重写链阻止，以及固定优先级解释；数据健康只显示商品-分类冲突；
- 加仓/提现账户选择、按账户月度理财状态和最近月份规则命中展示；
- 流水 Tab 隔离、三种视图的原始 ID 映射、全选/全不选、保护范围和批量预览；
- 规则应用、批量修改、收入/代付转换的确认、revision 复核和保存后本地日志写入；
- AI 未配置时普通功能不受影响；配置后检查最小请求字段、分类校验、失败分组、重试、
  SecretStorage 和 API 失败审计；
- 关闭月流水、月内借款、分类和规则脏草稿时的取消恢复与确认放弃；
- 分类删除提示、规则/分类分别保存、英文错误文案、统一按钮式表头和窄窗口表格换行；
- ZIP/SQLite 恢复、恢复前安全快照和失败回滚；
- macOS、Windows 发布验证，以及持续补充的 Linux 最新安装器真实 smoke；
- 关闭插件后数据库连接和文件锁释放。
