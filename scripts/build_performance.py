#!/usr/bin/env python3
"""Generate a small home-feed projection and safe intrinsic image hints.

Run on the deployment artifact after build_indexes.py / build_seo.py, before
cache_bust_assets.py / build_pwa.py. The existing search data and original
image bytes/URLs remain unchanged. No generated assets need to be committed.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import re
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
HOME_SOURCE_FILES = ("search-index.json", "links.json", "models.html", "personas.json")
POST_FIELDS = ("title", "url", "series", "date", "datetime", "summary", "difficulty", "thumb")
LINK_FIELDS = ("title", "url", "date", "source", "tag", "summary", "importance")
MODELS_BLOCK = re.compile(r"var MODELS = \[([\s\S]*?)\n  \];")
# Same shape as home-feed.js's source-checkout fallback. Fail rather than
# silently dropping model cards if the publisher changes the table format.
MODEL_ENTRY = re.compile(
    r'\{\s*id:\s*"([^"]+)",\s*note:\s*"([^"]*)",\s*post:\s*"([^"]*)",\s*featured:\s*"([^"]*)"\s*\}'
)
MODEL_FIELDS = ("id", "note", "post", "featured")
IMAGE_FIELDS = {".svg", ".gif", ".png", ".webp", ".jpeg", ".jpg", ".avif"}
LATE_FIGURE_CHARS = 600


def models_projection(html):
    block = MODELS_BLOCK.search(html)
    if not block:
        raise ValueError("models.html: MODELS table not found")
    data = block.group(1)
    rows = MODEL_ENTRY.findall(data)
    if len(rows) != len(re.findall(r"\{\s*id\s*:", data)):
        raise ValueError("models.html: unmatched model entries")
    return [dict(zip(MODEL_FIELDS, row)) for row in rows if row[3]]


def projected_home(root):
    sources = {name: (root / name).read_bytes() for name in HOME_SOURCE_FILES}
    posts = json.loads(sources["search-index.json"])
    links = json.loads(sources["links.json"])
    personas = json.loads(sources["personas.json"])
    models = models_projection(sources["models.html"].decode("utf-8"))
    if not isinstance(posts, list) or not isinstance(links, list):
        raise ValueError("Expected post/link arrays")
    if not isinstance(personas, dict) or not isinstance(personas.get("personas"), list):
        raise ValueError("Expected personas array")
    def project(data, fields):
        return [{key: row[key] for key in fields if key in row} for row in data]
    return {
        "schema": 1,
        "posts": project(posts, POST_FIELDS),
        "links": project(links, LINK_FIELDS),
        "models": models,
        "personas": personas,
    }, sources


def write_home(root):
    projected, sources = projected_home(root)
    payload = json.dumps(projected, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    (root / "home-feed-data.json").write_bytes(payload)
    # Home-feed.js is a dedicated bundle, not one of cache_bust_assets.py's
    # two shared assets. Stamp it separately from the data so scheduled data
    # refreshes don't invalidate unchanged JS.
    digest = hashlib.sha256((root / "home-feed.js").read_bytes()).hexdigest()[:12]
    page = root / "index.html"
    src = page.read_text(encoding="utf-8")
    updated, count = re.subn(
        r'(\bsrc\s*=\s*["\'])(?:\./)?home-feed\.js(?:\?v=[^"\']*)?(["\'])',
        lambda match: f"{match[1]}home-feed.js?v={digest}{match[2]}",
        src,
    )
    if count != 1:
        raise ValueError("index.html: expected exactly one home-feed.js script")
    if updated != src:
        page.write_text(updated, encoding="utf-8")
    stats = {
        "bytes_before": sum(map(len, sources.values())),
        "bytes_after": len(payload),
        "gzip_before": sum(len(gzip.compress(v, mtime=0)) for v in sources.values()),
        "gzip_after": len(gzip.compress(payload, mtime=0)),
        "posts": len(projected["posts"]),
        "links": len(projected["links"]),
        "models": len(projected["models"]),
        "personas": len(projected["personas"]["personas"]),
    }
    return stats, projected["posts"]


def local_image(root, url):
    parts = urlsplit(url)
    if parts.scheme or parts.netloc or not parts.path:
        return None
    candidate = (root / unquote(parts.path).lstrip("/")).resolve()
    if (
        not candidate.is_relative_to(root.resolve() / "images")
        or candidate.suffix.lower() not in IMAGE_FIELDS
        or not candidate.is_file()
        or candidate.name.startswith("og-")
    ):
        return None
    return candidate


def positive_number(raw):
    if raw is None or not re.fullmatch(r"(?:\d+(?:\.\d*)?|\.\d+)(?:px)?", raw):
        return None
    value = float(raw.removesuffix("px"))
    return value if value > 0 and value < float("inf") else None


def dimensions(path):
    if path.suffix.lower() == ".svg":
        element = ElementTree.parse(path).getroot()
        # Respect intrinsic explicit width/height; viewBox-only SVGs and
        # unusual units are left to the browser rather than guessed.
        width, height = map(positive_number, (element.get("width"), element.get("height")))
        if width and height and width >= 1 and height >= 1:
            return round(width), round(height)
        return None
    from PIL import Image
    with Image.open(path) as image:
        return image.size


class ArticleImages(HTMLParser):
    """Record exact img-tag spans; don't reserialize text, SVG or metadata."""

    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.starts = [0]
        self.starts.extend(match.end() for match in re.finditer("\n", source))
        self.depth = 0
        self.skips = 0
        self.chars = 0
        self.images = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "article":
            if self.depth:
                self.depth += 1
            elif "post" in (a.get("class") or "").split():
                self.depth = 1
        if not self.depth:
            return
        if tag in ("style", "script"):
            self.skips += 1
        if tag == "img":
            line, column = self.getpos()
            raw = self.get_starttag_text()
            start = self.starts[line - 1] + column
            self.images.append((start, start + len(raw), raw, a, self.chars))

    def handle_endtag(self, tag):
        if self.depth and tag in ("style", "script") and self.skips:
            self.skips -= 1
        if self.depth and tag == "article":
            self.depth -= 1

    def handle_data(self, data):
        if self.depth and not self.skips:
            self.chars += len(re.sub(r"\s", "", data))


