"""Collect visible records using a BrowserSkill session. No HTML is written."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import subprocess
import time

from attachment import archive_download, files_in, reusable_file
from config import ENTITY, REPORT, SUMMARY, TABS
from manifest import load_manifest, matches, reusable, validate, year
from storage import load, write_json
if not REPORT:
    from domain import complete_indicators, final_score, indicator_field


class Browser:
    def __init__(self, session):
        self.session = session
        self.context = None

    def request(self, *args, timeout=100):
        bsk_bin = shutil.which("bsk") or "bsk"
        call = subprocess.run([bsk_bin, *args, "--session", self.session, "--json"],
                              capture_output=True, encoding="utf-8", timeout=timeout)
        try:
            reply = json.loads(call.stdout)
        except ValueError as error:
            detail = call.stderr.strip() or "未返回有效 JSON"
            raise RuntimeError(f"浏览器工具退出码 {call.returncode}：{detail}") from error
        if not isinstance(reply, dict) or call.returncode and reply.get("ok"):
            raise RuntimeError(f"浏览器工具返回异常，退出码 {call.returncode}")
        return reply

    def evaluate(self, expression, selector="form.ivu-form"):
        guard = json.dumps([{"target": selector, "field": "exists", "equals": True}])
        for _ in range(2):
            if self.context is None:
                reply = self.request("cooperate", "sync", "--settle")
                if not reply.get("context_id") and "frame is not responding" in reply.get("message", ""):
                    time.sleep(2)
                    reply = self.request("cooperate", "sync", "--settle")
                self.context = reply.get("context_id")
                if not self.context:
                    raise RuntimeError(reply.get("message", "浏览器控制同步失败"))
            reply = self.request("evaluate", expression, "--context", self.context,
                                 "--expect", guard, "--timeout", "2m", timeout=135)
            if reply.get("ok"):
                return reply["value"]
            data = reply.get("data", {})
            if data.get("phase") == "control" and data.get("effect_state") == "none":
                self.context = None
                continue
            if data.get("effect_state") == "unknown":
                raise RuntimeError("浏览器操作结果不明，需核对现场，避免重复下载")
            error = reply.get("error", {})
            raise RuntimeError(error.get("text") or reply.get("message") or "浏览器未完成读取")
        raise RuntimeError("浏览器控制上下文未恢复")

    def wait_for(self, selector, text=None, field="text"):
        fields = json.dumps([{"key": "value", "read": field}])
        deadline = time.monotonic() + 28
        while time.monotonic() < deadline:
            reply = self.request("read", "--selector", selector, "--fields-json", fields)
            values = [item["values"].get("value") for item in reply.get("items", [])]
            if any(isinstance(value, str) and (text is None or text in value) for value in values):
                return
            time.sleep(0.45)
        raise RuntimeError("等待页面数据超时，已保留本地采集进度")


def complete_project(item, folder):
    if not item["fields"] or final_score(item) == "—":
        return False
    for field in map(indicator_field, item["fields"]):
        kind = field.get("kind")
        if kind == "attachment":
            if field["list_confirmed"] is not True or any(
                    not reusable_file(folder, attachment) for attachment in field["attachments"]):
                return False
        elif kind == "applicability":
            if not field["applicability"]:
                return False
        elif kind == "unclassified" or "answers" in field and not field["answers"]:
            return False
    return True


def ready(record, folder):
    if record.get("issues"):
        return False
    if REPORT:
        sections = record.get("sections", [])
        return ([tab.get("title") for tab in sections] == TABS
                and all(tab.get("status") == "已采集" and tab["fields"] for tab in sections)
                and all(reusable_file(folder, a) for tab in sections
                        for field in tab["fields"] for a in field.get("attachments", [])))
    return (record.get("basic") and complete_indicators(record)
            and (SUMMARY or (record.get("supplementary") or {}).get("confirmed") is True)
            and all(complete_project(item, folder) for item in record["items"]))


def wait_attachment(step, page, previous=None, closing=False):
    deadline = time.monotonic() + 45
    stable = None
    stable_since = None
    while time.monotonic() < deadline:
        state = step("read").get("attachment_state")
        if closing and state is None:
            return None
        if not closing and state:
            if not state["containsEvidence"]:
                raise ValueError("弹窗材料标题与当前题目不一致")
            entries = state["entries"]
            empty = state["empty"] and page == 1 and not entries
            if state["page"] == page and not state["busy"] and (empty or entries and all(a["name"] for a in entries)):
                signature = ([(entry["name"], entry["metadata"]) for entry in entries], empty)
                now = time.monotonic()
                if signature != previous:
                    if signature != stable:
                        stable, stable_since = signature, now
                    elif now - stable_since >= (8 if empty else 0.6):
                        return state, signature
                    time.sleep(0.25)
                    continue
        stable = None
        time.sleep(0.25)
    raise ValueError("附件弹窗未关闭" if closing else f"附件清单第 {page} 页加载未确认")


def collect_files(stage, item, prior_fields, folder, downloads, verify, record, checkpoint, file_offset):
    upload_index = -1
    for field_index, field in enumerate(item["fields"]):
        if field.get("kind") != "attachment":
            continue
        upload_index += 1
        expected_names = field.pop("expected_names", [])
        prior_files = []
        for fields in prior_fields:
            if field_index < len(fields):
                previous = fields[field_index]
                if (previous.get("evidence") == field.get("evidence")
                        and previous.get("path") == field.get("path")
                        and previous.get("label") == field.get("label")):
                    prior_files.append(previous.get("attachments", []))

        def step(action, **params):
            result = stage("attachment", attachment={
                "action": action, "field": upload_index, "project": item["title"],
                "evidence": field["evidence"], **params,
            })
            if result["issues"] and not result.get("download_requested"):
                raise ValueError(f"{item['title']} / {field['evidence']}：" + "；".join(result["issues"]))
            return result

        if REPORT and field.get("direct"):
            for index, entry in enumerate(field["attachments"]):
                file_offset += 1
                if verify:
                    continue
                prior = next((files[index] for files in prior_files if index < len(files)
                              and all(files[index].get(k) == entry[k] for k in ("name", "metadata", "page"))
                              and reusable_file(folder, files[index])), None)
                if prior:
                    field["attachments"][index] = {**prior, **entry}
                    continue
                before = files_in(downloads)
                if not step("cover", index=index, entry=entry).get("download_requested"):
                    raise RuntimeError("签章下载状态待确认")
                archive_download(entry, folder, downloads, before, file_offset)
                entry["download_status"] = "已下载"
                checkpoint()
            continue
        step("open")
        page = 1
        previous_page = None
        while True:
            view, signature = wait_attachment(step, page, previous_page)
            for index, entry in enumerate(view["entries"]):
                entry_offset = len(field["attachments"])
                field["attachments"].append(entry)
                file_offset += 1
                if verify:
                    continue
                reusable = next((files[entry_offset] for files in prior_files
                                 if entry.get("metadata") and entry_offset < len(files)
                                 and all(files[entry_offset].get(key) == entry[key]
                                         for key in ("name", "page", "metadata"))
                                 and reusable_file(folder, files[entry_offset])), None)
                if reusable:
                    field["attachments"][-1] = {**reusable, **entry}
                    continue
                before = files_in(downloads)
                requested = step("download", page=page, index=index, entry=entry)
                if requested.get("download_requested") is not True:
                    raise RuntimeError("未确认单件下载操作")
                try:
                    archive_download(entry, folder, downloads, before, file_offset)
                except RuntimeError as error:
                    raise RuntimeError(f"{item['title']} / {field['evidence']} / {entry['name']}：{error}") from error
                if REPORT:
                    entry["download_status"] = "已下载"
                checkpoint()
                if requested["issues"]:
                    raise ValueError("原件已下载，但页面状态待核实：" + "；".join(requested["issues"]))
            if not view["next"]:
                break
            step("next", page=page)
            previous_page = signature
            page += 1
        actual_names = [entry["name"] for entry in field["attachments"]]
        if expected_names and sorted(expected_names) != sorted(actual_names):
            record["issues"].append(f"{item['title']} / {field['evidence']}：题面附件列表与弹窗不一致")
        field["list_confirmed"] = True
        if not step("close").get("dialog_closed"):
            wait_attachment(step, page, closing=True)
        checkpoint()
    return file_offset


def read_report_tab(stage, tab):
    # Hidden Chromium tabs can throttle in-page timers to one tick per minute.
    # Poll from the driver and never repeat the navigation click.
    deadline = time.monotonic() + 155
    first = True
    last = None
    since = None
    while time.monotonic() < deadline:
        part = stage("tab", tab=tab, switchTab=first)
        first = False
        if part["issues"]:
            return part
        fields = part.get("fields")
        now = time.monotonic()
        if fields and fields == last:
            empty = any(f.get("direct") and not f["attachments"] for f in fields)
            if now - since >= (65 if empty else 0.6):
                return part
        else:
            since = now
            last = fields
        time.sleep(1 if not fields else 0.7)
    raise ValueError(f"{tab} 尚未稳定，{part.get('pending', '请核对签章及字段')}")


def projects(stage, record, browser, row):
    if REPORT:
        for tab in TABS:
            part = read_report_tab(stage, tab)
            if part["issues"] or not part.get("fields"):
                raise ValueError(f"{tab} 采集不完整：" + "；".join(part["issues"]))
            section = {"title": tab, "status": "采集中", "fields": part["fields"]}
            record["sections"].append(section)
            yield section
            section["status"] = "已采集"
        return

    browser.wait_for(".ivu-collapse-item table input", row["name"], "value")
    basic = stage("basic")
    if basic["issues"] or not basic["basic"]:
        raise ValueError("基本信息未确认：" + "；".join(basic["issues"]))
    record["basic"] = basic["basic"]
    scores = stage("scores")
    if scores["issues"]:
        raise ValueError(scores["issues"][0])
    browser.wait_for(".titleSection", "评价指标打分")
    browser.wait_for(".tiWrap .pc-container.showTopic")
    while True:
        offset = len(record["items"])
        part = stage("items", offset=offset)
        if not part["items"]:
            raise ValueError("未读到评价项目：" + "；".join(part["issues"]))
        for key in ("expected_items", "score_summary", "indicator_plan"):
            if offset == 0:
                record[key] = part[key]
            elif part[key] != record[key]:
                raise ValueError("同一单位的指标目录或汇总得分发生变化")
        record["issues"].extend(part["issues"])
        item = part["items"][0]
        record["items"].append(item)
        yield item
        if len(record["items"]) >= record["expected_items"]:
            break
    if not complete_indicators(record):
        raise ValueError("评价项目与系统目录不一致")
    if not SUMMARY:
        extra = stage("supplementary")
        record["supplementary"] = extra.get("supplementary")
        record["issues"].extend(extra["issues"])
        if not (record["supplementary"] or {}).get("confirmed"):
            raise ValueError("补充说明未确认采集")


PREFIX = "report" if REPORT else "evaluation"


def script(name):
    return Path(__file__).with_name(f"{PREFIX}_{name}.js").read_text(encoding="utf-8")


def run(batch, session, downloads, limit=None, verify=False, unit=None):
    manifest = load_manifest(batch)
    task = manifest["task"]
    browser = Browser(session)
    detail = script("detail")
    rows = [row for row in manifest["rows"] if row["eligible"] and row["has_detail"]
            and (unit is None or row["code"] == unit)]
    if not rows:
        raise ValueError("本次名录无匹配的可采集单位")
    failed = False
    attempted = 0
    for row in rows:
        if limit is not None and attempted >= limit:
            break
        code = row["code"]
        folder = batch / code
        output = folder / "record.json"
        old = load(output) if output.exists() else {}
        if output.exists() and not matches(old, row, task):
            print(f"{code}：已有记录身份或版本不匹配，请使用新批次目录")
            failed = True
            continue
        if verify and (not old or not ready(old, folder)):
            print(f"{code}：请先采齐同一版本的页签及原件")
            failed = True
            continue
        progress = folder / "latest-attempt.json"
        latest = load(progress) if progress.exists() and not verify else {}
        current = not latest or (not latest.get("issues") and latest.get("captured_at") == old.get("captured_at"))
        if not verify and current and reusable(old, row, task) and ready(old, folder):
            continue
        attempted += 1
        target = folder / "source" / "portal-check.json" if verify else output
        progress = target.with_name("latest-attempt.json")
        priors = []
        if not verify:
            # Retain the last usable checkpoint if a later attempt stops on an earlier tab.
            resume_file = progress.with_name("resume-files.json")
            previous = load(resume_file) if resume_file.exists() else {}
            for doc in [latest, previous, old]:
                if reusable(doc, row, task):
                    priors.append(doc)
            if priors:
                def saved_count(doc):
                    return sum(bool(a.get("path")) for item in doc.get("sections" if REPORT else "items", [])
                               for field in item.get("fields", []) for a in field.get("attachments", []))
                best = max(priors, key=saved_count)
                if best is latest and saved_count(best) > saved_count(previous):
                    write_json(resume_file, best)
        started = datetime.now(timezone.utc).isoformat()
        attempt_file = target.with_name("portal-attempt.json")
        if verify:
            write_json(attempt_file, {"started_at": started, "status": "started"})
        record = dict(task=task, unit_type=ENTITY, unit_code=code, unit_name=row["name"],
                      report_version=row["report_version"], issues=[], captured_at=started)
        if REPORT:
            record.update(entity_type=ENTITY, year=year(task), sections=[])
            if verify:
                record["rechecked_at"] = started
        else:
            record["items"] = []

        def stage(name, selector=".content_top", **options):
            args = json.dumps({"row": row, "task": task, "stage": name, **options}, ensure_ascii=False)
            return browser.evaluate(f"({detail})({args})", selector)

        def checkpoint():
            write_json(progress, record)

        opened = uncertain = False
        try:
            result = stage("open", "form.ivu-form")
            if result["issues"]:
                raise ValueError(result["issues"][0])
            opened = True
            browser.wait_for(".content_top", row["name"])
            offset = 0
            for i, item in enumerate(projects(stage, record, browser, row)):
                prior_fields = []
                for prior in priors:
                    groups = prior.get("sections" if REPORT else "items", [])
                    if (prior.get("indicator_plan") == record.get("indicator_plan") and i < len(groups)
                            and groups[i]["title"] == item["title"]):
                        prior_fields.append(groups[i]["fields"])
                offset = collect_files(stage, item, prior_fields, folder, downloads, verify,
                                       record, checkpoint, offset)
                checkpoint()
            if not REPORT and not verify and not ready(record, folder):
                raise ValueError("评价题型、得分或附件存在缺项，请核对原始页面")
            if record["issues"]:
                raise ValueError("本次读取存在缺项")
            checkpoint()
            write_json(target, record)
            if not verify:
                resume_file.unlink(missing_ok=True)
            if verify:
                write_json(attempt_file, {"started_at": started, "status": "completed"})
            print(f"{code}：已保存 {target.name}", flush=True)
        except (ValueError, KeyError, TypeError, RuntimeError, subprocess.TimeoutExpired, OSError) as error:
            failed = True
            uncertain = isinstance(error, (RuntimeError, subprocess.TimeoutExpired, OSError))
            record["issues"].append(str(error))
            checkpoint()
            print(f"{code}：待复核，{error}", flush=True)
        finally:
            if opened and not uncertain:
                try:
                    uncertain = bool(stage("close", "body")["issues"])
                except (RuntimeError, subprocess.TimeoutExpired, OSError):
                    uncertain = True
        if uncertain:
            print("浏览器状态待核实，已停止本次采集")
            return 1
    return int(failed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("batch", type=Path)
    parser.add_argument("--session", required=True)
    parser.add_argument("--downloads", type=Path)
    parser.add_argument("--limit", type=int)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--list", action="store_true")
    mode.add_argument("--verify", action="store_true")
    parser.add_argument("--unit")
    args = parser.parse_args()
    if args.list:
        manifest = validate(Browser(args.session).evaluate(f"({script('list')})()"))
        path = args.batch / "source" / "名录.json"
        if path.exists() and validate(load(path)) != manifest:
            raise ValueError("已有名录与本次查询结果不同，请使用新批次目录")
        write_json(path, manifest)
        print(f"名录共 {manifest['total']} 家{ENTITY}", flush=True)
        return 0
    if not args.verify and (not args.downloads or not args.downloads.is_dir()):
        parser.error("采集需要 --downloads 指向实际下载目录")
    if args.limit is not None and args.limit < 1:
        parser.error("--limit 必须为正数")
    return run(args.batch.resolve(), args.session, args.downloads, args.limit, args.verify, args.unit)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, KeyError, TypeError, OSError, RuntimeError, subprocess.TimeoutExpired) as error:
        print(f"采集未完成：{error}")
        raise SystemExit(1)
