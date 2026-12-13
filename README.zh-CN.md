# Asset Track

[English](README.md) | 简体中文

> **每月导入一次账单，就能知道钱去了哪里、资产发生了什么变化，以及这份记录是否完整。**

Asset Track 是一款面向月度结算的本地私有个人财务工具。它把支付平台导出的账单
整理成一套统一的财务记录，帮助你查看消费、资产、借款、理财和数据缺口。

你不需要在每次消费后马上记账。Asset Track 的工作方式是：每月集中导入已经存在的
账单，处理少量需要你判断的问题，检查结果，然后结束本月整理。

> [!IMPORTANT]
> 当前版本：[**3.0.0**](https://github.com/ApoclyReol/AssetTrack-Obsidian/releases/tag/3.0.0)。 从 2.3.5 升级前，请先阅读[升级与回退说明](docs/product/upgrade-3.md)，
> 并保留一份独立备份。打开新版时选择「备份并升级」后，插件才会迁移旧账本。

## 为什么使用 Asset Track

- **每月一次**：用集中整理代替持续手工记录。
- **统一记录**：不同账单格式最终进入同一个本地 SQLite 事实源。
- **可以验证**：通过流水和资产变化发现遗漏或不一致。
- **默认私有**：无需账户、无遥测，分类在本地运行。

核心原则很简单：系统负责重复整理，最终判断始终交给你。

## 它是怎么工作的

```text
导出账单
    ↓
整理为一份标准月账单并导入
    ↓
处理异常和分类
    ↓
补充月末资产、借款和理财
    ↓
完成对账并查看结果
```

## 适合哪些人

如果你符合下面几项，Asset Track 会比较适合你：

- 主要使用微信、支付宝、银行卡等电子支付；
- 不想养成每天记账的习惯；
- 愿意每月集中整理一次账单；
- 重视财务数据的私有和本地所有权；
- 不只想看消费图表，也想理解资产变化。

## 它能做什么

- 每月导入一份标准 CSV、XLSX 或 XLS 账单。导入成功即入账，同一文件重复导入不新增；可回查提交的原文件。
- 流水按项目汇总并展开逐笔核对，保留原商品和交易对方；可单笔编辑、补标签或应用本月关键词规则。
- 按月维护账户余额、借款、理财和固定资产，通过资产变动与流水核对月度差额。
- 切换月度／年度分析与报告书。按日期、分类、属性、标签、项目或商品查看相关流水，区分没有记录与已记录但零支出。
- 从设置中备份、恢复或迁移本地数据。分类、规则和资产数据都留在本机。

## 开始使用

1. 打开“设置 → 第三方插件 → 浏览”，搜索并安装 **Asset Track**。
2. 打开“设置 → Asset Track”，在当前 Vault 内选择一个专用数据目录。
3. 空目录选择“创建新数据库”，已有数据库则选择“载入数据库”。
4. 安装后，可以通过以下任一方式打开编辑器：
   - 点击功能区中的 <img src="docs/product/assets/landmark.svg" width="18" height="18" alt="Asset Track 功能区图标"> Asset Track 图标。
   - 按 `Cmd/Ctrl + P` 打开命令面板，搜索并运行 `Asset Track: 打开编辑器`。
5. 导入本月账单，核对分类和异常，保存月末余额后查看对账结果。

如果社区目录不可用，只从同一个 GitHub Release 下载 `main.js`、`manifest.json` 和
`styles.css`，放入 `<Vault>/.obsidian/plugins/asset-track/`。不要安装 GitHub
自动生成的源码压缩包。

## 用 Agent 整理账本

从「设置 → Asset Track → Agent 协作 → 获取 Skills」打开 [Skill 目录](docs/product/skills/README.md)。三份 Skill 分别负责整理账单、核对并导入、维护分类与匹配规则。整理阶段只交付文件；导入、保存规则及应用到流水分别确认。插件本身没有内置 AI 服务。

## 数据与隐私

你的财务数据保存在当前 Vault 内由你选择的目录中。Asset Track 不要求注册账户，
不会追踪财务行为，分类在本地运行。备份和恢复由你主动发起。

### 关于 Obsidian 文件系统访问警告

Obsidian 可能显示 **Direct Filesystem Access** 警告，因为 Asset Track 使用桌面
SQLite 和本地文件操作。这个能力用于创建和打开 SQLite 数据库、保护 SQLite sidecar
文件、在迁移或恢复前创建保护快照，以及导出或恢复完整备份。

这个警告说明的是插件具备的能力类型，不代表隐藏行为。Asset Track 不会用它扫描你的
Vault 或系统文件。常规数据库始终位于你在当前 Vault 内选择的数据目录：
`<数据目录>/accounting_system.db`，自动保护快照位于 `<数据目录>/backups/`。只有在你
主动选择备份导出目录或恢复文件时，插件才会接触该目录之外的文件。

## 兼容性

- 仅支持桌面版 Obsidian：macOS、Windows 和 Linux。
- 要求 Obsidian 1.13.0 或更高版本。安装或更新前，请先升级到最新可用的桌面版。
- 不需要 Python、单独安装的 Node.js 或 sidecar。

## 继续阅读

- [升级与回退说明](docs/product/upgrade-3.md)
- [UX 图册](docs/product/ux/README.md)
- [新手手册](docs/product/user-guide.md)
- [Agent Skills：整理、导入和规则维护](docs/product/skills/README.md)

设计、开发和发布资料见[技术文档](docs/technical/README.md)。
