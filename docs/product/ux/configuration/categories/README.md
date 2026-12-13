# 分类、属性与标签

[返回配置](../README.md)

<a id="c01"></a>

## C01 分类设计

配置 → 分类设计

组件：[`src/ui/rules/CategoryDefinitionsTable.tsx`](../../../../../src/ui/rules/CategoryDefinitionsTable.tsx)

![C01 分类设计](./C01-分类设计.png)

<a id="c02"></a>

## C02 新增分类

分类设计 → 新增分类

组件：[`src/ui/CategoryEditorModal.ts`](../../../../../src/ui/CategoryEditorModal.ts)

![C02 新增分类](./C02-新增分类.png)

<a id="c03"></a>

## C03 编辑分类属性

分类定义 → 属性

组件：[`src/ui/CategoryEditorModal.ts`](../../../../../src/ui/CategoryEditorModal.ts)

![C03 编辑分类属性](./C03-编辑分类属性.png)

<a id="c04"></a>

## C04 迁移流水

分类定义 → 迁移；示例分类没有可迁移历史商品。

组件：[`src/ui/CategoryMigrationModal.tsx`](../../../../../src/ui/CategoryMigrationModal.tsx)

![C04 迁移流水](./C04-迁移流水.png)

<a id="c11"></a>

## C11 删除分类

分类定义 → 删除；只记录弹窗，不执行删除。

组件：[`src/ui/CategoryRemovalModal.tsx`](../../../../../src/ui/CategoryRemovalModal.tsx)

![C11 删除分类](./C11-删除分类.png)

<a id="c05"></a>

## C05 编辑属性值

分类设计 → 分类属性 → 点击已有属性值。不保存修改。

![C05 编辑属性值](./C05-编辑属性值.png)

<a id="c20"></a>

## C20 分类迁移预览

选「餐饮」及其历史商品，指定目标分类后生成预览。核对影响范围，不确认写入。

![C20 分类迁移预览](./C20-分类迁移预览.png)
