#!/usr/bin/env python3
"""Version shared assets in the Pages artifact without touching source on every release."""
import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ("style.css", "blog.js")


def stamp(root):
    version = hashlib.sha256(b"".join((root / name).read_bytes() for name in ASSETS)).hexdigest()[:12]
    # Update only shared asset attributes, including legacy references without a query.
    pattern = re.compile(r'((?:href|src)=["\'])(style\.css|blog\.js)(?:\?v=[^"\']*)?(["\'])')
    changed = 0
    for path in root.glob("*.html"):
        old = path.read_text(encoding="utf-8")
        new = pattern.sub(lambda m: f"{m[1]}{m[2]}?v={version}{m[3]}", old)
        if old != new:
            path.write_text(new, encoding="utf-8")
            changed += 1
    return version, changed


if __name__ == "__main__":
    version, changed = stamp(ROOT)
    print(f"공통 자산 버전 {version}: HTML {changed}개 갱신")
