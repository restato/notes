import datetime as dt
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from build_ops_feeds import CALENDAR, generate, retirement_groups, render_calendar

TODAY = dt.date(2026,12,25)
CHECKED = "2026-12-24T17:03:00+00:00"
WATCH = {"projects":[{"repo":"BerriAI/litellm","name":"LiteLLM"}]}
MODEL = {"model":"model-&<name>","context":"API product A","source_url":"https://developers.openai.com/api/docs/deprecations#model",
         "deadline":"2027-01-05","date_kind":"exact","state":"announced","notice":"2026-12-01","regions":["ap-northeast-2"],
         "replacement":"model;foo,bar"}
INCIDENT = {"id":"incident1","title":"Incident & <markup>","start":"2026-12-23T12:30:00+00:00","start_kind":"started","state":"resolved",
            "end":"2026-12-23T13:30:00+00:00","updated_at":"2026-12-23T14:30:00+00:00","url":"https://status.openai.com/incidents/incident1",
            "components":["API"],"severity":"major"}
ADVISORY = {"id":"GHSA-abcd-efgh-ijkl","published":"2026-12-23T10:30:00+00:00","updated":"2026-12-24T10:30:00+00:00",
            "severity":"high","url":"https://github.com/BerriAI/litellm/security/advisories/GHSA-abcd-efgh-ijkl",
            "affected":[{"ecosystem":"pip","package":"litellm","range":"< 1.5","fixed":"1.5"}]}


def data(models=None, incidents=None, advisories=None):
    return (
      {"schema":1,"sources":[{"id":"openai","history_checked_at":CHECKED,"incidents":incidents if incidents is not None else [INCIDENT]}]},
      {"schema":1,"projects":[{"repo":"BerriAI/litellm","checked_at":CHECKED,"status":"fresh","advisories":advisories if advisories is not None else [ADVISORY]}]},
      {"schema":1,"sources":[{"id":"openai","checked_at":CHECKED,"coverage":"official_table","rows":models if models is not None else [MODEL]}]},
    )


def parse_calendar(payload):
    assert payload.endswith(b"\r\n")
    raw = payload.decode("utf-8").split("\r\n")
    assert all(len(line.encode("utf-8")) <= 75 for line in raw)
    lines=[]
    for line in raw:
        if line.startswith(" "):
            lines[-1] += line[1:]
        elif line:
            lines.append(line)
    events=[]
    current=None
    for line in lines:
        if line == "BEGIN:VEVENT":
            current={}
        elif line == "END:VEVENT":
            events.append(current);current=None
        elif current is not None:
            k,v=line.split(":",1);current[k]=v
    return events


