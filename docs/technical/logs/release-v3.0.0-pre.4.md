# v3.0.0-pre.4 本地迭代记录

日期：2026-12-02。此版本仅本地迭代并安装到个人 Obsidian 库，未提交、未推送、未创建 tag 或 Release。

## 更新范围

- 删除未使用的 AI 分类服务、相关设置和端口、旧 AI 错误文案及其测试。历史操作日志类型标识仍作为持久化审计兼容值保留，当前界面和服务不再提供 AI 分类。
- 将账单解析器收束到标准账单：继续支持 CSV、XLSX、XLS、UTF-8/GB18030、分隔符检测和兼容列名；移除旧通用列映射解析器与类型。
- 保留单月单工作表、首行标题、固定必填/可选字段、九类收支校验、原始行号、账单去重和导入原文件归档。
- 修正文档中旧 CSV 映射、AI 分类、批量流水编辑和 schema 12 当前状态说明。schema 18 / 备份格式 13 不变。
- 没有导入账单，也没有写入账本 SQLite 或 `data.json`。

## 验证

- `npm run typecheck`、`npm run lint` 通过。
- 标准账单专项测试通过：1 个测试文件、10 项测试。
- `npm test` 通过：45 个测试文件、379 项测试。
- `npm run build`、`npm run notices:update`、`npm run release:check`、`git diff --check` 和 `bash scripts/smoke_test_plugin.sh build` 通过。
- `build/` 只含 `main.js`、`manifest.json` 和 `styles.css`；发布校验识别版本 `3.0.0-pre.4`，生产 bundle 为 1,575,174 bytes。

## 个人库安装与界面检查

- 安装前确认插件目录版本为 pre3；保留回滚文件于 `/private/tmp/asset-track-pre4-rollback-20261202/`。
- 将本次构建的三个文件写入 `/Users/apocly/Obsidian/.obsidian/plugins/asset-track`，逐字节核对与构建产物一致：
  - `main.js`：`00085eba29f2dd5c126c4bd09d5786ffb4c9ac8edfa20f5f1efcd1ed73bf0cac`
  - `manifest.json`：`579abd43ada8202a37a549fe4020cf72acda3016a26eaecbc3ab0a6b00d3eb57`
  - `styles.css`：`1339a59468a7742fec4a5298a28e29ddd67ebcf80c9a79842720630e07e412d8`
- 重启 Obsidian 1.15.1 并打开 Asset Track；账本项目汇总仍显示 71 笔流水。
- 点击“导入账单”，确认格式说明、八个字段示例、九种收支类型、金额/日期说明、可选列和兼容列名正常；取消说明和取消系统文件选择器均返回原界面，未执行导入。
- 测试完成后退出 Obsidian，并确认应用已关闭。
