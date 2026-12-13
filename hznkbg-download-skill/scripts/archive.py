"""Offline generation and verification. Only build mode can write HTML."""
import argparse
from collections import Counter
from datetime import datetime, timezone
from html import escape
import json
from pathlib import Path
from urllib.parse import quote

from config import ENTITY, REPORT, TABS
import domain
from attachment import reading_complete
from manifest import load_manifest, matches, year
from storage import load, write_json, write_text

ERRORS = (ValueError, KeyError, TypeError, OSError, AttributeError, RuntimeError, IndexError, OverflowError)
PASS = "校验通过"
REVIEW = "待复核"


def result(issues, coverage, status=None):
    now = datetime.now(timezone.utc).isoformat()
    return {"status": status or (REVIEW if issues else PASS), "verified_at": now,
            "generated_at": now, "coverage": coverage, "issues": list(dict.fromkeys(issues))}


def check_page(path, expected, mode, issues):
    if mode == "rebuild" or (mode == "build" and not path.exists()):
        write_text(path, expected)
    if not path.is_file():
        issues.append("缺少 index.html")
    elif path.read_text(encoding="utf-8-sig") != expected.replace("\r\n", "\n").replace("\r", "\n"):
        issues.append("index.html 与当前记录不一致，原页面已保留")
    else:
        return True
    return False


def pdf_coverage(path, item, issues):
    """Two matching lists can both omit the same scanned page."""
    try:
        from pypdf import PdfReader
    except ImportError:
        return None
    try:
        with path.open("rb") as stream:
            count = len(PdfReader(stream).pages)
    except Exception as error:
        # Different parser versions expose different exception types.
        issues.append(f"{path.name}：PDF 原件页数无法核对（{type(error).__name__}）")
        return False
    recorded = len(item.get("content_units") or [])
    if not count or count != recorded:
        issues.append(f"{path.name}：PDF 原件共 {count} 页，识读清单登记 {recorded} 页")
        return False
    return True


def coverage_for(folder, doc, issues):
    groups = doc.get("sections" if REPORT else "items", [])
    fields = [field for group in groups for field in group["fields"]]
    attachments = [a for field in fields for a in field.get("attachments", [])]
    files = set()
    complete = 0
    pdf_counts = Counter()
    for a in attachments:
        readable = False
        if a.get("path"):
            original = (folder / a["path"]).resolve()
            if original in files:
                issues.append(f"{a['name']}：多条附件登记共用原件路径")
            if (original.is_relative_to((folder / "attachments").resolve())
                    and original.is_relative_to(folder.resolve()) and original.is_file() and original.stat().st_size):
                files.add(original)
                readable = True
                if original.suffix.lower() == ".pdf":
                    checked = pdf_coverage(original, a, issues)
                    pdf_counts[{True: "matched", False: "failed", None: "not_checked"}[checked]] += 1
                    readable = checked is not False
        if readable and reading_complete(a, REPORT):
            complete += 1
    for path in (folder / "attachments").rglob("*"):
        if path.is_file() and path.resolve() not in files:
            issues.append(f"{path.relative_to(folder)}：未关联的附件原件")
    stats = {"listed": len(attachments), "downloaded": len(files), "ocr_complete": complete}
    coverage = {"attachments": stats}
    if pdf_counts:
        coverage["pdf_page_counts"] = dict(pdf_counts)
    if REPORT:
        coverage["sections"] = {tab["title"]: tab.get("status") == "已采集" and bool(tab["fields"])
                                for tab in groups}
    else:
        coverage.update(basic_information=bool(doc.get("basic")), scoring_page_attachments=stats,
                        evaluation_projects={"complete": domain.complete_indicators(doc),
                                             "expected": doc.get("expected_items"), "captured": len(groups)})
        if "补充说明" in TABS:
            coverage["supplementary"] = (doc.get("supplementary") or {}).get("confirmed") is True
    return coverage


def inspect_unit(folder, mode="verify", manifest=None, row=None):
    issues, coverage = [], {}
    try:
        doc = load(folder / "record.json")
        if manifest is not None:
            if not matches(doc, row, manifest["task"]):
                return result(["单位、任务年度、主体类型或上报版本与名录不一致，禁止套用名录重建"], {})
            if not row["has_detail"]:
                issues.append("本批次没有明细入口")
        if not REPORT:
            if (doc.get("unit_type") != ENTITY or not doc.get("task") or not doc.get("report_version")
                    or not doc.get("unit_name") or not doc.get("unit_code")):
                issues.append("缺少有效的任务、主体或上报版本")
            else:
                year(doc["task"])
            if manifest is None:
                issues.append("缺少评价名录，无法核对本批次任务")
        if REPORT and doc.get("entity_type") != ENTITY:
            return result(["编报主体类型不符"], {})
        if not isinstance(doc.get("issues", []), list):
            raise ValueError("issues 必须为数组")
        issues.extend(doc.get("issues", []))
        progress = folder / "latest-attempt.json"
        if progress.exists():
            latest = load(progress)
            if latest.get("captured_at") != doc.get("captured_at") or latest.get("issues"):
                issues.append("最近一次采集未完成或与归档时间不一致")
        coverage = coverage_for(folder, doc, issues)
        expected = domain.render(folder, doc, issues)
        source = folder / "source"
        try:
            checked = load(source / "portal-check.json")
            attempt_path = source / "portal-attempt.json"
            if attempt_path.exists():
                attempt = load(attempt_path)
                if (attempt.get("status") != "completed"
                        or checked.get("rechecked_at" if REPORT else "captured_at") != attempt["started_at"]):
                    issues.append("最近一次独立网页复核未完成")
            if manifest and not matches(checked, row, manifest["task"]):
                issues.append("网页复核任务或身份与名录不一致")
            domain.verify(folder, doc, checked, issues)
        except ERRORS as error:
            issues.append(f"独立网页复核缺失或格式无效：{error}")
        coverage["html_matches"] = check_page(folder / "index.html", expected, mode, issues)
        return result(issues, coverage)
    except ERRORS as error:
        return result([f"缺少校验材料或格式无效：{error}"], coverage)