class OpsFeeds(unittest.TestCase):
    def files(self, inputs=None):
        with tempfile.TemporaryDirectory() as d:
            return generate(*(inputs or data()), WATCH, Path(d), today=TODAY)

    def test_actual_source_times_and_valid_xml(self):
        f=self.files()
        for path, blob in f.items():
            if path.endswith(".xml"):
                root=ET.fromstring(blob)
                self.assertEqual(root.tag,"rss")
                self.assertIsNotNone(root.find("channel/description"))
        all_feed=ET.fromstring(f["rss/operations/all.xml"])
        items=all_feed.findall("channel/item")
        self.assertEqual(len(items),3)
        self.assertIsNone(all_feed.find("channel/lastBuildDate"))
        found={i.findtext("category").split(" · ")[0]:i for i in items}
        self.assertEqual(found["장애"].findtext("pubDate"),"Wed, 23 Dec 2026 12:30:00 GMT")
        self.assertEqual(found["보안"].findtext("pubDate"),"Wed, 23 Dec 2026 10:30:00 GMT")
        self.assertIsNone(found["모델 종료"].find("pubDate"))  # notice day isn't a source time
        self.assertIn("2026-12-01",found["모델 종료"].findtext("description"))
        self.assertIn("Incident & <markup>",found["장애"].findtext("title"))
        self.assertIn("&lt; 1.5",found["보안"].findtext("description"))
        self.assertIn("1.5",found["보안"].findtext("description"))

    def test_missing_sources_generate_all_permanent_feed_paths(self):
        f=self.files(({}, {"schema":0}, {"schema":1,"sources":[]}))
        # 4 aggregate + 5 incidents + 1 watched repository + 5 retirement + calendar
        self.assertEqual(len(f),16)
        for path,blob in f.items():
            if path.endswith(".xml"):
                rss=ET.fromstring(blob)
                self.assertEqual(len(rss.findall("channel/item")),0)
                self.assertIn("수집 미확인",rss.findtext("channel/description"))
        self.assertEqual(parse_calendar(f[CALENDAR]),[])

    def test_stable_guids_and_uid_across_date_state_update(self):
        old=self.files()
        new=self.files(data(models=[dict(MODEL,deadline="2027-02-01",replacement="new")],
                            incidents=[dict(INCIDENT,state="monitoring",updated_at=CHECKED)],
                            advisories=[dict(ADVISORY,updated=CHECKED)]))
        for p in ("incidents.xml","security.xml","retirements.xml"):
            a=ET.fromstring(old["rss/operations/"+p]).findtext("channel/item/guid")
            b=ET.fromstring(new["rss/operations/"+p]).findtext("channel/item/guid")
            self.assertEqual(a,b)
        a=parse_calendar(old[CALENDAR])[0];b=parse_calendar(new[CALENDAR])[0]
        self.assertEqual(a["UID"],b["UID"])
        self.assertEqual(a["DTSTART;VALUE=DATE"],"20270105")
        self.assertEqual(b["DTSTART;VALUE=DATE"],"20270201")
        self.assertEqual(b["DTEND;VALUE=DATE"],"20270202")
        self.assertEqual(a["DTSTAMP"],"20261224T170300Z")
        self.assertEqual(a["TRANSP"],"TRANSPARENT")
        self.assertIn("model\\;foo\\,bar",a["DESCRIPTION"])
        self.assertIn("https://developers.openai.com/api/docs/deprecations#model",a["URL"])

    def test_scope_and_calendar_eligibility(self):
        models=[MODEL,dict(MODEL,context="API product B"),
                dict(MODEL,regions=["us-west-2"]),
                dict(MODEL,model="old", deadline="2026-12-24"),
                dict(MODEL,model="retired", state="retired"),
                dict(MODEL,model="uncertain",date_kind="not_before"),
                dict(MODEL,model="unknown",date_kind="unknown",deadline=None),
                dict(MODEL,model="active",state="active")]
        f=self.files(data(models=models))
        e=parse_calendar(f[CALENDAR])
        self.assertEqual(len(e),3)
        self.assertEqual(len({x["UID"] for x in e}),3)
        self.assertEqual(len(ET.fromstring(f["rss/operations/retirements.xml"]).findall("channel/item")),7)

    def test_unsafe_urls_and_malicious_paths_rejected(self):
        f=self.files(data(models=[dict(MODEL,source_url="https://bad.com/foo")],
              incidents=[dict(INCIDENT,url="https://status.openai.com.evil.com/incident1")],
              advisories=[dict(ADVISORY,url="https://github.com/other/project/security/advisories/" + ADVISORY["id"])]))
        self.assertEqual(len(ET.fromstring(f["rss/operations/all.xml"]).findall("channel/item")),0)
        self.assertEqual(parse_calendar(f[CALENDAR]),[])

    def test_rolling_window_uses_actual_updates_and_keeps_future(self):
        old="2026-01-01T02:00:00+00:00"
        i,s,d=data(models=[dict(MODEL,deadline="2027-05-01",notice="2026-01-01"),
                           dict(MODEL,model="historical",deadline="2026-01-04",notice="2026-01-01",state="retired")],
                   incidents=[dict(INCIDENT,start=old,end=old,updated_at=old),
                              dict(INCIDENT,id="ongoing",start=old,end=None,updated_at=None,state="ongoing")],
                   advisories=[dict(ADVISORY,published=old,updated=old),dict(ADVISORY,id="GHSA-abcd-efgh-mnop",published=old,updated=CHECKED)])
        f=self.files((i,s,d))
        self.assertEqual(len(ET.fromstring(f["rss/operations/incidents.xml"]).findall("channel/item")),1)
        rss=ET.fromstring(f["rss/operations/security.xml"])
        self.assertEqual(len(rss.findall("channel/item")),1)
        self.assertEqual(rss.findtext("channel/item/pubDate"),"Thu, 01 Jan 2026 02:00:00 GMT")
        self.assertEqual(len(ET.fromstring(f["rss/operations/retirements.xml"]).findall("channel/item")),1)
        self.assertEqual(len(parse_calendar(f[CALENDAR])),1)

    def test_stale_records_labeled_and_folded(self):
        i,s,d=data(models=[dict(MODEL,replacement="가나다라마바사"*40)])
        i["sources"][0]["history_error"]="HTTP 403"
        s["projects"][0]["status"]="stale"
        d["sources"][0]["error"]="HTTPError"
        f=self.files((i,s,d))
        self.assertIn("마지막 성공 기록",ET.fromstring(f["rss/operations/incidents.xml"]).findtext("channel/description"))
        self.assertIn("마지막 성공 기록",ET.fromstring(f["rss/operations/security.xml"]).findtext("channel/description"))
        self.assertIn("마지막 성공 기록",parse_calendar(f[CALENDAR])[0]["DESCRIPTION"])


if __name__ == "__main__":
    unittest.main()
