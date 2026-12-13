"""Build standalone skills from shared code. No installed skill imports the repo."""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"


def packages():
    for prefix in ("", "hz"):
        entity = "汇总部门" if prefix else "基层单位"
        for kind in ("bg", "pj"):
            report = kind == "bg"
            target = ROOT / f"{prefix}nk{kind}-download-skill" / "scripts"
            yield target.parent / "references/workflow.md", (SRC / "workflow.md").read_text(encoding="utf8")
            source = SRC / ("report" if report else "evaluation")
            tabs = (["基本信息录入", "部门内部控制情况" if prefix else "单位内部控制情况"]
                    if report else ["基本信息", "评价指标打分"] + ([] if prefix else ["补充说明"]))
            config = (f'ENTITY = "{entity}"\nREPORT = {report}\nTABS = {tabs!r}\n'
                      'SUMMARY = ENTITY == "汇总部门"\n')
            yield target / "config.py", config
            for folder in (SRC / "common", source):
                for path in sorted(folder.iterdir()):
                    if path.suffix not in (".js", ".py"):
                        continue
                    content = path.read_text(encoding="utf8")
                    name = path.name
                    if path.suffix == ".js":
                        if name == "portal_detail.js":
                            for part in ("helpers", "stages"):
                                marker = ("  " if part == "helpers" else "    ") + "// @domain_" + part
                                content = content.replace(marker, (source / (part + ".inc")).read_text(encoding="utf8").rstrip())
                        name = name.replace("portal_", "report_" if report else "evaluation_")
                        content = (content.replace("__ENTITY__", entity)
                                   .replace("__SECOND_TAB__", tabs[1])
                                   .replace("__IS_REPORT__", str(report).lower()))
                    yield target / name, content


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    stale = []
    check = parser.parse_args().check
    for path, content in packages():
        if path.exists() and path.read_text(encoding="utf8") == content:
            continue
        if check:
            stale.append(str(path.relative_to(ROOT)))
        else:
            path.write_bytes(content.encode("utf8"))
    if stale:
        raise SystemExit("需要重新同步\n" + "\n".join(stale))
