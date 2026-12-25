"""Offline build regression tests (no network or browser dependency)."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from build_pwa import bake, assets

class BuildPwaTests(unittest.TestCase):
    def test_build_idempotent_and_only_articles(self):
        with TemporaryDirectory() as directory:
            root=Path(directory).resolve()
            common='<html><head><link rel="stylesheet" href="style.css?v=1"></head><body><footer></footer></body></html>'
            for n in ("index.html","offline.html","note.html"): (root/n).write_text(common)
            for n in ("style.css","pwa.css","pwa.js","app-shell.css","app-shell.js","reader.css","reader.js","manifest.webmanifest","pwa-icon-192.png","pwa-icon-512.png","pwa-maskable-512.png","apple-touch-icon.png"): (root/n).write_text("x")
            (root/"sw.js").write_text('const CONFIG = /* PWA_CONFIG_START */ {} /* PWA_CONFIG_END */;')
            (root/"search-index.json").write_text(json.dumps([{"url":"note.html","title":"Note"}]))
            bake(root)
            before={p.name:p.read_bytes() for p in root.iterdir() if p.is_file()}
            bake(root)
            self.assertEqual(before,{p.name:p.read_bytes() for p in root.iterdir() if p.is_file()})
            catalog=json.loads((root/"offline-catalog.json").read_text())["articles"]
            self.assertEqual(list(catalog),["/note.html"])
            self.assertIn("/style.css?v=1",catalog["/note.html"]["assets"])
            for prefix in ("/app-shell.css?v=","/app-shell.js?v=","/reader.css?v=","/reader.js?v="):
                self.assertTrue(any(a.startswith(prefix) for a in catalog["/note.html"]["assets"]),prefix)
                self.assertIn(prefix,(root/"offline.html").read_text())
            self.assertIn('name="notes-offline-article"',(root/"note.html").read_text())
            self.assertNotIn('name="notes-offline-article"',(root/"index.html").read_text())

    def test_no_external_and_missing_asset_is_error(self):
        with TemporaryDirectory() as directory:
            root=Path(directory).resolve();path=root/"article.html"
            path.write_text('<img src="https://example.org/external.png"><script src="https://example.org/track.js"></script>')
            self.assertEqual(assets(path,root),[])
            path.write_text('<img src="missing.png">')
            with self.assertRaisesRegex(ValueError,"missing local offline asset"):assets(path,root)
