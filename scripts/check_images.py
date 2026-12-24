#!/usr/bin/env python3
"""발행 전 이미지 무결성 검사.

- 글 본문 <img> 및 <picture><source> 파일 경로/쿼리/alt 확인
- SVG XML, 양의 고유 크기 및 viewBox, 중복/미정의 내부 참조 확인
- PNG/GIF/JPEG/WebP 실제 디코딩 (Pillow 설치 시, 모든 프레임)
- --require-pillow 로 CI에서 래스터 디코딩도 반드시 시행

이 검사는 파일·구조 손상만 검출한다. 글리프/겹침/잘림이나 특정 기기의
렌더링·네트워크 상태를 보장하는 시각 검수는 별도로 수행해야 한다.
"""
import argparse
import collections
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
SVG_NS = "http://www.w3.org/2000/svg"
RASTER_EXTS = {".png", ".gif", ".jpg", ".jpeg", ".webp"}
LOCAL_EXTS = RASTER_EXTS | {".svg"}
REF_RE = re.compile(r"url\(\s*['\"]?#([\w.:-]+)['\"]?\s*\)")


class ImageRefs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.article = False
        self.picture_depth = 0
        self.refs = []
        self.missing_alts = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "meta" and a.get("property") == "og:type" and a.get("content") == "article":
            self.article = True
        if tag == "picture":
            self.picture_depth += 1
        if tag == "img" or (tag == "source" and self.picture_depth):
            if tag == "img" and not a.get("alt", "").strip():
                self.missing_alts += 1
            if a.get("src"):
                self.refs.append(a["src"])
            # The site's images are local paths; data URLs are not supported.
            if a.get("srcset"):
                for part in a["srcset"].split(","):
                    url = part.strip().split()
                    if url:
                        self.refs.append(url[0])
            if tag == "img" and not (a.get("src") or a.get("srcset")):
                self.refs.append("")

    def handle_endtag(self, tag):
        if tag == "picture":
            self.picture_depth = max(0, self.picture_depth - 1)


def local_image(root, url):
    parts = urlsplit(url)
    if not url or parts.scheme or parts.netloc or not parts.path:
        raise ValueError("본문 그림은 저장소 내 이미지여야 합니다")
    path = (root / unquote(parts.path).lstrip("/")).resolve()
    if not path.is_relative_to(root.resolve() / "images"):
        raise ValueError("images/ 밖의 파일")
    if path.suffix.lower() not in LOCAL_EXTS:
        raise ValueError("지원하지 않는 이미지 형식")
    if not path.is_file():
        raise ValueError("파일 없음 (대소문자 확인)")
    return path


def positive_size(value):
    if not value or not re.fullmatch(r"(?:\d+(?:\.\d*)?|\.\d+)(?:px)?", value):
        return False
    return float(value.removesuffix("px")) > 0


def check_svg(path):
    source = path.read_text(encoding="utf-8")
    root = ET.fromstring(source)
    if root.tag != f"{{{SVG_NS}}}svg":
        raise ValueError("SVG 루트 네임스페이스 오류")
    # Explicit size avoids iOS Safari's intrinsic size issues.
    if not positive_size(root.get("width")) or not positive_size(root.get("height")):
        raise ValueError("SVG width/height에 양의 숫자 필요")
    vb = re.split(r"[\s,]+", root.get("viewBox", "").strip())
    try:
        nums = [float(value) for value in vb]
    except ValueError:
        nums = []
    if len(nums) != 4 or nums[2] <= 0 or nums[3] <= 0 or any(not abs(n) < float("inf") for n in nums):
        raise ValueError("SVG viewBox에는 유한한 x y와 양의 width height 필요")
    counts = collections.Counter(el.get("id") for el in root.iter() if el.get("id"))
    duplicates = [key for key, count in counts.items() if count > 1]
    if duplicates:
        raise ValueError(f"SVG 중복 id: {', '.join(duplicates)}")
    refs = set(REF_RE.findall(source))
    for el in root.iter():
        for attr in ("href", "{http://www.w3.org/1999/xlink}href"):
            val = el.get(attr)
            if val and val.startswith("#"):
                refs.add(val[1:])
    missing = sorted(refs - counts.keys())
    if missing:
        raise ValueError(f"SVG 미정의 참조: {', '.join(missing)}")


def check_raster(path, image):
    # verify() catches format/CRC errors; loading each frame catches truncated
    # or invalid pixel data, including animated GIF frames after the first.
    with image.open(path) as im:
        im.verify()
    with image.open(path) as im:
        if im.width <= 0 or im.height <= 0:
            raise ValueError("이미지 크기 오류")
        for i in range(getattr(im, "n_frames", 1)):
            im.seek(i)
            im.load()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--require-pillow", action="store_true")
    args = parser.parse_args()
    try:
        from PIL import Image
    except ImportError:
        Image = None
        if args.require_pillow:
            print("Pillow 필요: python3 -m pip install Pillow", file=sys.stderr)
            return 2
    bad = []
    articles = 0
    refs = 0
    for page in sorted(ROOT.glob("*.html")):
        scanner = ImageRefs()
        scanner.feed(page.read_text(encoding="utf-8"))
        if not scanner.article:
            continue
        articles += 1
        if not scanner.refs:
            bad.append(f"{page.name}: 본문 그림 없음")
        if scanner.missing_alts:
            bad.append(f"{page.name}: alt 없는 본문 그림 {scanner.missing_alts}개")
        for ref in scanner.refs:
            refs += 1
            try:
                local_image(ROOT, ref)
            except ValueError as exc:
                bad.append(f"{page.name}: {ref}: {exc}")

    counts = collections.Counter()
    for path in sorted((ROOT / "images").rglob("*")):
        if not path.is_file():
            continue
        ext = path.suffix.lower()
        try:
            if ext == ".svg":
                check_svg(path)
                counts["SVG"] += 1
            elif ext in RASTER_EXTS:
                if Image:
                    check_raster(path, Image)
                    counts["raster"] += 1
                else:
                    counts["skipped_raster"] += 1
        except (ValueError, ET.ParseError, OSError) as exc:
            bad.append(f"{path.relative_to(ROOT)}: {exc}")

    if bad:
        print("이미지 검사 실패:\n" + "\n".join(bad), file=sys.stderr)
        return 1
    print(f"글 {articles}개, 본문 참조 {refs}개, SVG {counts['SVG']}개, 래스터 디코딩 {counts['raster']}개 정상")
    if counts["skipped_raster"]:
        print(f"Pillow 미설치: 래스터 {counts['skipped_raster']}개 디코딩 생략 (CI는 --require-pillow 사용 권장)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
