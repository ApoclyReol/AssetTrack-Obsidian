# v3.0.0-pre.2 本地迭代记录

日期为 2026-12-02。仅本地迭代并写入个人 Obsidian 库，未创建 Git tag、未推送、未发布。

## 更新范围

- 移除旧 CSV 列映射／多步骤预览导入 UI、草稿控制器、服务入口及保存的映射设置；账单仍由现行标准账单导入处理。
- 月度状态栏移除已不再使用的导入反馈按钮和类型依赖，保留草稿状态、问题提醒及下一步操作。
- 文件大小限制仍为 20 MiB，移入标准账单文件读取模块并补充边界测试。
- schema 18、备份格式 13 不变；本次没有写入或迁移正式数据库。

## 验证与安装

- `npm run typecheck`、`npm run lint`、`npm test` 通过；50 个测试文件、434 项测试通过。
- `npm run build`、`npm run release:check`、`git diff --check`、`bash scripts/smoke_test_plugin.sh build` 通过；构建目录仅含标准三文件。
- 安装到 `/Users/apocly/Obsidian/.obsidian/plugins/asset-track` 的 `main.js`、`manifest.json`、`styles.css` 与构建产物逐字节一致。安装前的三文件回退副本位于 `/private/tmp/asset-track-pre2-rollback-20261201/`。
- 重启 Obsidian 后打开 Asset Track；年度分析和流水项目汇总正常显示。打开“导入账单”后，标准账单说明、示例表格、可选列与兼容列名正常显示；取消关闭正常。没有选择或导入文件。测试结束后退出 Obsidian。

此版本是清理工作的第一轮，不代表正式发行。旧 CSV 映射解析函数和映射结构仍留在隔离的领域模块中，待后续一轮清理。
