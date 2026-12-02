# v3.0.0-pre.6 本地迭代记录

日期：2026-12-02。本地预发布迭代，未推送、未创建 tag 或 GitHub Release。

## 更新范围

- 流水页新增“应用规则”：在单个 SQLite 写事务中读取当前月份的最新流水和已保存规则，直接更新流水并写操作审计，随后刷新当前页面。调用方不再提交旧月份或规则 revision；规则目标存在歧义时，相关流水保持原值并报告数量。
- 隐藏月份标题中的内部 revision 数字。流水直接编辑仍在写事务中校验月份 revision，避免另一窗口的旧行覆盖并发修改；该校验是数据保护机制，不是用户需要维护的业务版本。
- 修复流水状态栏把已保存流水误报为“草稿有提醒”的表述。
- 清理测试说明和架构文档中过时的通用 CSV 映射、AI 分类、批量操作、物理合并入口描述；历史日志仍只读保留。
- 不变更 schema 18、备份格式 13、账本数据或插件 `data.json`。

## 分类、属性、标签与规则审视

- 当前边界清楚：分类回答收支归属；属性为分类提供有限的分析切面；标签记录可跨分类的个人主题；规则根据流水文本及金额条件写入分类和项目名。
- 建议维持现有职责，暂不增加新的必填维度。分类说明可用于解释分类边界；属性只保留能形成独立分析问题的组；标签保持可选、可跨分类；不要求每条关键词都归入项目。
- 规则匹配仍需保留真正的同优先级目标冲突检测。这里与旧页面 revision 不同：前者是业务歧义，后者是并发写入保护。

## 验证

- `npm run typecheck`、`npm run lint`、`npm test` 通过；46 个测试文件、382 项测试。
- `npm run build`、`npm run release:check`、`bash scripts/smoke_test_plugin.sh build` 和 `git diff --check` 通过。
- 构建目录只包含 `main.js`、`manifest.json`、`styles.css`；发布校验识别 `3.0.0-pre.6`，`main.js` 为 1,572,584 bytes。

## 个人库安装与界面检查

- 安装目标：`/Users/apocly/Obsidian/.obsidian/plugins/asset-track`。覆盖前将 pre5 的三个运行文件复制到 `/private/tmp/asset-track-pre6-rollback-20261202/`。
- 构建产物与安装文件逐字节一致：
  - `main.js`：`db7073c455a446523bf9200ef0bf0f0aa7a2e4d06ff8b7497792b5358f5b1602`
  - `manifest.json`：`93efd495da72fb5b541db916806af7bf6da97e1f69d106828cc22b3481d5beb3`
  - `styles.css`：`1339a59468a7742fec4a5298a28e29ddd67ebcf80c9a79842720630e07e412d8`
- Obsidian 1.15.1 重启后可打开 Asset Track；流水页正常显示项目汇总和“应用规则”按钮，分析页可正常载入。没有点击“应用规则”、导入或编辑账单；数据库及 `data.json` 未由本次检查修改。
- 检查结束时通过应用菜单退出并关闭账本窗口；CUA 应用清单仍报告 Obsidian 进程运行中，因此不把“进程已结束”记为已确认。

## 后续代码审查项

- `transactionMerge`、`mergeWriteValidation` 等逻辑已无当前流水页入口，但仍服务于旧操作日志的验证与读取。若彻底删除，需要先确定历史日志和旧备份的兼容方式。
- `category_definitions` 的 `necessity`、`pattern`、`is_big_ticket` 属于旧字段；当前分析使用属性关系，但数据库 schema 和配置写入仍保留这些列。彻底清除需配套 schema 与备份格式迁移，不在本次无迁移地删字段。
- 单笔编辑仍按月份 revision 拒绝并发旧写入。若后续决定移除该校验，需要先把全行覆盖改成字段级补丁或行级冲突处理，避免旧弹窗覆盖新值。
