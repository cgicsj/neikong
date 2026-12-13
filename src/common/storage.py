"""Strict JSON parsing and atomic UTF-8 writes."""
import json
from pathlib import Path
from tempfile import NamedTemporaryFile


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"JSON 字段重复：{key}")
        result[key] = value
    return result


def reject_constant(value):
    raise ValueError(f"JSON 不支持非有限数值：{value}")


def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"),
                          object_pairs_hook=unique_object, parse_constant=reject_constant)
    except ValueError as error:
        raise ValueError(f"{path.name}：{error}") from error


def write_text(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        try:
            stream.write(content.encode("utf-8"))
            stream.close()
            Path(stream.name).replace(path)
        finally:
            stream.close()
            Path(stream.name).unlink(missing_ok=True)


def write_json(path, obj):
    write_text(path, json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n")
