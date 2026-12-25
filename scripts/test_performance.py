"""Regression tests for the artifact-only performance pass."""
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from build_performance import build, decorate_article, models_projection
from build_pwa import assets


class PerformanceTests(unittest.TestCase):
    def test_projection_keeps_all_rendered_fields_and_exact_models(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            posts = [{
                "url": "story.html", "title": "한 이야기", "date": "2026-12-25",
                "datetime": "2026-12-25T12:00:00+09:00", "summary": "요약", "series": "팁",
                "difficulty": "실무", "thumb": "images/story.svg?v=3",
                "text": "본문 " * 2000, "tags": ["A"], "thumbAlt": "카드에는 노출되지 않는 그림 설명",
            }]
            links = [{"title": "링크", "url": "https://example.org/x", "date": "2026-12-25",
                      "source": "Example", "tag": "모델", "summary": "외부", "importance": 2}]
            personas = {"fallback": "a", "personas": [{"id": "a", "name": "A", "icon": "", "series": ["팁"]}]}
            for name, data in (("search-index.json", posts), ("links.json", links), ("personas.json", personas)):
                (root / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            (root / "models.html").write_text(
                'var MODELS = [\n  { id: "A", note: "첫 모델", post: "story.html", featured: "2026-12-25" },'
                '\n  { id: "B", note: "", post: "", featured: "" }\n  ];\n'
            )
            (root / "home-feed.js").write_text("// layout compatible")
            (root / "index.html").write_text('<script src="home-feed.js?v=old" defer></script>')
            (root / "story.html").write_text('<article class="post"><p>기존 글</p></article>')
            stats, _ = build(root)
            data = json.loads((root / "home-feed-data.json").read_text())
            self.assertEqual(data["schema"], 1)
            self.assertEqual(data["posts"], [{k: v for k, v in posts[0].items() if k not in {"text", "tags", "thumbAlt"}}])
            self.assertEqual(data["links"], links)
            self.assertEqual(data["personas"], personas)
            self.assertEqual(data["models"], [{"id": "A", "note": "첫 모델", "post": "story.html", "featured": "2026-12-25"}])
            self.assertLess(stats["bytes_after"], stats["bytes_before"])
            self.assertIn(hashlib.sha256((root / "home-feed.js").read_bytes()).hexdigest()[:12], (root / "index.html").read_text())
            # Second builds and re-renders are deterministic.
            before = (root / "home-feed-data.json").read_bytes(), (root / "index.html").read_bytes()
            build(root)
            self.assertEqual(before, ((root / "home-feed-data.json").read_bytes(), (root / "index.html").read_bytes()))
            self.assertEqual(json.loads((root / "search-index.json").read_text()), posts)

    def test_model_source_change_is_not_silently_dropped(self):
        with self.assertRaisesRegex(ValueError, "unmatched model"):
            models_projection('var MODELS = [\n { id: "A", broken: "yes" }\n  ];')

    def test_dimensions_lazy_hints_and_exact_asset_integrity(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            (root / "images").mkdir()
            svg = root / "images/animated.svg"
            svg.write_bytes(b'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="405" viewBox="0 0 720 405"><rect height="40" width="40"><animate attributeName="width" values="40;100;40" dur="1s" repeatCount="indefinite"/></rect></svg>')
            bytes_before = svg.read_bytes()
            original = '''<head><meta property="og:image" content="images/og-story.png"></head>
<article class="post"><h1>Title</h1><figure><img src="images/animated.svg?v=2" alt="Image 1"></figure>
<p>''' + "가" * 700 + '''</p><figure><img src="images/animated.svg?v=3" alt="Image 2" width="360" /></figure>
<figure><img src="images/animated.svg" alt="Explicit" width="720" height="405" loading="eager"></figure></article>
<img src="https://example.org/x.png">'''
            # Offline asset catalog sees exactly the same URL-bearing attrs.
            html_file = root / "page.html"
            html_file.write_text(original)
            old_assets = assets(html_file, root)
            updated, counts = decorate_article(original, root)
            html_file.write_text(updated)
            self.assertIn('alt="Image 1" width="720" height="405"', updated)
            self.assertIn('alt="Image 2" width="360" height="202" loading="lazy" decoding="async"', updated)
            self.assertIn('alt="Explicit" width="720" height="405" loading="eager"', updated)
            self.assertEqual(counts["sized"], 2)
            self.assertEqual(counts["lazy"], 1)
            self.assertEqual(assets(html_file, root), old_assets)
            self.assertEqual(svg.read_bytes(), bytes_before)
            self.assertEqual(decorate_article(updated, root)[0], updated)
            self.assertIn('<img src="https://example.org/x.png">', updated)


if __name__ == "__main__":
    unittest.main()
