# v3.0.0-pre.5 本地迭代记录

日期：2026-12-02。此版本仅本地迭代并安装到个人 Obsidian 库，未提交、未推送、未创建 tag 或 Release。

## 更新范围

- 从月度 `MonthEditorPort` 和 `LocalAssetTrackService` 移除界面已不再使用的批量流水操作、合并预览 Service 入口，以及旧字段映射 CSV 检查/预览入口。
- 保留标准账单读取和导入链路。保留领域层操作与合并逻辑，因为数据库仍用它们校验历史操作日志和合并结果；未删除持久化历史记录的校验能力。
- 不改数据库 schema、备份格式、账单数据或 `data.json`；当前 schema 18 / 备份格式 13。

## 验证

- 针对接口清理：`npm test -- tests/database/operations.test.ts tests/ui/draftRecovery.test.tsx` 通过，2 个测试文件、23 项测试。
- 完整验证：`npm run typecheck`、`npm run lint`、`npm test` 通过；45 个测试文件、377 项测试。
- `npm run build`、`npm run notices:update`、`npm run release:check`、`bash scripts/smoke_test_plugin.sh build` 和 `git diff --check` 通过。
- `build/` 只含 `main.js`、`manifest.json`、`styles.css`；release check 识别版本 `3.0.0-pre.5`，bundle 为 1,564,933 bytes。

## 个人库安装与界面检查

- 安装前保留 pre4 三文件回滚副本于 `/private/tmp/asset-track-pre5-rollback-20261202/`。
- 将本次构建的三个文件写入 `/Users/apocly/Obsidian/.obsidian/plugins/asset-track`，并确认与构建产物逐字节一致：
  - `main.js`：`65f937cfeb7ac01e78b565742b784d3ec91ea6b1a65df505250b78c700f0f2c1`
  - `manifest.json`：`c1e96dfa019417228c431d11e5972371919381b97146e968372814f8386dce40`
  - `styles.css`：`1339a59468a7742fec4a5298a28e29ddd67ebcf80c9a79842720630e07e412d8`
- 重启 Obsidian 1.15.1，打开 Asset Track 的分析页与记录页；分析面板正常显示，流水项目汇总加载并显示 71 笔流水。
- 未导入账单、未保存编辑，未修改 SQLite 或 `data.json`。检查后退出 Obsidian，并通过应用状态确认进程已关闭。

## 后续核对

- 这是 Service/Port 边界清理；领域层历史操作验证依赖仍保留。后续清理若触及领域模型或 Repository，需继续区分当前界面功能与历史操作审计需要。
