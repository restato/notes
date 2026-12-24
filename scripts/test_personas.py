"""Check the portrait assets and metadata consumed by all persona renderers."""
import json
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


class PersonaPortraitTests(unittest.TestCase):
    def test_distinct_local_portraits_and_fallbacks(self):
        data = json.loads((ROOT / "personas.json").read_text(encoding="utf-8"))
        personas = data["personas"]
        ids = {p["id"] for p in personas}
        expected = {"collector", "experimenter", "senior", "junior", "verifier"}
        self.assertGreaterEqual(ids, expected)
        self.assertIn(data["fallback"], ids)
        portraits = []
        for p in personas:
            if p["id"] not in expected:
                continue
            portrait = p["portrait"]
            self.assertRegex(portrait, r"^images/personas/[a-z0-9-]+\.webp$")
            self.assertEqual(pathlib.Path(portrait).stem, p["id"] + "-animal")
            self.assertIn("<svg ", p["icon"])
            content = (ROOT / portrait).read_bytes()
            self.assertEqual(content[:4], b"RIFF")
            self.assertEqual(content[8:12], b"WEBP")
            self.assertLess(len(content), 64_000, "Avatar size should stay lightweight")
            portraits.append(content)
        self.assertEqual(len(set(portraits)), len(expected))

    def test_all_renderers_reference_portrait(self):
        for f in ("home-feed.js", "blog.js", "personas.html"):
            self.assertIn("--portrait", (ROOT / f).read_text(encoding="utf-8"), f)
        style = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn("background:var(--portrait,none)", style)


if __name__ == "__main__":
    unittest.main()
