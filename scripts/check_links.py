#!/usr/bin/env python3
"""내부 링크 검사: HTML의 href/src가 실제 파일로 이어지는지 확인."""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
bad = []
for html in ROOT.glob("*.html"):
    text = html.read_text(encoding="utf-8", errors="ignore")
    for m in re.finditer(r'(?:href|src)="([^"]+)"', text):
        url = m.group(1).split("#")[0].split("?")[0]
        if not url or "'" in url or " " in url or url.startswith(("http://", "https://", "mailto:", "data:", "javascript:")):
            continue
        target = ROOT / url.lstrip("/")
        if url.endswith("/"):
            target = target / "index.html"
        if not target.exists():
            bad.append(f"{html.name}: {m.group(1)}")
if bad:
    print("깨진 내부 링크:")
    print("\n".join(sorted(set(bad))))
    sys.exit(1)
print("내부 링크 이상 없음")
