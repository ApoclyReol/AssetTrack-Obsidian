# 技术文档

面向 Asset Track 的设计、开发、测试和维护。需要完成首次月结或让 Agent 处理账单时，见[产品文档](../README.md#产品文档)。

当前发行目标为 `3.0.0`，本地准备状态见[发行记录](logs/release-v3.0.0.md)。流水规则应用会直接持久化并刷新月份；schema 18→19 移除分类表旧字段，旧批量／合并写入路径已清理。历史审计记录保留；本地预发布记录不代表正式发行或用户账本已应用规则。

| 主题 | 文档 |
| --- | --- |
| 产品与界面设计 | [产品理念](12-product-philosophy.md)、[产品需求](01-product-requirements.md)、[体验设计](13-experience-design.md)、[设计系统](05-design-system.md) |
| 数据与财务口径 | [数据可信性模型](14-data-trust-model.md)、[财务计算口径](03-financial-model.md)、[流水标签与分类属性](15-transaction-taxonomy.md) |
| 实现与验证 | [架构](04-architecture.md)、[规则中心与容错导入（v2.1 历史设计）](11-rule-center-architecture.md)、[开发说明](06-development.md)、[界面回归测试协议](16-ui-regression-protocol.md)、[故障排查](08-troubleshooting.md) |
| 发行与迭代 | [构建与发行](07-release.md)、[路线图](09-roadmap.md)、[社区发布计划](10-community-release-plan.md)、[发行与维护记录](logs/README.md) |
| 阶段性资料 | [月结流程设计记录](temporary/monthly-close-redesign/README.md)、[界面审查样例](temporary/ui-review/index.html) |

核对现有行为时，以当前源码、数据库结构和测试为准，再参考编号文档。阶段性提案、原型和历史日志用于追溯当时的决策。正式发布后，将版本记录补到 `logs/` 并同步更新受影响的长期文档。用户可见的工作流变更也应同步更新新手手册和 Agent Skill。
