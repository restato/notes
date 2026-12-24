import datetime as dt
import unittest
from build_incidents import capture, google_incidents, merge_history, rss_notices, statuspage_incidents, statuspage_summary, safe_url

NOW="2026-12-24T17:00:00+00:00"
START="2026-12-20T01:00:00+00:00"
END="2026-12-20T02:00:00+00:00"

class IncidentsTest(unittest.TestCase):
    def test_status_and_explicit_close(self):
        data={"incidents":[{"id":"a1","name":"API errors","status":"resolved","created_at":START,"resolved_at":END,"updated_at":END,"impact":"major"}]}
        row=statuspage_incidents("openai",data)[0]
        self.assertEqual((row["start"],row["start_kind"],row["end"]),(START,"created",END))
        self.assertEqual(row["url"],"https://status.openai.com/incidents/a1")
        data["incidents"][0].pop("resolved_at")
        self.assertIsNone(statuspage_incidents("openai",data)[0]["end"])
        data["incidents"][0]["status"]="monitoring"
        data["incidents"][0]["resolved_at"]=END
        self.assertIsNone(statuspage_incidents("openai",data)[0]["end"])

    def test_summary_scope(self):
        s=statuspage_summary("anthropic",{"status":{"indicator":"minor","description":"minor"},"components":[{"name":"API","status":"operational"},{"name":"Claude","status":"degraded_performance"}]})
        self.assertEqual(s["indicator"],"minor")
        self.assertEqual(s["affected"],[{"name":"Claude","status":"degraded_performance"}])

    def test_google_scope_and_times(self):
        rows=google_incidents([{"id":"a1","begin":START,"end":END,"affected_products":[{"title":"Vertex AI Online Prediction"},{"title":"Cloud SQL"}],"external_desc":"Mixed disruption","uri":"incidents/a1","severity":"high","currently_affected_locations":[{"title":"us-central1"}]},{"id":"a2","begin":START,"affected_products":[{"title":"Cloud SQL"}]}])
        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]["components"],["Vertex AI Online Prediction"])
        self.assertEqual(rows[0]["regions"],["us-central1"])
        self.assertEqual(rows[0]["end"],END)

    def test_google_absence_end(self):
        rows=google_incidents([{"id":"a1","begin":START,"affected_products":[{"title":"Agent Endpoint"}]}])
        self.assertEqual(rows[0]["state"],"ongoing")
        self.assertIsNone(rows[0]["end"])

    def test_rss_no_synthetic_duration_or_active_status(self):
        rss=b'<rss version="2.0"><channel><title>Amazon Web Services</title><item><title>Bedrock elevated errors</title><guid>abc</guid><link>https://evil.test/</link><pubDate>Sun, 20 Dec 2026 01:00:00 GMT</pubDate></item><item><title>S3 latency</title><pubDate>Sun, 20 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>'
        r=rss_notices("aws",rss)
        self.assertEqual(len(r),1)
        self.assertEqual(r[0]["state"],"notice")
        self.assertEqual(r[0]["start_kind"],"published")
        self.assertIsNone(r[0]["end"])
        self.assertTrue(r[0]["url"].startswith("https://health.aws.amazon.com"))

    def test_merge_preserves_missing_and_dedupes(self):
        old=[{"id":"i","start":START,"state":"investigating","last_seen_at":START}]
        self.assertEqual(merge_history(old,[],NOW),old)
        row={"id":"i","start":START,"state":"resolved","end":END}
        merged=merge_history(old,[row],NOW)
        self.assertEqual(len(merged),1)
        self.assertEqual(merged[0]["state"],"resolved")

    def test_fetch_error_does_not_advance_freshness_or_erase(self):
        prev={"status_checked_at":START,"history_checked_at":START,"current":{"indicator":"none"},"incidents":[{"id":"a1"}],"active_ids":[]}
        def fail(*_):raise TimeoutError()
        got=capture("openai",prev,NOW,json_loader=fail)
        self.assertEqual(got["status_error"],"TimeoutError")
        self.assertEqual(got["history_error"],"TimeoutError")
        self.assertEqual(got["status_checked_at"],START)
        self.assertEqual(got["incidents"],prev["incidents"])

    def test_partial_history_fetch_failure_preserves_status_not_history_freshness(self):
        prev={"status_checked_at":START,"history_checked_at":START,"current":{"indicator":"none"},"incidents":[{"id":"a1"}],"active_ids":[]}
        def load(url,_):
            if "summary" in url:return {"status":{"indicator":"minor"},"components":[]}
            raise OSError()
        got=capture("openai",prev,NOW,json_loader=load)
        self.assertEqual(got["status_checked_at"],NOW)
        self.assertEqual(got["current"]["indicator"],"minor")
        self.assertEqual(got["history_checked_at"],START)
        self.assertEqual(got["incidents"],prev["incidents"])

    def test_safe_official_only(self):
        self.assertIsNone(safe_url("https://status.openai.com.evil.test","openai"))
        self.assertEqual(safe_url("incidents/a","google"),"https://status.cloud.google.com/incidents/a")

if __name__=="__main__":unittest.main()
