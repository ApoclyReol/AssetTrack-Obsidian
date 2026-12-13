# 商品总览

[返回配置](../README.md)

<a id="c08"></a>

## C08 商品总览

配置 → 商品总览。默认按项目聚合，主表显示项目、分类、流水数、净额和操作。项目名旁标注收支；可切换原商品或交易对手。

组件：[`src/ui/configuration/RuleHistoryWorkspace.tsx`](../../../../../src/ui/configuration/RuleHistoryWorkspace.tsx)

![C08 商品总览](./C08-商品总览.png)

<a id="c13"></a>

## C13 商品分类编辑

商品总览 → 按原商品或按交易对手 → 编辑分类，直接打开历史分类

组件：[`src/ui/HistoryItemEditorModal.tsx`](../../../../../src/ui/HistoryItemEditorModal.tsx)

![C13 商品分类编辑](./C13-商品分类编辑.png)

<a id="c16"></a>

## C16 按交易对手

商品总览 → 按交易对手

组件：[`src/ui/configuration/RuleHistoryWorkspace.tsx`](../../../../../src/ui/configuration/RuleHistoryWorkspace.tsx)

![C16 按交易对手](./C16-按交易对手.png)

<a id="c17"></a>

## C17 项目流水明细

商品总览 → 按项目 → 查看流水。展开后显示最近日期，可按原商品筛选逐笔记录。

组件：[`src/ui/configuration/RuleHistoryWorkspace.tsx`](../../../../../src/ui/configuration/RuleHistoryWorkspace.tsx)

![C17 项目流水明细](./C17-按项目.png)

<a id="c14"></a>

## C14 商品更名

商品总览 → 按原商品 → 编辑商品（或在合并弹窗中点名称）；可预览影响并选择是否同步匹配规则。

组件：[`src/ui/HistoryItemEditorModal.tsx`](../../../../../src/ui/HistoryItemEditorModal.tsx)

![C14 商品更名](./C14-商品更名.png)

<a id="c15"></a>

## C15 交易对手更名

商品总览 → 按交易对手 → 编辑交易对手（或在合并弹窗中点名称）。

组件：[`src/ui/HistoryItemEditorModal.tsx`](../../../../../src/ui/HistoryItemEditorModal.tsx)

![C15 交易对手更名](./C15-交易对手更名.png)

<a id="c18"></a>

## C18 跨月项目更名

商品总览 → 按项目 → 跨月更名／合并；先看影响预览，再确认纯更名或合并。

组件：[`src/ui/ProjectRenameModal.tsx`](../../../../../src/ui/ProjectRenameModal.tsx)

![C18 跨月项目更名](./C18-跨月项目更名.png)

<a id="c22"></a>

## C22 项目名称搜索

商品总览默认按项目；搜索框同时接受项目名和原商品名。

![C22 项目名称搜索](./C22-项目名称搜索.png)

<a id="c23"></a>

## C23 历史分类修改预览

按原商品或按交易对手 → 编辑分类 → 勾选流水并选择目标分类，预览后才出现写入按钮。

![C23 历史分类修改预览](./C23-历史分类修改预览.png)
