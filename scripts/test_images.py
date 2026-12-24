from pathlib import Path
import tempfile
import unittest

from build_indexes import PostParser, ROOT, load_posts
from check_images import check_svg, local_image


class ImageTests(unittest.TestCase):
    def test_versioned_thumbnail_keeps_url_and_alt(self):
        p = PostParser()
        p.feed('<article class="post"><img src="images/chart.svg?v=2" alt="핵심 차트"></article>')
        self.assertEqual(p.thumb, "images/chart.svg?v=2")
        self.assertEqual(p.thumb_alt, "핵심 차트")

    def test_thumbnail_excludes_og_and_unsafe_query(self):
        p = PostParser()
        p.feed(
            '<article class="post"><img src="images/og-a.png?v=2" alt="OG">'
            '<img src="images/chart.svg?v=2&amp;x=bad" alt="bad">'
            '<img src="images/chart.svg?v=abcdef-1.2" alt="차트"></article>'
        )
        self.assertEqual(p.thumb, "images/chart.svg?v=abcdef-1.2")
        self.assertEqual(p.thumb_alt, "차트")

    def test_real_versioned_diagram_has_thumbnail(self):
        posts = {p["url"]: p for p in load_posts(ROOT)}
        self.assertTrue(posts["tip-2026-12-14-1130.html"]["thumb"].startswith("images/tip-litellm-retry-cooldown.svg"))

    def test_local_images_ignore_cache_query_but_not_missing_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "images").mkdir()
            asset = root / "images" / "diagram.svg"
            asset.write_text("<svg/>")
            self.assertEqual(local_image(root, "images/diagram.svg?v=2"), asset)
            with self.assertRaises(ValueError):
                local_image(root, "images/Diagram.svg")
            with self.assertRaises(ValueError):
                local_image(root, "https://example.org/images/diagram.svg")

    def test_svg_requires_intrinsic_dimensions_and_valid_internal_references(self):
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "diagram.svg"
            opening = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">'
            f.write_text(opening + '<rect width="10" height="10" fill="url(#missing)"/></svg>')
            with self.assertRaisesRegex(ValueError, "미정의"):
                check_svg(f)
            f.write_text(opening + '<defs><linearGradient id="grad"/></defs><rect width="10" height="10" fill="url(#grad)"/></svg>')
            check_svg(f)
            f.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675"></svg>')
            with self.assertRaisesRegex(ValueError, "width/height"):
                check_svg(f)


if __name__ == "__main__":
    unittest.main()