def decorate_article(source, root):
    parser = ArticleImages(source)
    parser.feed(source)
    replacements = []
    counts = Counter()
    for number, (start, end, raw, attrs, chars) in enumerate(parser.images):
        # srcset follows a different resource selection rule, and the
        # offline catalog doesn't support it. Never insert/replace srcset.
        if not attrs.get("src") or "srcset" in attrs:
            continue
        path = local_image(root, attrs["src"])
        if path is None:
            continue
        counts["local_images"] += 1
        added = []
        if "width" not in attrs or "height" not in attrs:
            size = dimensions(path)
            if size:
                width, height = size
                if "width" not in attrs and "height" not in attrs:
                    added += [f'width="{width}"', f'height="{height}"']
                elif "width" not in attrs and re.fullmatch(r"[1-9]\d*", attrs.get("height") or ""):
                    added.append(f'width="{max(1, round(int(attrs["height"]) * width / height))}"')
                elif "height" not in attrs and re.fullmatch(r"[1-9]\d*", attrs.get("width") or ""):
                    added.append(f'height="{max(1, round(int(attrs["width"]) * height / width))}"')
                if added:
                    counts["sized"] += 1
        # Preserve the early/possibly LCP diagram's eager default.
        # Native lazy-loading uses viewport proximity and scrolling.
        # Don't suppress animation or change image URLs.
        if (number > 0 or chars >= LATE_FIGURE_CHARS) and "loading" not in attrs and "fetchpriority" not in attrs:
            added.append('loading="lazy"')
            if "decoding" not in attrs:
                added.append('decoding="async"')
            counts["lazy"] += 1
        if added:
            closer = re.search(r"\s*/?>$", raw)
            new = raw[:closer.start()] + " " + " ".join(added) + closer.group()
            replacements.append((start, end, new))
    for start, end, new in reversed(replacements):
        source = source[:start] + new + source[end:]
    return source, counts


def build(root):
    root = root.resolve()
    stats, posts = write_home(root)
    totals = Counter()
    for item in posts:
        name = item.get("url", "")
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*\.html", name, re.IGNORECASE):
            raise ValueError(f"Unexpected local article path {name!r}")
        path = root / name
        original = path.read_text(encoding="utf-8")
        updated, counts = decorate_article(original, root)
        totals.update(counts)
        if updated != original:
            path.write_text(updated, encoding="utf-8")
    print(
        f"홈 데이터 요청 4개 → 1개, {stats['bytes_before']:,} B → {stats['bytes_after']:,} B "
        f"(gzip 추정 {stats['gzip_before']:,} B → {stats['gzip_after']:,} B), "
        f"글 {stats['posts']} · 링크 {stats['links']} · 모델 {stats['models']} · 페르소나 {stats['personas']}"
    )
    print(f"본문 이미지 {totals['local_images']}개 검사 · 크기 힌트 {totals['sized']}개 · 지연 로딩 {totals['lazy']}개 추가")
    return stats, totals


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    build(parser.parse_args().root)


if __name__ == "__main__":
    main()
