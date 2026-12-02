# v3.0.0-pre.3 本地迭代记录

日期：2026-12-02。此版本仅本地迭代并安装到个人 Obsidian 库，未提交、未推送、未创建 tag 或 Release。

## 更新范围

- 删除已退役的逐笔／商品汇总编辑器、批量编辑和批量操作弹窗，以及只供旧界面使用的 hook 与工具图标。
- 保留当前项目流水账本、行内编辑、单笔标签/删除/规则操作、借款和数据库操作日志校验。
- 将仍在使用的固定资产表从旧交易表模块独立到 `FixedAssetTable.tsx`；补充排序、编辑、删除、新增的组件测试。
- 将规则冲突提醒测试移入规则创建测试；删除只覆盖已退役交互的 UI 测试。
- schema 18、备份格式 13 不变；没有对账本数据库或插件设置执行写入。

## 验证与安装

- `npm run typecheck`、`npm run lint` 通过。
- `npm test` 通过：47 个测试文件、409 项测试。
- `npm run build`、`npm run release:check`、`git diff --check`、`bash scripts/smoke_test_plugin.sh build` 通过；`build/` 只含 `main.js`、`manifest.json` 和 `styles.css`。
- 安装前确认个人库版本为 pre2，并保存三文件回滚副本：`/private/tmp/asset-track-pre3-rollback-20261202/`。
- 写入 `/Users/apocly/Obsidian/.obsidian/plugins/asset-track` 后，三文件与构建产物逐字节一致：`main.js` SHA-256 `380396e56b2159bfd040760df6978e0bc9e6b2653d5c9709affb816651222a7b`；`manifest.json` SHA-256 `72d19b3a64d7d00567d4f2e3d16c4c099fcc937d0e596655162fe3b989314863`；`styles.css` SHA-256 `1339a59468a7742fec4a5298a28e29ddd67ebcf80c9a79842720630e07e412d8`。
- 重启 Obsidian 1.15.1 后打开 Asset Track：年度分析和流水项目汇总正常；固定资产台账显示 12 项，字段、操作列和排序正常，名称排序点击后升序生效。未编辑、删除或新增真实资产，也未保存账本。检查后退出 Obsidian。

## 当前边界

本轮只拆除已退役前端，不删除仍参与历史操作日志校验的领域模型、数据库表和迁移代码。AI 分类服务与旧通用 CSV 列映射解析器尚待下一轮核对。
