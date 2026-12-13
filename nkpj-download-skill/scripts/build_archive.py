"""Generate missing pages. Existing pages require explicit --rebuild to replace."""
from archive import main

if __name__ == "__main__":
    raise SystemExit(main("build"))
