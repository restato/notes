import json
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

import build_release_feeds as feeds


def items(raw):
    return ET.fromstring(raw).findall("./channel/item")


class ReleaseFeedsTests(unittest.TestCase):
    def test_watchlist_paths_and_same_guid_in_both_feeds(self):
        watch = {"projects": [{"name": "A", "repo": "Example/Tool"}, {"name": "B", "repo": "org/other"}]}
        catalog = {"projects": [{"repo": "example/tool", "status": "fresh", "releases": [
            {"tag": "v1.0.0", "date": "2026-12-02", "url": "https://github.com/Example/Tool/releases/tag/v1.0.0"},
            {"tag": "v1.0.1", "date": "2026-12-03", "url": "https://github.com/Example/Tool/releases/tag/v1.0.1"},
            {"tag": "v1.0.1", "date": "2026-12-03", "signals":[{"category":"config","count":2}]},
            {"tag": "v2.0.0rc1", "date": "2026-12-04", "reference": True},
            {"tag": "broken-date", "date": "2026-02-31"},
        ]}]}
        curated = {"Example/Tool": {"v1.0.1": [{"summary": "검증 <태그> & 요약", "check": "확인", "source": "https://github.com/Example/Tool/pull/1"}]}}
        with tempfile.TemporaryDirectory() as tmp:
            results = feeds.generate(watch, catalog, curated, Path(tmp))
            self.assertEqual(set(results), {"rss/releases/all.xml", "rss/releases/example/tool.xml", "rss/releases/org/other.xml"})
            global_items = items(results[feeds.feed_path()])
            tool_items = items(results[feeds.feed_path("Example/Tool")])
            self.assertEqual(len(global_items), 2)
            self.assertEqual([e.findtext("guid") for e in tool_items], [e.findtext("guid") for e in global_items])
            self.assertEqual(tool_items[0].findtext("pubDate"), "Thu, 03 Dec 2026 00:00:00 GMT")
            self.assertEqual(tool_items[0].find("guid").attrib["isPermaLink"], "false")
            desc = tool_items[0].findtext("description")
            self.assertIn("검증 &lt;태그&gt; &amp; 요약", desc)
            self.assertIn("검증 제안: 확인", desc)
            self.assertIn("자동 검토 후보", desc)
            self.assertIn("설정 2", desc)
            self.assertIn("to=v1.0.1", desc)
            self.assertIn("https://github.com/Example/Tool/pull/1", desc)
            self.assertIn("검토된 변경 요약은 아직 없습니다", tool_items[1].findtext("description"))
            self.assertEqual(items(results[feeds.feed_path("org/other")]), [])

    def test_review_state_annotation(self):
        watch={"projects":[{"name":"A","repo":"a/b"}]}
        cat={"projects":[{"repo":"a/b","status":"fresh","releases":[{"tag":"v1.0.0","date":"2026-12-24","source_hash":"a"*64,"url":"https://github.com/a/b/releases/tag/v1.0.0"}]}]}
        state={"reviews":{"a/b":{"v1.0.0":{"status":"insufficient","reviewed_at":"2026-12-24T00:00:00Z","source_hash":"b"*64,"reason":"구체적 변경 미공개"}}}}
        with tempfile.TemporaryDirectory() as tmp:
            results=feeds.generate(watch,cat,{"a/b":{"v1.0.0":[]}},Path(tmp),state)
            description=items(results[feeds.feed_path()])[0].findtext("description")
            self.assertIn("자동 원문 검토: 2026-12-24",description)
            self.assertIn("상세 확인 불가: 구체적 변경 미공개",description)
            self.assertIn("재검토 대기",description)

    def test_paths_and_official_sources(self):
        for invalid in ("../bad", "abc/..", "my/repo/extra", "", "https://a.b"):
            with self.assertRaises(ValueError):
                feeds.feed_path(invalid)
        for invalid in ("http://github.com/a/b/pull/1", "https://github.com/a/b2/pull/1", "https://github.com.other.com/a/b/pull/1", "https://github.com/a/b/wiki/Malicious"):
            self.assertIsNone(feeds.official_url(invalid, "a/b"))
        self.assertEqual(feeds.official_url("https://github.com/a/b/releases/tag/checkpoint%3D%3D1.0", "a/b", "checkpoint==1.0"), "https://github.com/a/b/releases/tag/checkpoint%3D%3D1.0")

    def test_existing_catalog_generation(self):
        root = feeds.ROOT
        data = [json.loads((root / f).read_text()) for f in ("watchlist.json", "release-catalog.json", "release-curated.json")]
        with tempfile.TemporaryDirectory() as tmp:
            files = feeds.generate(*data, Path(tmp))
            self.assertEqual(len(files), len(data[0]["projects"])+1)
            global_ids = {e.findtext("guid") for e in items(files[feeds.feed_path()])}
            per_ids = set()
            for p in data[0]["projects"]:
                xml = files[feeds.feed_path(p["repo"])]
                root_node = ET.fromstring(xml)
                self.assertEqual(root_node.attrib["version"], "2.0")
                self.assertEqual(root_node.find("./channel/{http://www.w3.org/2005/Atom}link").attrib["href"], feeds.BASE+"/"+feeds.feed_path(p["repo"]))
                for e in items(xml):
                    self.assertNotIn(e.findtext("guid"), per_ids)
                    per_ids.add(e.findtext("guid"))
                    self.assertTrue(e.findtext("link").lower().startswith("https://github.com/"+p["repo"].lower()+"/releases/tag/"))
            self.assertEqual(per_ids, global_ids)
            self.assertTrue(global_ids)


if __name__ == "__main__":
    unittest.main()
