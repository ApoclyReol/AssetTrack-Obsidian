# 月度分析

[返回分析](../README.md)

<a id="a03"></a>

## A03 月度概览

分析 → 月度 → 分析概览

组件：[`src/ui/AnalysisMonthly.tsx`](../../../../../src/ui/AnalysisMonthly.tsx)

![A03 月度概览](./A03-月度概览.png)

<a id="a04"></a>

## A04 月度报告书

分析 → 月度 → 月度报告书

组件：[`src/ui/LedgerReport.tsx`](../../../../../src/ui/LedgerReport.tsx)

![A04 月度报告书](./A04-月度报告书.png)

<a id="a05"></a>

## A05 分类入口

月度概览 → 消费分析 → 餐饮

组件：[`src/ui/AnalysisDimensions.tsx`](../../../../../src/ui/AnalysisDimensions.tsx)

![A05 分类入口](./A05-分类入口.png)

<a id="a06"></a>

## A06 分类流水弹窗

点击餐饮，查看净支出和逐笔记录；右上角关闭后回到月度页。

组件：[`src/ui/AnalysisTransactionsModal.ts`](../../../../../src/ui/AnalysisTransactionsModal.ts)

![A06 分类流水弹窗](./A06-分类流水弹窗.png)

<a id="a07"></a>

## A07 分类流水折叠

弹窗中点击工作日午餐，收起组内流水。

组件：[`src/ui/AnalysisTransactionsModal.ts`](../../../../../src/ui/AnalysisTransactionsModal.ts)

![A07 分类流水折叠](./A07-分类流水折叠.png)

<a id="a09"></a>

## A09 报告书净支出下钻

月度报告书 → 净支出卡片 → 全部消费明细

组件：[`src/ui/LedgerReportDetailModal.ts`](../../../../../src/ui/LedgerReportDetailModal.ts)

![A09 报告书净支出下钻](./A09-报告书净支出下钻.png)

<a id="a15"></a>

## A15 消费差异

月度概览 → 消费分析 → 差异。图表随右侧图框重排；长分类名截断，悬停可查全名。

![A15 消费差异](./A15-消费差异.png)

<a id="a16"></a>

## A16 月报流水窄窗

从 A09 缩窄窗口。保留日期、原商品、金额三列，其余字段并入原商品下方；金额列头与逐笔金额同一右边线。

![A16 月报流水窄窗](./A16-月报流水窄窗.png)
