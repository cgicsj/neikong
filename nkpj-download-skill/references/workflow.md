# 采集、归档和独立核验

## 已登录页面采集

在正确业务入口选定年度和单位类型，查询后检查结果。使用 BrowserSkill CLI（bsk）时，从技能目录执行以下命令。没有兼容页面或工具时，按本技能的采集说明从可见界面逐项读取并按相同结构保存，无法确认的内容写入 `issues`。

```text
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --list
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --downloads "实际下载目录" --limit 1
python -X utf8 scripts/collect_browser.py "批次目录" --session "会话编号" --verify --unit "单位代码"
```

- 名录保存至 `source/名录.json`，包含任务原文 `task`、`unit_type`、`total`、`page_size`、`columns`、`rows`。各行保存 `page`、`code`、`name`、`cells`、`eligible`、`has_detail`。保留前导零。标准表头包括单位名称、单位代码、单位类型、上报日期、操作。按操作列核对查看明细入口，编报涵盖全部查询行，评价只处理已开展评价的行。
- 采集与复读可用 `--unit` 限定单位。首次少量试采，确认题目、表格、分页、预填值、附件原件和浏览器下载目录后，再按用户范围执行。只在需要整个名录时取消数量限制。限制采集数量不会删减原名录，未采集的目标仍会出现在批次核验中。
- 每个批次单独建目录，单位子目录以代码命名。任务、主体、名称、代码及可见版本一致时才续采。独立复读重新从网页取得数据，写入单位的 `source/portal-check.json`。中断进度写入 `latest-attempt.json`，复读状态写入 `source/portal-attempt.json`。不依据本地归档补造网页证据。版本或名录改变时另建批次。
- 采集和复读命令只负责采集，退出码 0 表示本次所选操作完成。采集后先核对原件，补全 OCR、印章和覆盖记录，再生成页面。状态不明时先检查当前页面与下载目录，避免重复下载。

## 本地归档与核验

核验 PDF 时，脚本在本地可用 pypdf 的环境中读取原件实际页数，和逐页清单比对。结果记入单位核验报告的 `coverage.pdf_page_counts`。其中 `matched` 表示页数相符，`failed` 表示无法解析或页数不符，`not_checked` 表示缺少解析器。遇到未自动检查的文件，需直接打开原件核对。页数相符仍需检查正文和印章识读质量。

```text
python -X utf8 scripts/build_archive.py "批次目录"
python -X utf8 scripts/verify_unit.py "单位目录" --write-report
python -X utf8 scripts/verify_batch.py "批次目录" --write-report
```

生成命令创建缺失的页面并写校验记录。已有 HTML 与预期不一致时保留原件、列为待复核。确认源数据已更正或需更新版式并保存旧页面后，才对生成命令追加 `--rebuild` 重建。复验既有归档直接调用校验命令，禁止先重建来消除差异。两个校验命令不会改动 HTML 或源证据，省略 `--write-report` 时只输出结果。

生成与核验命令返回 0 表示所核验范围通过，1 表示缺项、差异或材料无效。单位和批次的 `verification.json` 统一包含 `status`、`verified_at`、`generated_at`（兼容字段）、`coverage`、`issues`。核对本次退出码和输出，不能沿用上次的通过状态。批次逐行核对目标和入口、单位页、名录外归档及总目录。缺少独立证据或跨任务、跨主体、跨版本的记录不得判为通过。必要时回源核实，不直接补填历史任务或版本。
