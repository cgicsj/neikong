"""Shared download attribution, hashing and local file checks."""
import hashlib
from pathlib import Path
import re
import shutil
import time
from tempfile import NamedTemporaryFile

def files_in(folder):
    result = {}
    for file in folder.iterdir():
        if file.is_file():
            info = file.stat()
            if info.st_size and file.suffix.lower() != ".crdownload":
                result[file] = (info.st_size, info.st_mtime_ns)
    return result


def download_name(path):
    # Chrome inserts a counter just before the original extension.
    return re.sub(r" \(\d+\)$", "", path.stem) + path.suffix


def digest(path):
    checksum = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            checksum.update(block)
    return checksum.hexdigest()


def archive_download(item, destination, downloads, before, index):
    clean_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", item["name"]).rstrip(" .")
    expected_names = {item["name"], clean_name}
    previous = None
    for _ in range(60):
        current = files_in(downloads)
        exact = []
        renamed = []
        for path, signature in current.items():
            if before.get(path) == signature:
                continue
            if path.name in expected_names:
                exact.append(path)
            elif download_name(path) in expected_names:
                renamed.append(path)
        candidates = exact + renamed
        if len(candidates) > 1:
            raise RuntimeError("发现多个同名下载，无法确认唯一原件")
        if len(candidates) == 1:
            source = candidates[0]
            match = (source, current[source])
            if previous == match and not any(downloads.glob("*.crdownload")):
                break
            previous = match
        else:
            previous = None
        time.sleep(0.5)
    else:
        raise RuntimeError("未确认本次单件下载，须核对浏览器下载记录")
    attachment_dir = destination / "attachments"
    if not attachment_dir.resolve().is_relative_to(destination.resolve()):
        raise ValueError("附件目录越界")
    # The first project can include a download before any unit checkpoint exists.
    attachment_dir.mkdir(parents=True, exist_ok=True)
    filename = Path(clean_name)
    checksum = digest(source)
    target = attachment_dir / f"{index:03d}-{filename.stem[:95]}-{checksum[:12]}{filename.suffix}"
    if not target.exists():
        with NamedTemporaryFile(dir=attachment_dir, delete=False) as handle:
            temporary = Path(handle.name)
        try:
            shutil.copyfile(source, temporary)
            if digest(temporary) != checksum:
                raise RuntimeError("附件复制后哈希不一致")
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    if digest(target) != checksum:
        raise RuntimeError("本地已有附件与本次下载哈希不一致")
    item.update(path=target.relative_to(destination).as_posix(), sha256=checksum,
                size=target.stat().st_size, status="原件已归档，格式与全文待识读")


def reusable_file(folder, item):
    path = item.get("path")
    if not path or not item.get("sha256"):
        return False
    original = (folder / path).resolve()
    return (original.is_relative_to((folder / "attachments").resolve()) and original.is_file()
            and original.stat().st_size > 0 and original.is_relative_to(folder.resolve()) and digest(original) == item["sha256"].lower())


def reading_complete(item, report):
    units = item.get("content_units")
    parts = item.get("text_parts")
    return (item.get("text_status" if report else "status") in {"识读完成", "全文已提取"}
            and isinstance(units, list) and bool(units) and isinstance(parts, list)
            and all(isinstance(unit, str) and unit.strip() for unit in units)
            and len(set(units)) == len(units)
            and units == [part.get("location") for part in parts]
            and all(isinstance(part.get("text"), str)
                    and (part["text"].strip() or part.get("blank") is True) for part in parts))
