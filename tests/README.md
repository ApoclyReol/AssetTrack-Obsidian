# 测试结构

测试按契约边界组织，Vitest 会递归发现各目录中的 `*.test.ts` 和 `*.test.tsx`：

```text
tests/
├─ domain/       纯财务计算、规则、金额、读取窗口和交易质检
├─ database/     SQLite repository、schema/migration、revision 和事务边界
├─ import/       标准账单格式解析与导入
├─ ui/           React 组件、ItemView、草稿恢复和展示模型
├─ services/     备份恢复、i18n、设置和 Vault 数据目录边界
├─ performance/  独立 SQLite 性能门禁
└─ mocks/        Obsidian 测试替身
```

测试按稳定的业务契约组织，文件和用例数量随迭代变化：

- 财务计算、schema constraint/migration/rollback、revision、备份恢复、直接规则应用及审计、规则优先级、标准账单导入、异步状态、草稿恢复和 SQLite 性能测试必须保留。
- 同一契约只在最接近的层补回归测试；纯算法放 `domain`，SQLite 约束与事务放 `database`，跨页面异步状态放 `ui`，只有真正跨层的问题才增加更高层测试。
- 金额、读取窗口、设置边界、服务 capability ports、表格原语、商品分组和虚拟行等小型测试合并到同域文件，避免一条断言占用一个文件。
- 标准账单解析与数据库写入分别验证文件格式契约和事务提交边界；当前导入不再提供通用列映射或导入草稿。

普通测试和性能门禁分开运行：

```bash
npm test -- --exclude tests/performance/sqlite.test.ts
npm run test:perf
```

`npm test` 仍会运行全部测试；CI 先运行普通测试，再单独运行性能门禁。
