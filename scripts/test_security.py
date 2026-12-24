import unittest
from datetime import datetime,timezone
from build_security import normalize, fetch_repo, update, fixed_field, next_cursor, PartialSnapshot

def item(**kwargs):
    d={"state":"published","ghsa_id":"GHSA-aaaa-bbbb-cccc","cve_id":"CVE-2026-1000","published_at":"2026-12-01T23:31:01Z","severity":"high",
        "cvss":{"score":9.1},"cwes":[{"cwe_id":"CWE-79","name":"Cross-site Scripting"}],
        "description":"private exploit text","summary":"exploit title",
        "vulnerabilities":[{"package":{"ecosystem":"pip","name":"langgraph-cli"},"vulnerable_version_range":"< 1.0.1","patched_versions":"1.0.1","vulnerable_functions":["function"]}]}
    d.update(kwargs);return d
P={"repo":"org/repo","name":"Repo"}
class SecurityTests(unittest.TestCase):
    def test_normalize_public(self):
        x=normalize(P["repo"],item());self.assertEqual((x["patch"],x["affected"][0]["package"],x["categories"][0]["id"]),("reported","langgraph-cli","CWE-79"))
        self.assertNotIn("summary",x);self.assertNotIn("description",x);self.assertNotIn("vulnerable_functions",x["affected"][0])
    def test_private_and_withdrawn_never_published(self):
        self.assertIsNone(normalize(P["repo"],item(state="draft")));self.assertIsNone(normalize(P["repo"],item(withdrawn_at="2026-12-01T00:00:00Z")))
    def test_exact_ranges_and_partial_patch(self):
        d=item();d["vulnerabilities"].append({"package":{"ecosystem":"pip","name":"second"},"vulnerable_version_range":"<=2","patched_versions":None})
        x=normalize(P["repo"],d);self.assertEqual(x["patch"],"partial");self.assertEqual(x["affected"][1]["range"],"<=2");self.assertIsNone(x["affected"][1]["fixed"])
    def test_missing_information_not_no_fix(self):
        self.assertEqual(normalize(P["repo"],item(vulnerabilities=[]))["patch"],"unknown")
        self.assertIsNone(fixed_field("None"));self.assertEqual(fixed_field(">= 3.0.1"),">= 3.0.1")
    def test_pagination(self):
        calls=[]
        def reader(repo,n):
            calls.append(n)
            return ([item(ghsa_id="GHSA-aaaa-bbbb-ccc"+("1" if n is None else "2"))],"cursor2" if n is None else None)
        self.assertEqual(len(fetch_repo(P,reader)),2);self.assertEqual(calls,[None,"cursor2"])
        self.assertEqual(next_cursor("org/repo",'<https://api.github.com/repos/org/repo/security-advisories?after=some%3Dcursor>; rel="next"'),"some=cursor")
        with self.assertRaises(ValueError):next_cursor("org/repo",'<https://bad.test/repos/org/repo/security-advisories?after=secret>; rel="next"')
    def test_failure_preserves_previous_snapshot_even_if_zero(self):
        old=update([P],{},reader=lambda _:[],now=lambda:"2026-12-24T00:00:00+00:00")
        def failure(_):raise TimeoutError
        out=update([P],old,reader=failure,now=lambda:"2026-12-25T00:00:00+00:00")
        self.assertEqual(out["projects"][0]["status"],"stale")
        self.assertEqual(out["projects"][0]["checked_at"],old["projects"][0]["checked_at"])
        self.assertEqual(out["projects"][0]["advisories"],[])
        self.assertEqual(update([P],{},reader=failure)["projects"][0]["status"],"unavailable")
    def test_partial_is_explicit_and_preserves_full_history(self):
        def reader(p):
            def pages(repo,cursor):
                if cursor: raise TimeoutError
                return [item()],"next"
            return fetch_repo(p,pages)
        partial=update([P],{},reader=reader)["projects"][0]
        self.assertEqual((partial["status"],partial["complete"],len(partial["advisories"])),("partial",False,1))
        old=update([P],{},reader=lambda _:[normalize(P["repo"],item()),normalize(P["repo"],item(ghsa_id="GHSA-1111-2222-3333"))])
        stale=update([P],old,reader=reader)["projects"][0]
        self.assertEqual((stale["status"],stale["complete"],len(stale["advisories"])),("stale",True,2))
    def test_success_replaces_withdrawn_records(self):
        old=update([P],{},reader=lambda _:[normalize(P["repo"],item())])
        fresh=update([P],old,reader=lambda _:[])
        self.assertEqual(fresh["projects"][0]["advisories"],[])
    def test_invalid_published_data_preserves_on_failure(self):
        with self.assertRaises(ValueError):fetch_repo(P,lambda repo,n:([item(ghsa_id="bad")],False))
