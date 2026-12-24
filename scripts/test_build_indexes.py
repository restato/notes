"""Regression tests for article discovery and generated indexes."""
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

import build_indexes as indexes


class IndexTests(unittest.TestCase):
    def test_new_article_without_filename_registration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            name = "new-topic-2026-12-24.html"
            (root / name).write_text(
                '<meta property="og:type" content="article">'
                '<article class="post"><p class="eyebrow">비교 분석 · 새 주제</p>'
                '<h1>새 글</h1><time datetime="2026-12-24">오늘</time></article>',
                encoding="utf-8",
            )
            (root / "search.html").write_text(
                '<meta property="og:type" content="website">'
                '<article class="post"><h1>검색</h1></article>',
                encoding="utf-8",
            )
            posts = indexes.load_posts(root)
            self.assertEqual([(p["url"], p["series"]) for p in posts], [(name, "비교 분석")])
            url = indexes.BASE_URL + "/" + name
            self.assertEqual([p["url"] for p in json.loads(indexes.build_search_index(posts))], [name])
            feed_links = ET.fromstring(indexes.build_feed(posts)).findall(".//item/link")
            self.assertEqual([link.text for link in feed_links], [url])
            ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
            locations = ET.fromstring(indexes.build_sitemap(root, posts)).findall("s:url/s:loc", ns)
            self.assertEqual([loc.text for loc in locations].count(url), 1)
            self.assertIn(url, indexes.build_llms(posts))

    def test_article_with_missing_type_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "new-article.html").write_text(
                '<script type="application/ld+json">{"@type":"BlogPosting"}</script>',
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "new-article.html"):
                indexes.load_posts(root)

    def test_missing_title_or_date_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "new-article.html").write_text(
                '<meta property="og:type" content="article"><h1>제목</h1>',
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "new-article.html"):
                indexes.load_posts(root)

    def test_real_articles_included_once(self):
        posts = indexes.load_posts(indexes.ROOT)
        urls = [p["url"] for p in posts]
        self.assertEqual(len(urls), len(set(urls)))
        omitted = [
            p.name for p in indexes.ROOT.glob("*.html")
            if '"@type":"BlogPosting"' in p.read_text(encoding="utf-8")
            and p.name not in urls
        ]
        self.assertEqual(omitted, [])
        by_url = {p["url"]: p for p in posts}
        self.assertEqual(by_url["agent-memory-compare-2026-12-24.html"]["series"], "비교 분석")
        self.assertEqual(by_url["ai-db-2026-12-24.html"]["series"], "비교 분석")


if __name__ == "__main__":
    unittest.main()
