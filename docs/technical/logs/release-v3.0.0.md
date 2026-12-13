# Asset Track 3.0.0

**状态：2026-12-13 正式发布并核验。** [GitHub Release](https://github.com/ApoclyReol/AssetTrack-Obsidian/releases/tag/3.0.0)，源码提交 `7b6f3e5`。 公开说明从 [CHANGELOG](../../../CHANGELOG.md) 的 3.0.0 条目生成，正式 Release 标题为 `Asset Track 3.0.0`，tag 为 `3.0.0`。

## 变更范围

- 以发布版 2.3.5 为基准：标准月账单、直接入账与原件追溯；本月关键词规则直接提交；原商品和项目分离，取消旧列映射、批量草稿撤回及实际合并写入。
- 增加年度和月度报告书，统一报告与分析的逐笔表格；商品总览以项目为主，保留按原商品和对方查看的入口。
- 修复分类迁移重复提交、旧配置请求覆盖新状态及具名项目误归并。精简设置，基础货币选择保留已有非预设值。
- 增加三份 [Agent Skills](../../product/skills/README.md) 和「Agent 协作」设置入口，提供账单整理、导入和分类规则维护的独立流程；不内置 AI 服务。
- 最低 Obsidian 1.13.0（桌面版）；schema 19 / 完整备份格式 14。2.3.5 可以直接升级，先验证保护快照。已经在 schema 19 的预览账本无需再迁移。完整说明见[升级与回退](../../product/upgrade-3.md)。

## 验收与发布记录

| 项目 | 状态 |
| --- | --- |
| 用户手动验收 | 通过（2026-12-13，本轮预览构建，用户确认）。 |
| Obsidian 界面 | 通过（2026-12-13，macOS / Obsidian 1.15.1 / Minimal / 合成账本）。覆盖年、月分析与报告的流水下钻、分组和窄窗。3.0.0 的 Agent Skills 入口已在真实设置窗口检查，GitHub 目录及三份 Skill 文件已实际下载核验；见 [UX 图册](../../product/ux/README.md)。 |
| 样例账单 | 使用临时账本核对 6 笔记录、金额、项目归组和重复文件不新增；未用真实账本入账。 |
| 本地发行门禁 | 通过。52 个测试文件、346 项用例（含 50,000 笔性能测试），类型检查、构建、第三方声明、版本／三文件校验、双语发布说明提取与 SQLite 冒烟均通过。lint 无错误，保留两条原有非阻断告警。发布候选新增 Agent 协作入口，不改变账本 schema 或数据语义；用户手测通过的是新增入口前的版本。 |
| 远端发行 | [macOS、Windows、Ubuntu CI](https://github.com/ApoclyReol/AssetTrack-Obsidian/actions/runs/49117979758) 与[正式发布工作流](https://github.com/ApoclyReol/AssetTrack-Obsidian/actions/runs/49120285277)均通过。已核对正式标题、tag 指向、双语发布说明，以及三文件的 SHA-256 和 GitHub 构建来源。Windows/Linux 真机点击未测。 |

## 公开发布前后

1. 获得发布授权后，将最终源码提交推送至远端并核验三平台 CI。
2. 在同一提交创建并推送版本标签，由 Release workflow 构建、生成中英文说明、上传三个文件并提供来源证明。
3. 读取远端 `name`、`tag_name`、tag 指向、发布状态、三个文件及其哈希与来源证明；只有全部符合[发行门禁](../07-release.md#release-标题与发布完成门禁)才能记为正式发布完成。

## 公开安装文件的 SHA-256

```text
497772d794762c062aa2cb5680716e66ed315c3a862c37b6cc8cdb67c3fb285d  main.js
2006282bf08fa773b458b313daa501b2beeee5956dcbeab3d309b137858bc667  manifest.json
ec6475d4ad7f3fff369ea1d59a1b45d34dcea0e4661835ee503112cf5799ae27  styles.css
```
