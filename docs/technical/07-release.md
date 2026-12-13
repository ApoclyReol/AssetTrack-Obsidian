# 07 构建与发行

> 文档角色：开发与维护。本文服务发布、安装验证和发行门禁；用户安装请按 README 或
> [用户指南](../product/user-guide.md)操作。

本轮目标为 **3.0.0**，上一个已验收公开版本为 **2.3.5**。本地构建、人工验收和远端发布的完成状态分别记录在[3.0.0 发行记录](logs/release-v3.0.0.md)。当前使用 schema 19 / 备份格式 14。2.3.5 账本需保留已验证备份，再通过插件界面升级；详见[升级与回退说明](../product/upgrade-3.md)。

插件要求桌面 Obsidian 1.13.0 或以上，并需要包含 Node SQLite 能力的桌面安装器。本轮本地界面检查使用 Obsidian 1.15.1。Git tag 不带 `v`，且必须与版本源一致。

## 安装产物

GitHub Release 直接上传 `main.js`、`manifest.json` 和 `styles.css`。三个文件
组成统一桌面插件，不包含 sidecar、Python、平台二进制或架构目录。

## 构建与验证

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run notices:update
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

- 使用最终三文件和隔离 Vault，检查启动、重载、标准账单导入、重复文件、已有流水月份的追加确认、流水单笔与标签编辑，以及本月规则直接写入。
- 核对 2.3.5 → schema 19 的备份、取消、迁移和回退；兼容迁移链继续由数据库用例验证。真实账本不作发布测试数据。
- 检查历史分类迁移、删除前转移、商品／对方更名、跨月项目更名、规则修改和 revision 冲突。
- 检查年／月报告与分析、对账、项目和流水下钻、缺月与零支出。验证表格列对齐、窄窗、亮暗主题及中英文。
- 检查设置的基础货币、数据库切换、备份导出、恢复验证失败不覆盖以及退出后锁释放。
- 在[界面回归测试协议](16-ui-regression-protocol.md)记录已测环境、操作和预期；未测试项不作为通过。Ubuntu、macOS、Windows 的远端 CI 必须单独核验，不替代真实 Obsidian 的点击验收。
- 推送代码和版本标签之前须明确发布授权。获准后先推候选源码并核验 CI，再推同一提交的 `3.0.0` tag，由 Release workflow 自动发布；按上文核验标题、三文件、校验和与来源证明。
