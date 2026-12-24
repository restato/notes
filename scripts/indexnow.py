#!/usr/bin/env python3
"""IndexNow 제출 스크립트.

sitemap.xml에 적힌 URL들을 IndexNow(api.indexnow.org)에 제출해
Bing·네이버·Yandex·Seznam·Yep 등 참여 검색엔진에 변경을 알린다.
(Google은 IndexNow에 참여하지 않는다.)

전제: 루트의 <키>.txt 파일이 배포되어
https://notes.restatolabs.com/<키>.txt 에서 키 값을 그대로 반환해야 한다.
키 파일이 배포되기 전에 제출하면 검증에 실패(403 등)할 수 있다.

사용법:
    python3 scripts/indexnow.py              # sitemap.xml의 모든 URL 제출
    python3 scripts/indexnow.py --dry-run    # 제출하지 않고 보낼 내용만 출력
    python3 scripts/indexnow.py URL [URL...] # 특정 URL만 제출 (새 글 발행 시 권장)
    python3 scripts/indexnow.py --check-key  # 키 파일이 배포됐는지 먼저 확인

응답 코드: 200 제출 접수, 202 접수(키 검증 대기), 400 잘못된 요청,
403 키 검증 실패, 422 URL/키 불일치, 429 너무 잦은 제출.
"""

import argparse
import json
import re
import sys
import subprocess
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = "notes.restatolabs.com"
ENDPOINT = "https://api.indexnow.org/indexnow"
BATCH_SIZE = 10_000  # IndexNow 한 번에 제출 가능한 최대 URL 수


def find_key() -> str:
    """루트에서 <32자 hex>.txt 키 파일을 찾아 키를 읽는다."""
    candidates = [
        p for p in ROOT.glob("*.txt") if re.fullmatch(r"[0-9a-f]{32}", p.stem)
    ]
    if len(candidates) != 1:
        sys.exit(
            f"키 파일을 찾을 수 없습니다 (후보 {len(candidates)}개). "
            "루트에 <키>.txt 파일이 하나 있어야 합니다."
        )
    key = candidates[0].read_text(encoding="utf-8").strip()
    if key != candidates[0].stem:
        sys.exit(f"키 파일 {candidates[0].name}의 내용과 파일명이 다릅니다.")
    return key


def sitemap_urls() -> list[str]:
    tree = ET.parse(ROOT / "sitemap.xml")
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = [el.text.strip() for el in tree.getroot().findall(".//sm:loc", ns) if el.text]
    if not urls:  # 네임스페이스가 없는 경우 대비
        urls = [el.text.strip() for el in tree.getroot().iter() if el.tag.endswith("loc") and el.text]
    return urls


def check_key(key: str) -> bool:
    url = f"https://{HOST}/{key}.txt"
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            body = resp.read().decode("utf-8", "replace").strip()
            ok = resp.status == 200 and body == key
            print(f"키 파일 확인: {url} -> {resp.status}, 내용 일치={body == key}")
            return ok
    except urllib.error.URLError as e:
        print(f"키 파일 확인 실패: {url} -> {e}")
        return False


def submit(key: str, urls: list[str], dry_run: bool) -> int:
    payload = {
        "host": HOST,
        "key": key,
        "keyLocation": f"https://{HOST}/{key}.txt",
        "urlList": urls,
    }
    if dry_run:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0
    req = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            print(f"제출 완료: {len(urls)}개 URL, 응답 {resp.status}")
            return 0
    except urllib.error.HTTPError as e:
        print(f"제출 실패: 응답 {e.code} {e.reason}", file=sys.stderr)
        return 1
    except urllib.error.URLError as e:
        print(f"제출 실패: {e}", file=sys.stderr)
        return 1


def changed_urls(paths: list[str]) -> list[str]:
    """Only public root content changes; never notify every scheduled rebuild."""
    names = set()
    for path in paths:
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*\.html", path) and path not in {"404.html","search.html"}:
            names.add(path)
    if not names:
        return []
    # A new or revised article also changes the navigation pages.
    names.update({"index.html", "archive.html"})
    return [f"https://{HOST}/" if n == "index.html" else f"https://{HOST}/{n}" for n in sorted(names)]


def git_changed_urls(before: str) -> list[str]:
    if not re.fullmatch(r"[0-9a-f]{40}", before) or before == "0"*40:
        return []
    # A fetch may be needed for a multi-commit push with a shallow checkout.
    if subprocess.run(["git","cat-file","-e",before+"^{commit}"],cwd=ROOT,
                      stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
        subprocess.run(["git","fetch","--depth=1","origin",before],cwd=ROOT,check=True)
    output = subprocess.check_output(["git","diff","--name-only","-z","--no-renames",before,"HEAD"],cwd=ROOT)
    return changed_urls(output.decode("utf-8").split("\0"))


def main() -> int:
    parser = argparse.ArgumentParser(description="IndexNow URL 제출")
    parser.add_argument("urls", nargs="*", help="제출할 URL (생략하면 sitemap.xml 전체)")
    parser.add_argument("--dry-run", action="store_true", help="제출하지 않고 내용만 출력")
    parser.add_argument("--check-key", action="store_true", help="키 파일 배포 여부만 확인")
    parser.add_argument("--changed-since", help="지정 커밋과 HEAD 사이 변경된 공개 HTML만 제출")
    args = parser.parse_args()

    key = find_key()
    if args.check_key:
        return 0 if check_key(key) else 1

    if args.changed_since and args.urls:
        parser.error("--changed-since와 직접 URL 목록은 동시에 사용할 수 없습니다.")
    urls = git_changed_urls(args.changed_since) if args.changed_since else (args.urls or sitemap_urls())
    if not urls:
        print("변경된 공개 HTML 없음. 제출하지 않습니다.")
        return 0
    bad = [u for u in urls if not u.startswith(f"https://{HOST}/") and u != f"https://{HOST}"]
    if bad:
        sys.exit(f"이 호스트의 URL이 아닙니다: {bad}")

    if not args.dry_run and not check_key(key):
        print("키 파일이 아직 배포되지 않은 것 같습니다. 배포 후 다시 실행하세요.", file=sys.stderr)
        return 1

    for i in range(0, len(urls), BATCH_SIZE):
        rc = submit(key, urls[i : i + BATCH_SIZE], args.dry_run)
        if rc != 0:
            return rc
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
