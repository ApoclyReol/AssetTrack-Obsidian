# 流水

[返回记录](../README.md)

<a id="t01"></a>

## T01 出账

记录 → 流水 → 出账

组件：[`src/ui/month/TransactionLedger.tsx`](../../../../../src/ui/month/TransactionLedger.tsx)

![T01 出账](./T01-出账.png)

<a id="t02"></a>

## T02 新增单笔

出账 → 新增单笔；分类、标签、项目在表单中填写。

组件：[`src/ui/month/TransactionLedger.tsx`](../../../../../src/ui/month/TransactionLedger.tsx)

![T02 新增单笔](./T02-新增单笔.png)

<a id="t03"></a>

## T03 账单导入

流水 → 导入账单；先显示格式和示例，再选择文件。

组件：[`src/ui/StatementImportModal.tsx`](../../../../../src/ui/StatementImportModal.tsx)

![T03 账单导入](./T03-账单导入.png)

<a id="t04"></a>

## T04 汇总展开

出账 → 展开逐笔；汇总行下显示原始记录。

组件：[`src/ui/month/TransactionLedger.tsx`](../../../../../src/ui/month/TransactionLedger.tsx)

![T04 汇总展开](./T04-汇总展开.png)

<a id="t05"></a>

## T05 入账

记录 → 流水 → 入账

组件：[`src/ui/month/TransactionLedger.tsx`](../../../../../src/ui/month/TransactionLedger.tsx)

![T05 入账](./T05-入账.png)

<a id="t06"></a>

## T06 理财

记录 → 流水 → 理财

组件：[`src/ui/month/TransactionLedger.tsx`](../../../../../src/ui/month/TransactionLedger.tsx)

![T06 理财](./T06-理财.png)

<a id="t12"></a>

## T12 编辑标签

流水 → 展开逐笔 → 标签

组件：[`src/ui/MonthEditor.tsx`](../../../../../src/ui/MonthEditor.tsx)

![T12 编辑标签](./T12-编辑标签.png)

<a id="t13"></a>

## T13 删除确认

流水 → 展开逐笔 → 删除；截图止于确认，不执行删除。

组件：[`src/ui/ConfirmModal.ts`](../../../../../src/ui/ConfirmModal.ts)

![T13 删除确认](./T13-删除确认.png)

<a id="t16"></a>

## T16 账单校验失败

接收一份有错误金额的合成账单，提示具体出错行。

![T16 账单校验失败](./T16-账单校验失败.png)

<a id="t17"></a>

## T17 追加导入确认

已有流水的月份导入另一份合成账单，展示追加确认；未追加。

![T17 追加导入确认](./T17-追加导入确认.png)
