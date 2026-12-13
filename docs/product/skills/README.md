# Asset Track Agent Skills

用有本机文件权限的 Agent 处理月度账单。三份 Skill 可独立使用；建议先核对标准文件，再决定要不要写入账本。

| Skill | 什么时候用 | 会不会写账本 |
| --- | --- | --- |
| [整理账单 · asset-track-ledger](asset-track-ledger/SKILL.md) | 把银行卡和支付平台的原始账单整理成标准月账单，交付笔数、金额和待确认项 | 不会 |
| [核对与导入 · asset-track-import](asset-track-import/SKILL.md) | 账单已经整理好，核对目标账本和月份，备份后导入、复查 | 仅在确认后，通过本机插件 |
| [分类与规则 · asset-track-rules](asset-track-rules/SKILL.md) | 复用分类、统一项目名、检查规则命中与反例 | 默认只提案；保存配置和应用流水分别确认 |

## 下载和使用

进入 GitHub 上的 Skill 文件，选择 **Download raw file**，以 `SKILL.md` 保存。可把对应文档交给 Agent，或放进该 Agent 的 Skills 目录，保持上表中的文件夹名。不需要安装脚本，也不需要单独的 API Key。

例如：「用账单整理 Skill 把这两份本地账单整理成上月的标准 CSV，先不要写入账本。列出重复候选和不能确定分类的记录。」

Asset Track 不内置 AI 服务。设置里的「获取 Skills」只打开 GitHub 目录。选择外部 Agent 前，先确认它的权限和隐私设置；只授权当前需要的文件，不要把正式数据库、真实账单和备份发到公开渠道。
