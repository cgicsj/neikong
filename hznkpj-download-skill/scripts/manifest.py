"""Roster validation shared by collection, resumption and offline reconciliation."""
import re

from config import ENTITY, REPORT
from storage import load


def year(task):
    match = re.search(r"(?<!\d)(\d{4})\s*年", task)
    if not match:
        raise ValueError("任务缺少明确年度")
    return match[1]


def validate(manifest):
    rows = manifest["rows"]
    task = manifest["task"]
    year(task)
    if not re.search("报告|编报" if REPORT else "评价", task):
        raise ValueError("名录业务类型与技能不一致")
    if manifest.get("unit_type") != ENTITY:
        raise ValueError(f"名录缺少或不符合主体类型「{ENTITY}」，请重新采集本批次名录")
    if len(rows) != manifest["total"] or len({r["code"].casefold() for r in rows}) != len(rows):
        raise ValueError("名单数量不一致或存在重复单位代码")
    columns = [name.strip() for name in manifest["columns"]]
    if columns[:4] == ["", "序号", "", "序号"] and rows and all(
            len(row["cells"]) == len(columns) - 2 for row in rows):
        columns = columns[2:]
    required = ("单位名称", "单位代码", "单位类型", "上报日期", "操作")
    if any(columns.count(name) != 1 for name in required):
        raise ValueError("无法唯一确认名录列名，请回到系统重新采集名录")
    indexes = {name: columns.index(name) for name in required}
    for index, row in enumerate(rows):
        if "page_size" in manifest:
            size = manifest["page_size"]
            if type(size) is not int or size <= 0 or row.get("page") != index // size + 1:
                raise ValueError("名录分页或顺序与每页行数不符")
        code = row["code"]
        if (not re.fullmatch(r"[A-Za-z0-9_-]+", code) or code.casefold() == "source"
                or re.fullmatch(r"(?i)CON|PRN|AUX|NUL|COM\d|LPT\d", code)):
            raise ValueError("单位代码不适合作为本地目录名")
        cells = row["cells"]
        if (len(cells) != len(columns) or cells[indexes["单位代码"]] != code
                or not row["name"].strip() or cells[indexes["单位名称"]] != row["name"]
                or cells[indexes["单位类型"]] not in {ENTITY, ENTITY[:2]}
                or (REPORT or "更多" in cells[indexes["操作"]]) is not row["eligible"]
                or ("查看明细" in cells[indexes["操作"]]) is not row["has_detail"]):
            raise ValueError(f"{code}：名录表头、主体或操作列不匹配")
        row["report_version"] = cells[indexes["上报日期"]] or None
        row["column_indexes"] = indexes
        if not REPORT and "复核得分" in columns:
            row["reviewRecorded"] = bool(re.fullmatch(r"\d+(?:\.\d+)?", cells[columns.index("复核得分")].strip()))
    manifest["columns"] = columns
    return manifest


def load_manifest(root):
    manifest = validate(load(root / "source" / "名录.json"))
    for row in manifest["rows"]:
        folder = root / row["code"]
        if folder.resolve() != folder.absolute():
            raise ValueError("单位目录指向其他位置")
    return manifest


def matches(doc, row, task):
    if not doc or any(doc.get(key) != row[field] for key, field in (
            ("unit_code", "code"), ("unit_name", "name"), ("report_version", "report_version"))):
        return False
    if "report_version" not in doc:
        return False
    if REPORT:
        return (doc.get("year") == year(task) and doc.get("entity_type") == ENTITY
                and doc.get("task", task) == task and doc.get("unit_type", ENTITY) == ENTITY)
    return doc.get("task") == task and doc.get("unit_type") == ENTITY


def reusable(doc, row, task):
    return bool(row["report_version"] and matches(doc, row, task))
