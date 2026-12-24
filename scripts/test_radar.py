import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch
import build_radar as r
NOW=datetime(2026,12,24,16,tzinfo=timezone.utc)
class RadarTests(unittest.TestCase):
    def test_release_frequency_uses_only_actual_stable_unique_tags(self):
        def row(tag,days,pre=False):
            return {"tag_name":tag,"published_at":(NOW-timedelta(days=days)).isoformat(),"prerelease":pre}
        self.assertEqual(r.github_release_count([row("v1.0.0",1),row("1.0.0",2),row("v1.0.1",3),row("v1.1.0",1,True),row("v2.0.0rc1",1),row("v0.1.0",31)],NOW),2)
        self.assertIsNone(r.github_release_count([row("v1.0.0",1)]*100,NOW))
    def test_merge_never_fills_missing_days(self):
        old=[{"date":"2026-12-24","tools":[{"id":"a/b","stars":100}],"models":[]}]
        samples=r.merge_day(old,"2026-12-25",[],[],NOW,["a/b"],True)
        self.assertEqual(samples[1]["tools"],[])
        samples=r.merge_day(samples,"2026-12-25",[{"id":"a/b","stars":102}],[],NOW,[],True)
        self.assertEqual(len(samples),2);self.assertEqual(samples[1]["tools"][0]["stars"],102)
        samples=r.merge_day(samples,"2026-12-25",[],[],NOW,["a/b"],True)
        self.assertEqual(samples[1]["tools"][0]["stars"],102)
    def test_model_validation(self):
        self.assertIsNone(r.model_row({"id":"a/../bad","downloads":4},NOW))
        self.assertIsNone(r.model_row({"id":"a/b","downloads":False},NOW))
        self.assertEqual(r.model_row({"id":"a/b","downloads":25},NOW,1)["downloads30"],25)
    def test_failure_observes_kst_date(self):
        with patch.object(r,"collect_repo",side_effect=OSError),patch.object(r,"collect_models",side_effect=OSError):
            d=r.collect({"projects":[{"name":"A","repo":"a/b"}]},{"schema":1,"days":[]},NOW)
        self.assertEqual(d["days"][0]["date"],"2026-12-25")
        self.assertEqual(d["days"][0]["github_errors"],["a/b"])
        self.assertTrue(d["days"][0]["model_error"])
if __name__=="__main__":unittest.main()
