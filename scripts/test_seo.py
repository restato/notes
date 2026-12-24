import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
import build_seo as seo
import build_indexes as idx

def post(p,title,series="팁",tags=(),date="2026-12-24"):
    return dict(url=p+".html",title=title,series=series,tags=list(tags),date=date,datetime=date+"T00:00:00+09:00",summary="설명")
class SEOTests(unittest.TestCase):
    def test_real_topic_beats_same_series(self):
        main=post("one","vLLM 정리",tags=["vLLM"])
        same=post("two","다른 글")
        topic=post("three","서빙 설정","도구 탐구",tags=["vLLM"])
        self.assertEqual(seo.related(main,[main,same,topic])[0]["url"],"three.html")
    def test_archive_every_article_escapes(self):
        pages=[post("one","A < B & C"),post("two","둘","도구 탐구")]
        result=seo.archive(pages)
        self.assertIn('href="one.html"',result)
        self.assertIn('href="two.html"',result)
        self.assertIn("A &lt; B &amp; C",result)
        self.assertIn("전체 2개",result)
    def test_insertion_is_idempotent_and_no_duplicate(self):
        doc="<main><article class=\"post\"><h1>A</h1></article></main>"
        first=seo.insert_article(doc,"<div>first</div>")
        second=seo.insert_article(first,"<div>second</div>")
        self.assertEqual(second.count("SEO:RELATED:START"),1)
        self.assertNotIn("first",second)
        self.assertIn("second</div>\n<!-- SEO:RELATED:END -->\n</article>",second)
    def test_crawl_uses_actual_href(self):
        ps={}
        for name,content in {"index.html":"<a href='archive.html'>Archive</a>","archive.html":"<a href='post.html'>Post</a>","post.html":""}.items():
            p=seo.Page();p.feed(content);ps[name]=p
        self.assertEqual(seo.reachable(ps)["post.html"],2)
    def test_sitemap_no_index_results_or_mtime(self):
        ns={"s":"http://www.sitemaps.org/schemas/sitemap/0.9"}
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            for name in ("archive.html","search.html","about.html"): (root/name).write_text("")
            x=ET.fromstring(idx.build_sitemap(root,[post("one","글")]))
            urls={n.findtext("s:loc",namespaces=ns):n.findtext("s:lastmod",namespaces=ns) for n in x.findall("s:url",ns)}
            self.assertNotIn(idx.BASE_URL+"/search.html",urls)
            self.assertIn(idx.BASE_URL+"/archive.html",urls)
            self.assertIsNone(urls[idx.BASE_URL+"/about.html"])
            self.assertEqual(urls[idx.BASE_URL+"/one.html"],"2026-12-24")
