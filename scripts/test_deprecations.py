import unittest
from build_deprecations import date_info, openai, anthropic, google, aws, collect, normalize, SOURCES

OPENAI = """
## Upcoming deprecations
| Shutdown date | Affected model | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| **Jan 14, 2027** | `example-one`, `example-two` | Deprecated | `example-next` | Jan 1, 2027 |
## Feature and endpoint deprecations
| Shutdown date | Affected feature or endpoint | Status | Recommended replacement | Notice date |
| --- | --- | --- | --- | --- |
| Jan 1, 2027 | `/v1/example` | Deprecated | `example-next` | Jan 1, 2026 |
## Past deprecations
| Shutdown date | Affected model or feature | Listed replacement | Notice date |
| --- | --- | --- | --- |
| Jan 1, 2026 | `example-old` | `example-next` | Jan 1, 2025 |
| Jan 1, 2026 | Fine-tuning on `example-training` | N/A | Jan 1, 2025 |
"""

ANTHROPIC = """
## Model status
| API model name | Current state | Deprecated | Tentative retirement date |
| --- | --- | --- | --- |
| claude-active-example | Active | N/A | Not sooner than February 5, 2027 |
| claude-deprecated-example | Deprecated | November 23, 2026 | January 22, 2027 |
| claude-no-date-example | Deprecated | June 9, 2026 | To be announced |
## Deprecation history
### 2026-11-23: example model
| Retirement date | Deprecated model | Recommended replacement |
| --- | --- | --- |
| January 22, 2027 | `claude-deprecated-example` | `claude-active-example` |
"""

AWS = """
**Models with a scheduled EOL date**
- **Anthropic**
  - **Model name:** sample
  - **Model ID:** sample.model-v1:0
  - **Regions:** ap-northeast-2 / **Legacy date:** October 10, 2026 / **EOL date:** January 13, 2027 / **Public extended access start date:** October 10, 2026
  - **Regions:** eu-central-2, sa-east-1 / **Legacy date:** October 13, 2026 / **EOL date:** January 15, 2027 / **Public extended access start date:** October 13, 2026
- **Anthropic**
  - **Model name:** sample2
  - **Model ID:** sample.model2-v1:0
  - **Regions:** ap-northeast-1, us-east-1
  - **Legacy date:** October 8, 2026
  - **EOL date:** April 8, 2027
  - **Public extended access start date:** January 8, 2027
**Models that have reached EOL**
- **Anthropic**
  - **Model name:** sample3
  - **Model ID:** sample.model3-v1:0
  - **Regions:** us-east-1
  - **Legacy date:** May 1, 2026
  - **EOL date:** Oct 1, 2026
"""

class DeprecationsTest(unittest.TestCase):
    def test_dates(self):
        self.assertEqual(date_info("Jan 8, 2027"),("2027-01-08","exact"))
        self.assertEqual(date_info("No sooner than May 20, 2028"),("2028-05-20","not_before"))
        self.assertEqual(date_info("May 4, 2027 or later"),("2027-05-04","not_before"))
        self.assertEqual(date_info("By approximately January 1, 2027"),(None,"unknown"))
        self.assertEqual(date_info("February 30, 2027"),(None,"unknown"))
        self.assertEqual(date_info("To be announced"),(None,"unknown"))
    def test_openai_excludes_features(self):
        rows=normalize(openai(OPENAI))
        self.assertEqual({x["model"] for x in rows},{"example-one","example-two","example-old"})
        self.assertEqual(next(x for x in rows if x["model"]=="example-old")["state"],"retired")
        with self.assertRaises(ValueError):openai("unrelated")
    def test_anthropic_exact_vs_earliest(self):
        rows={x["model"]:x for x in anthropic(ANTHROPIC)}
        self.assertEqual(rows["claude-active-example"]["date_kind"],"not_before")
        self.assertEqual(rows["claude-deprecated-example"]["replacement"],"claude-active-example")
        self.assertIsNone(rows["claude-no-date-example"]["deadline"])
    def test_google_explicit_retired(self):
        doc="""<h2>Latest available models</h2><table><tr><th>Model ID</th><th>Release date</th><th>Retirement date</th><th>Replacement model ID</th></tr><tr><td>sample-model</td><td>January 1, 2026</td><td>January 1, 2027 or later</td><td></td></tr></table><h3>Retired models</h3><table><tr><th>Model ID</th><th>Release date</th><th>Retirement date</th><th>Recommended upgrade</th></tr><tr><td>sample-old</td><td>January 1, 2025</td><td>January 1, 2026</td><td>sample-model</td></tr></table>"""
        rows={x["model"]:x for x in google(doc)}
        self.assertEqual(rows["sample-old"]["state"],"retired")
        self.assertEqual(rows["sample-model"]["date_kind"],"not_before")
    def test_aws_region_no_cross_join(self):
        rows=aws(AWS)
        self.assertEqual(len(rows),4)
        self.assertEqual(rows[0]["regions"],["ap-northeast-2"])
        self.assertEqual(rows[0]["deadline"],"2027-01-13")
        self.assertEqual(rows[1]["regions"],["eu-central-2","sa-east-1"])
        self.assertEqual(rows[1]["deadline"],"2027-01-15")
        self.assertEqual(rows[-1]["state"],"retired")
    def test_failure_retains_seed_and_timestamp(self):
        source={"id":"aws","checked_at":"2026-12-24T01:00:00+00:00","rows":aws(AWS),"coverage":"manual_partial"}
        def fail(url):raise OSError("not available")
        result=collect({},{"sources":[source]},reader=fail,now="2026-12-25T01:00:00+00:00")
        s=next(s for s in result["sources"] if s["id"]=="aws")
        self.assertEqual(s["coverage"],"manual_partial")
        self.assertEqual(s["checked_at"],source["checked_at"])
        self.assertEqual(s["rows"],source["rows"])
        self.assertEqual(s["error"],"OSError")
        self.assertEqual(len(result["sources"]),len(SOURCES))
        self.assertTrue(all(s["coverage"]=="unavailable" for s in result["sources"] if s["id"]!="aws"))
        newer=collect(result,{},reader=fail,now="2026-12-26T01:00:00+00:00")
        self.assertEqual(next(x for x in newer["sources"] if x["id"]=="aws")["checked_at"],source["checked_at"])

if __name__=="__main__":unittest.main()
