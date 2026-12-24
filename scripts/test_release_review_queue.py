import copy
import json
import unittest
from pathlib import Path
import build_release_review_queue as q


class ReviewQueueTests(unittest.TestCase):
    def setUp(self):
        self.watch={"projects":[{"repo":"a/b","name":"A"},{"repo":"c/d","name":"C"}]}
        self.catalog={"projects":[{"repo":"a/b","status":"fresh","releases":[
            {"tag":"v1.0.0","date":"2026-12-19","url":"https://github.com/a/b/releases/tag/v1.0.0","source_hash":"a"*64},
            {"tag":"v1.0.1","date":"2026-12-21","url":"https://github.com/a/b/releases/tag/v1.0.1","source_hash":"b"*64}
        ]},{"repo":"c/d","status":"fresh","releases":[{"tag":"v2.0.0","date":"2026-12-20","url":"https://github.com/c/d/releases/tag/v2.0.0","source_hash":"c"*64}]}]}
        self.state={"schema":1,"since":"2026-12-18","reviews":{}}
        self.curated={}

    def test_new_releases_round_robin_and_stale_exclusion(self):
        queue=q.build_queue(self.watch,self.catalog,self.curated,self.state)
        self.assertEqual([x["repo"] for x in queue["pending"]],["a/b","c/d","a/b"])
        self.catalog["projects"][1]["status"]="stale"
        queue=q.build_queue(self.watch,self.catalog,self.curated,self.state)
        self.assertEqual(queue["pending_count"],2)
        self.assertEqual(queue["skipped"],[{"repo":"c/d","status":"stale"}])

    def test_insufficient_does_not_retry_unchanged_but_changed_source_reopens(self):
        tag="v1.0.1"
        self.curated={"a/b":{tag:[]}}
        self.state["reviews"]={"a/b":{tag:{"status":"insufficient","reviewed_at":"2026-12-24T10:00:00Z","source_hash":"b"*64,"source":"https://github.com/a/b/releases/tag/"+tag,"reason":"원문 상세 미공개"}}}
        queue=q.build_queue(self.watch,self.catalog,self.curated,self.state)
        self.assertNotIn(tag,[x["tag"] for x in queue["pending"]])
        self.catalog["projects"][0]["releases"][1]["source_hash"]="f"*64
        queue=q.build_queue(self.watch,self.catalog,self.curated,self.state)
        self.assertEqual(queue["pending"][0]["reason"],"official_source_changed")

    def test_source_and_review_content_required(self):
        tag="v1.0.1";self.curated={"a/b":{tag:[{"category":"config","summary":"조건 변화","check":"스테이징 비교","source":"https://github.com/a/b/pull/1"}]}}
        self.state["reviews"]={"a/b":{tag:{"status":"reviewed","reviewed_at":"2026-12-24T10:00:00Z","source_hash":"b"*64,"source":"https://github.com/a/b/releases/tag/"+tag}}}
        q.validate(self.curated,self.state)
        broken=copy.deepcopy(self.curated);broken["a/b"][tag][0]["source"]="https://evil.example/a/b/pull/1"
        with self.assertRaises(ValueError):q.validate(broken,self.state)
        with self.assertRaises(ValueError):q.validate({"a/b":{tag:[]}},self.state)

    def test_repository_current_state(self):
        root=q.ROOT
        q.validate(q.load(root/"release-curated.json"),q.load(root/"release-review-state.json"))


if __name__=="__main__":unittest.main()
