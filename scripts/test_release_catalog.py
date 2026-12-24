import unittest
from unittest.mock import patch
import build_release_catalog as c


class ReleaseCatalogTests(unittest.TestCase):
    def test_current_tag_format_and_rc_reference(self):
        def row(tag,date,pre=False):
            return {"tag_name":tag,"published_at":date,"prerelease":pre,"body":"- Fix latency regression https://github.com/a/b/pull/4"}
        stable,reference=c.parse_releases([
            row("v2026.01.02","2026-01-02"),row("v1.0.0","2026-02-01"),row("v1.0.1rc1","2026-02-02"),row("checkpoint==4.4.2","2026-02-03"),row("v1.1.0","2026-02-04")
        ],"a/b")
        self.assertEqual([r["tag"] for r in stable],["v1.0.0","v1.1.0"])
        self.assertEqual([r["tag"] for r in reference],["v1.0.1rc1"])
        self.assertTrue(reference[0]["reference"])

    def test_signal_matching_no_note_reproduction(self):
        rows=c.signal_rows("## Breaking changes\n- No breaking changes\n- Fix default configuration issue https://github.com/a/b/pull/8\n- Fix default configuration issue https://github.com/a/b/pull/8","a/b")
        by_cat={r["category"]:r for r in rows}
        self.assertNotIn("breaking",by_cat)
        self.assertEqual(by_cat["config"]["count"],1)
        self.assertEqual(by_cat["config"]["links"],["https://github.com/a/b/pull/8"])
        self.assertNotIn("Fix default",str(rows))

    def test_failure_keeps_old_snapshot(self):
        projects=[{"name":"A","repo":"a/b","desc":"Example"}]
        old={"projects":[{"repo":"a/b","checked_at":"2026-01-01","scanned":3,"releases":[{"tag":"v1.0.0"}]}]}
        with patch.object(c,"fetch",side_effect=OSError("network")):
            data=c.build(projects,old)
        self.assertEqual(data["projects"][0]["status"],"stale")
        self.assertEqual(data["projects"][0]["releases"],old["projects"][0]["releases"])
        self.assertEqual(data["projects"][0]["checked_at"],"2026-01-01")

if __name__=="__main__":unittest.main()
