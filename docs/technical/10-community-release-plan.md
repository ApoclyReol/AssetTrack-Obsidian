# 10 发布后质量与功能路线

> 文档角色：开发与维护。本文记录社区发布后的质量门禁和演进计划，不是用户操作文档。

## 当前结论

Asset Track 已通过 Community Plugins 审核，用户可以从 Obsidian 社区目录直接
搜索、安装和更新。GitHub Release 三文件手动安装仅作为开发验证或社区目录不可用
时的备用方式：

```text
main.js
manifest.json
styles.css
```

插件不依赖 Python、sidecar、平台原生扩展或 CPU 架构包。v1.9.0 已完成自动化构建、
跨平台 CI、标准三文件发布和 attestation；真实 Obsidian 安装、更新、重载、卸载与重启
验收也已由项目维护者完成，本次补记此前遗漏的文档记录。复制 Vault 回归和 Linux 安装器
验证继续作为发布后的持续质量工作。

v2.1.0 在 v2.0.0 的分类属性与流水标签基础上，新增金额规则、流水合并和进入插件时的升级确认；
发行与验证状态见 [v2.1.0 更新记录](logs/release-v2.1.0.md)。复制 Vault 回归、
迁移和跨平台验证继续作为发布后的持续质量工作。

v2.3.5 整理月份创建、规则与合并、流水工具栏、分类设计和分析界面，已正式发布。
使用 schema 13 / 备份格式 12，发布及云端验证见 [v2.3.5 更新记录](logs/release-v2.3.5.md)。

v2.2.0 新增同窗批量预览、多标签添加／移除、草稿撤回和分类转移删除，并统一弹窗交互；
保持 schema 13 / 备份格式 12。用户已验收并授权发布，云端验证见 [v2.2.0 更新记录](logs/release-v2.2.0.md)。

## 稳定兼容边界

- `manifest.json` 最低 Obsidian 版本为 1.13.0；安装或更新前建议使用最新可用的 Obsidian 桌面版。
- 运行时探测 Node ≥22.16、`DatabaseSync` 和 `sqlite.backup`；旧桌面安装器只显示
  升级提示，不修改数据。
- `versions.json` 声明当前版本最低兼容 Obsidian 版本。
- 当前目标 3.0.0，使用 schema 19 / 备份格式 14；从 2.3.5 升级必须先确认保护快照。规则条件转换、旧分类字段清理及回退办法见[升级说明](../product/upgrade-3.md)。
- `data.json` 只保存目录与界面配置，不保存财务事实、旧字段映射或 AI 秘钥。3.0.0 不提供 AI 分类，不访问第三方分类端点。

- 设置页使用 Obsidian 1.13 `getSettingDefinitions()`；数据目录选择只保留页面草稿，
  成功创建、载入或迁移后才保存路径。插件代码不枚举 Vault 全部文件。
- 生产 `main.js` 打包 React、Recharts 和 SheetJS。根目录
  `THIRD_PARTY_NOTICES.md` 由 lockfile、当前插件版本和
  `build/main.js` 自动生成，并由 `release:check` 验证。

## 发布后质量路线

1. 持续补充 Linux 最新 Obsidian 安装器真实 smoke，并记录 Obsidian、安装器和操作
   系统版本。
2. 持续回归 3.0.0 完整备份恢复、2.3.5 升级、目录切换、锁释放、多 ItemView、弹窗焦点、导入查重和大文件门禁。
3. 在实际构建产物采集加载耗时与大数据分析性能，优先处理可复现退化。
4. 保持 Ubuntu、macOS 和 Windows CI 的依赖安装、类型检查、lint、测试、构建、发布校验和 bundle smoke 全部通过。
5. 每次发布只上传标准三文件，为每个文件生成 artifact attestation。历史版本的已验收条目保留在各自日志，不替代 3.0.0 验收。

真实 smoke 状态只允许记录为 `通过（日期/版本/测试人）`、`通过（维护者确认；本次补记）`、
`失败（issue）` 或 `未测试`。界面场景编号、固定点击顺序和失败交接格式见
[界面回归测试协议](16-ui-regression-protocol.md)。记录不得包含真实数据库、账单内容、私有路径
或其他敏感信息。

## v1.9.0 人工验收记录

- 真实 Obsidian 安装、更新、重载、卸载后重启：通过（项目维护者确认，2026-09-16 补记）。
- 本条记录只补齐验收状态，不保存真实数据库、账单样本、私有路径或截图；后续版本沿用同一
  记录格式，并在发布日志中写明版本和测试人。

## 功能路线

- **前端边界整理：** 已先抽出 `AssetTrackEditorToolbar.tsx`，当前大型编辑器继续按 feature
  拆分；根组件保留导航、月份、数据订阅和未保存保护，月度 reducer 继续是草稿唯一所有者。
- **导入性能：** 保留单文件 20 MiB 门禁。Excel 解析器已经按需加载；是否需要 Worker 先测量大文件导入。
- **错误与国际化：** 用稳定消息键和结构化错误码替代中文全文/正则翻译，业务层
  日志与用户文案分离，为第三种语言保留扩展边界。
- 大数据量分析的分片、缓存和真实 Vault 性能采样；
- 自动化 Electron/Obsidian 三平台 smoke；
- 在不改变 SQLite 事实层前提下扩展支付平台导入模板；
- 继续采集 Recharts 3 的图表回归，并跟踪 SheetJS 按需加载后的体积及耗时；
- 移动端仅作为独立长期研究，不纳入当前桌面版承诺。

## v1.9.1 自动化维护的历史记录

- **CI 与发布运行时：** `.github/workflows/ci.yml` 和
  `.github/workflows/release.yml` 已将 `actions/checkout`、`actions/setup-node` 升级到
  `@v5` 的 Node.js 24 action runtime，并加入标准 bundle smoke；项目当前
  `node-version: 22.16.0`、插件运行时和数据库兼容边界不变。
- 依据 [checkout v5 官方说明](https://github.com/actions/checkout#checkout-v5) 和
  [setup-node 官方说明](https://github.com/actions/setup-node#breaking-changes-in-v5)，使用该版本要求
  GitHub Actions Runner 至少为 `v2.327.1`；GitHub-hosted runner 满足该要求。

## 持续发布检查

- tag、`package.json`、`manifest.json` 和 `versions.json` 版本同步；
- Release 标题必须显式包含版本号；创建与更新都设置 `--title`，发布后独立读取远端
  `name` 和 `tag_name` 验收，空标题或未核验不得记录为发布完成。具体门禁以
  [构建与发行](07-release.md#release-标题与发布完成门禁)为准；
- `THIRD_PARTY_NOTICES.md` 的依赖版本、许可证和插件版本与 lockfile 一致；
  校验前规范化 CRLF/LF，不把平台相关 bundle 字节数写入受版本控制的声明；
- 标签发布优先交给 Release workflow；工作流必须支持已有 Release 时覆盖上传，
  避免手动 Release 与标签自动发布竞争；
- 项目只使用 `build/` 作为产物目录；构建时清空该目录，根部只保留标准三文件，
  不生成 `dist/`、`out/`、ZIP 或子目录；
- GitHub Release 只包含 `main.js`、`manifest.json` 和 `styles.css`；
- README、长期文档、SECURITY 和 release 日志与当前安装方式一致；
- Git 不包含数据库、备份、真实账单、Vault、日志、密钥、依赖或构建缓存。

官方参考：

- [Submit your plugin](https://docs.obsidian.md/Plugins/Releasing/Submit%20your%20plugin)
- [obsidian-releases 社区插件清单](https://github.com/obsidianmd/obsidian-releases)
