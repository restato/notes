"""Navigation and generated-index checks for the engineer portal."""
from html.parser import HTMLParser
import unittest
import tempfile
import cache_bust_assets
from pathlib import Path
from xml.etree import ElementTree as ET

import build_indexes as indexes


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.links = set()
        self.canonical = None
        self.styles = []
        self.scripts = []
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and "href" in a:
            self.links.add(a["href"])
        elif tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        elif tag == "link" and a.get("rel") == "stylesheet":
            self.styles.append(a.get("href", ""))
        elif tag == "script" and a.get("src"):
            self.scripts.append(a["src"])


class PortalTests(unittest.TestCase):
    def test_portal_routes(self):
        root = indexes.ROOT
        home = Page(root / "index.html")
        explore = Page(root / "explore.html")
        self.assertTrue({"trends.html", "guides.html", "models.html", "explore.html"} <= home.links)
        self.assertTrue({"trends.html", "guides.html", "models.html", "tools.html", "subscribe.html", "benchmarks.html", "stack-map.html",
                         "gpus.html", "mcp.html", "calculator.html", "recipes.html"} <= explore.links)

    def test_shared_asset_version_is_consistent_and_changes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "style.css").write_text("body{}")
            (root / "blog.js").write_text("/* v1 */")
            for name in ("index.html", "old-post.html"):
                (root / name).write_text('<link href="style.css?v=old"><script src="blog.js"></script>')
            v1, count = cache_bust_assets.stamp(root)
            self.assertEqual(count, 2)
            self.assertEqual(cache_bust_assets.stamp(root), (v1, 0))
            (root / "blog.js").write_text("/* v2 */")
            v2, count = cache_bust_assets.stamp(root)
            self.assertNotEqual(v1, v2)
            self.assertEqual(count, 2)
            for name in ("index.html", "old-post.html"):
                text = (root / name).read_text()
                self.assertIn(f"style.css?v={v2}", text)
                self.assertIn(f"blog.js?v={v2}", text)

    def test_hubs_in_sitemap_not_article_feed(self):
        root = indexes.ROOT
        posts = indexes.load_posts(root)
        article_names = {p["url"] for p in posts}
        locs = [x.text for x in ET.fromstring(indexes.build_sitemap(root, posts))
                .findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
        for name in ["trends.html", "guides.html", "releases.html", "subscribe.html", "benchmarks.html", "stack-map.html"]:
            page = Page(root / name)
            url = indexes.BASE_URL + "/" + name
            self.assertEqual(page.canonical, url)
            self.assertEqual(locs.count(url), 1)
            self.assertNotIn(name, article_names)


if __name__ == "__main__":
    unittest.main()
