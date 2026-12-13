# neikong · 内控编报与评价下载技能

从已登录的财政部统一报表系统按单位采集填报明细和逐题附件，生成可离线浏览的 HTML 归档，并用独立读取的网页记录核验。四个技能可以分别安装，使用相同的采集、归档和核验命令。

## 选择技能

| 业务 | 基层单位 | 汇总部门 |
| --- | --- | --- |
| 内控编报 | [nkbg-download-skill](nkbg-download-skill/SKILL.md) · 基本信息录入、单位内部控制情况 | [hznkbg-download-skill](hznkbg-download-skill/SKILL.md) · 基本信息录入、部门内部控制情况 |
| 内控评价 | [nkpj-download-skill](nkpj-download-skill/SKILL.md) · 基本信息、评价指标打分、补充说明 | [hznkpj-download-skill](hznkpj-download-skill/SKILL.md) · 基本信息、评价指标打分 |

编报从「下级报送纵览 → 内控报告报送纵览」进入。评价从「单位评价复核」进入，按操作列的「更多」识别开展评价的单位。评价附件仅在指标页逐题查看和下载。技能不操作保存、提交、接收、退回、标记或分值调整，也不导出系统生成的报告。

## 安装和更新

在 Codex 中可直接提出安装请求，按需保留技能名。

> 从 GitHub 仓库 cgicsj/neikong 的 main 分支安装 nkbg-download-skill、hznkbg-download-skill、nkpj-download-skill 和 hznkpj-download-skill。

也可以在 Windows PowerShell 中使用 Codex 技能安装器。

```powershell
$installer = "$env:USERPROFILE\.codex\skills\.system\skill-installer\scripts\install-skill-from-github.py"
python -X utf8 $installer --repo cgicsj/neikong --ref main --method download --path nkbg-download-skill hznkbg-download-skill nkpj-download-skill hznkpj-download-skill
```

每个技能目录都包含 `SKILL.md`、`scripts/` 和 `references/`，可整体复制到支持该格式的平台。**拉取仓库不会自动更新已安装副本。** 更新时先确认当前项目加载的技能路径，备份同名目录，再用新版本的完整目录替换，刷新技能列表或开启新会话。项目中存在 `.agents/skills/` 时也要检查该位置。

## 开始使用

- **在线采集**需要用户已登录且有权查看明细。使用随附采集脚本需要 BrowserSkill CLI（`bsk`）、能操作查询页的浏览器会话和可读取的实际下载目录。使用其他浏览器工具时，按相应技能的说明采集。
- **本地归档**需要 Python 3.9 或以上版本。安装 `pypdf` 可自动核对 PDF 原件页数。附件文字、扫描件和印章需另行识读并核对，生成器读取已保存的结果。
- **数据保管**请将下载目录和批次目录放在仓库及技能目录之外。原件、名录、网页快照、识读底稿和核验报告均可能含有业务信息，只在获授权的本地环境保存和使用。

调用技能时说明年度、单位范围、数量和输出目录。以下为调用示例。

```text
$nkbg-download-skill 下载当前年度第一家基层单位的内控编报，保存到指定的本地批次目录。
$hznkbg-download-skill 按单位代码采集指定汇总部门的内控编报，核对签章扫描件和逐题附件。
$nkpj-download-skill 采集指定基层单位的内控评价，分别核对自评和复核补充说明。
$hznkpj-download-skill 采集指定汇总部门的内控评价，核对自动计算分、手动选分和适用性。
```

## 命令行流程

从对应技能目录执行。先在浏览器完成年度、单位类型和范围筛选并查询。以下参数均为占位符，请替换为本地实际值，单位代码保留前导零。

### 1. 采集并独立复读

```text
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --list
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --unit "单位代码" --downloads "实际下载目录"
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --unit "单位代码" --verify
```

首次先采一家，对照网页检查页签、题目、表格、禁用控件和附件分页。也可用 `--limit 1` 限制本次处理数量。`--unit` 和 `--limit` 都不会缩减名录，整批核验仍会列出未采集的目标。任务、主体或上报版本变化时另建批次。中断后先确认页面和下载结果，再在原批次续采。

`--verify` 重新读取网页，独立保存复核快照。采集命令成功只表示本次操作完成。页面结构无法识别、加载不完整或控件取值存疑时，按技能说明回到原页核对并补采。

### 2. 识读及生成归档

按各技能的附件规则核对原件、逐页文字和印章，再运行生成器。打开批次的 `index.html` 可进入各单位明细。

```text
python -X utf8 scripts/build_archive.py "批次目录"
```

生成器默认创建缺失页面并保留已有页面。发现差异时先保留证据，确认需要重新生成后才追加 `--rebuild`。旧版编报的 `build_unit_html.py` 仍支持单页生成，会覆盖同目录的 HTML。

### 3. 核验已有归档

```text
python -X utf8 scripts/verify_unit.py "单位目录" --write-report
python -X utf8 scripts/verify_batch.py "批次目录" --write-report
```

两条核验命令均可离线运行，不改动 HTML 或源证据。省略 `--write-report` 时只输出结果。核验已有归档时直接运行核验命令，避免先重建页面而掩盖差异。

| 文件 | 用途 |
| --- | --- |
| 批次下的 `source/名录.json` | 查询范围内的单位、顺序和上报版本 |
| 单位下的 `record.json`、`attachments/` | 采集字段、识读记录及逐题原件 |
| 单位下的 `source/portal-check.json` | 独立网页复读证据，缺失时需回源补齐 |
| 批次及单位下的 `verification.json` | 本次状态、时间、覆盖情况和差异原因 |

生成与核验命令返回 `0` 表示所核验范围通过，`1` 表示存在缺项、差异或无效材料。查看 `issues` 定位问题，查看 `coverage.pdf_page_counts` 了解 PDF 页数核对情况。缺少解析器时会标记 `not_checked`，需要另行打开原件核对。自动检查不能代替对识读准确性或业务合规性的判断。详见[统一工作流程](src/workflow.md)。

## 源码维护

| 路径 | 职责 |
| --- | --- |
| `src/common/` | 浏览器调度、名录与版本核对、附件管理、归档及校验入口 |
| `src/report/` | 编报表单、签章扫描件和编报明细页面 |
| `src/evaluation/` | 评价项目、分值、适用性和补充说明 |
| `src/workflow.md`、`tools/sync.py` | 共用说明和独立技能包生成工具 |

在仓库根目录修改公共源码或业务实现后，运行以下命令同步并检查四个技能包。各包的 `SKILL.md` 和业务参考资料单独维护。请勿直接修改生成的脚本。

```text
python -X utf8 tools/sync.py
python -X utf8 tools/sync.py --check
```

发布前逐项检查暂存文件。仓库仅发布技能、维护源码、工具和说明，实际业务数据与测试材料留在本地。