def index_page(manifest, entries):
    hidden = {"", "操作", "单位代码", "标记", "复核得分", "复核结果认定", "上报日期", "材料"}
    visible = [(i, col) for i, col in enumerate(manifest["columns"]) if col not in hidden]
    labels = [name for _, name in visible]
    pos = labels.index("单位名称")
    labels.insert(pos + 1, "采集状态")
    rows = []
    for row, status, linked in entries:
        cells = [escape(row["cells"][i]) for i, _ in visible]
        if linked:
            cells[pos] = f'<a href="{quote(row["code"])}/index.html">{cells[pos]}</a>'
        cells.insert(pos + 1, escape(status))
        rows.append("<tr>" + "".join(f"<td>{cell}</td>" for cell in cells) + "</tr>")
    headings = "".join(f"<th>{escape(name)}</th>" for name in labels)
    counts = Counter(status for _, status, _ in entries)
    summary = " · ".join(f"{name} {n} 家" for name, n in counts.items())
    task = escape(manifest["task"])
    return (f'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{task}批次归档</title>'
            '<style>body{font:16px/1.6 "Microsoft YaHei",sans-serif;margin:3%;color:#183654}'
            'table{width:100%;border-collapse:collapse}th,td{padding:.6em;border:1px solid #cad6de}'
            'th{background:#15365b;color:white}tr:nth-child(even){background:#eef4fa}</style>'
            f'<h1>{task} · {ENTITY}</h1><p>目标 {len(entries)} 家 · {summary}</p>'
            f'<table><thead><tr>{headings}</tr></thead><tbody>{"".join(rows)}</tbody></table></html>')


def batch(root, mode, write):
    manifest = load_manifest(root)
    issues, entries = [], []
    for row in manifest["rows"]:
        if not row["eligible"]:
            continue
        folder = root / row["code"]
        if (folder / "record.json").is_file():
            report = inspect_unit(folder, mode, manifest, row)
        else:
            report = result(["缺少采集记录" if row["has_detail"] else "没有明细入口"], {},
                            "未采集" if row["has_detail"] else REVIEW)
        if write and folder.is_dir():
            write_json(folder / "verification.json", report)
        if report["status"] != PASS:
            issues.append(f'{row["code"]}：' + "；".join(report["issues"]))
        entries.append((row, report["status"], report["coverage"].get("html_matches", False)))
    targets = {row["code"] for row, _, _ in entries}
    for path in sorted(root.glob("*/record.json")):
        if path.parent.name not in targets:
            issues.append(f"{path.parent.name}：发现目标名录外的归档")
    if not entries:
        issues.append("名录中没有本次目标单位")
    check_page(root / "index.html", index_page(manifest, entries), mode, issues)
    return result(issues, {"total": manifest["total"], "eligible": len(entries),
                           "counts": dict(Counter(status for _, status, _ in entries))})


def main(command):
    parser = argparse.ArgumentParser(description="生成或独立核验离线归档")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--write-report", action="store_true")
    if command == "build":
        parser.add_argument("--rebuild", action="store_true", help="确认后显式重建已有页面")
    args = parser.parse_args()
    path = args.directory.resolve()
    write = command == "build" or args.write_report
    try:
        if command == "unit":
            manifest = row = None
            if (path.parent / "source" / "名录.json").is_file():
                manifest = load_manifest(path.parent)
                row = next((r for r in manifest["rows"] if r["code"] == path.name and r["eligible"]), None)
                if not row:
                    raise ValueError("单位目录未列入本次名录")
            report = inspect_unit(path, manifest=manifest, row=row)
        else:
            report = batch(path, "rebuild" if getattr(args, "rebuild", False) else command, write)
    except ERRORS as error:
        report = result([f"校验材料无效：{error}"], {})
    if write and path.is_dir():
        try:
            write_json(path / "verification.json", report)
        except OSError as error:
            report["status"] = REVIEW
            report["issues"].append(f"无法写入校验记录：{error}")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(report["status"] != PASS)
