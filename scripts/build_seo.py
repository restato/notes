#!/usr/bin/env python3
"""Pre-render useful navigation for humans and crawlers, with no external calls."""
from __future__ import annotations
import argparse
from collections import defaultdict, deque
import html
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent.parent
BASE="https://notes.restatolabs.com"
SAFE_ARTICLE=re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]*\.html$")
TOKEN=re.compile(r"[a-zA-Z][a-zA-Z0-9_-]{2,}|[가-힣]{2,}")
STOP={"노트","공식","기능","하나씩","모델","도구","실무","정리","비교","가이드","무엇","어떻게","있나요","있는","쓰는","하는","한다","위해","기준","모델뉴스","오늘","이번","주목","최근","the","and","for","with"}

def esc(s): return html.escape(str(s or ""),quote=True)
def ordered(posts):
    return sorted(posts,key=lambda p:(p.get("datetime") or p["date"],p["url"]),reverse=True)
def terms(p):
    return {x.lower() for x in TOKEN.findall(str(p.get("title",""))+" "+str(p.get("summary",""))) if x.lower() not in STOP}
def real_tags(p):
    return {str(t).lower() for t in p.get("tags",[]) if t != p.get("series") and t}
def related(me, posts):
    tags=real_tags(me); words=terms(me)
    choices=[]
    for p in posts:
        if p["url"]==me["url"]:continue
        overlap=len(tags&real_tags(p))
        common=len(words&terms(p))
        same=int(p.get("series")==me.get("series"))
        # Explicit shared tool tags outrank incidental shared series.
        score=overlap*8+min(common,4)*2+same
        if score>0:choices.append((score,p.get("datetime") or p["date"],p["url"],p))
    return [x[-1] for x in sorted(choices,key=lambda x:x[:3],reverse=True)[:4]]

def item(p,desc=False):
    meta=f'<span class="archive-meta">{esc(p.get("series"))} · <time datetime="{esc(p["date"])}">{esc(p["date"])}</time></span>'
    summary=f'<p>{esc(p.get("summary"))}</p>' if desc and p.get("summary") else ""
    return f'<li><a href="{esc(p["url"])}">{esc(p["title"])}</a>{meta}{summary}</li>'
def archive(posts):
    groups=defaultdict(list)
    for p in ordered(posts): groups[p["series"]].append(p)
    parts=[f'<p class="archive-count">전체 {len(posts)}개 글 · 주제별로 모아보기</p>']
    for series,group in sorted(groups.items(),key=lambda pair:(pair[1][0].get("datetime") or pair[1][0]["date"],pair[0]),reverse=True):
        parts.append(f'<section class="archive-section"><h2>{esc(series)} <small>{len(group)}개</small></h2><ul class="archive-list">')
        parts.extend(item(p) for p in group);parts.append("</ul></section>")
    return "\n".join(parts)
def latest(posts):
    return '<ul class="seo-latest-list">'+''.join(item(p,True) for p in ordered(posts)[:12])+'</ul>'

def article_links(p,posts):
    same=sorted((a for a in posts if a["series"]==p["series"]),key=lambda x:(x.get("datetime") or x["date"],x["url"]))
    idx=next(i for i,x in enumerate(same) if x["url"]==p["url"])
    pn=""
    if len(same)>1:
        parts=[]
        for side,other,label in [("prev",same[idx-1] if idx>0 else None,"‹ 이전 글"),("next",same[idx+1] if idx+1<len(same) else None,"다음 글 ›")]:
            parts.append(f'<a href="{esc(other["url"])}" class="pn-{side}"><span class="pn-label">{label}</span><span class="pn-title">{esc(other["title"])}</span></a>' if other else "<span></span>")
        pn='<nav class="prev-next" aria-label="이전 글과 다음 글">'+''.join(parts)+'</nav>'
    rel=related(p,posts)
    items="".join(f'<li><a href="{esc(x["url"])}">{esc(x["title"])}</a><span class="related-meta">{esc(x["series"])} · {esc(x["date"])}</span></li>' for x in rel)
    if not items:items='<li><a href="archive.html">전체 글 모아보기</a></li>'
    return '<div data-static-post-links="">'+pn+'<section class="related-posts" aria-label="관련 글"><h2>관련 글</h2><ul>'+items+'</ul><p><a href="archive.html">전체 글 모아보기</a></p></section></div>'
def replace_marker(s,key,value):
    start=f"<!-- SEO:{key}:START -->";end=f"<!-- SEO:{key}:END -->"
    pattern=re.escape(start)+r".*?"+re.escape(end)
    if len(re.findall(pattern,s,re.S))!=1:raise ValueError("missing or duplicate SEO marker "+key)
    return re.sub(pattern,lambda _:start+"\n"+value+"\n"+end,s,flags=re.S)
def insert_article(s,block):
    # The generated block may be refreshed repeatedly without duplicating.
    start="<!-- SEO:RELATED:START -->";end="<!-- SEO:RELATED:END -->"
    existing=re.escape(start)+r".*?"+re.escape(end)
    if re.search(existing,s,re.S):return replace_marker(s,"RELATED",block)
    # All editorial source pages have a single article.post. Nested article
    # elements are rejected rather than silently inserting in the wrong place.
    matches=list(re.finditer(r"</article\s*>",s,re.I))
    if len(matches)!=1:raise ValueError(f"expected single article close, got {len(matches)}")
    pos=matches[0].start()
    return s[:pos]+start+"\n"+block+"\n"+end+"\n"+s[pos:]
class Page(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.links=set();self.meta={};self.canonical=[];self.title_parts=[];self.title=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="meta":self.meta[a.get("name") or a.get("property")]=a.get("content")
        if tag=="title":self.title=True
        if tag=="link" and a.get("rel")=="canonical":self.canonical.append(a.get("href"))
        if tag=="a":
            u=urlsplit(a.get("href") or "")
            if u.scheme and u.scheme not in ("http","https"):return
            if u.netloc and u.netloc!="notes.restatolabs.com":return
            path=u.path.lstrip("/")
            if path in ("","./"):path="index.html"
            if SAFE_ARTICLE.fullmatch(path):self.links.add(path)
    def handle_endtag(self,t):
        if t=="title":self.title=False
    def handle_data(self,d):
        if self.title:self.title_parts.append(d)
def reachable(pages):
    dist={"index.html":0};queue=deque(dist)
    while queue:
        name=queue.popleft()
        for url in pages[name].links:
            if url in pages and url not in dist:
                dist[url]=dist[name]+1;queue.append(url)
    return dist
def write(p,s):p.write_text(s,encoding="utf-8")
def build(root,posts):
    index=root/"index.html";arc=root/"archive.html"
    write(index,replace_marker(index.read_text(),"LATEST",latest(posts)))
    write(arc,replace_marker(arc.read_text(),"ARCHIVE",archive(posts)))
    for p in posts:
        path=root/p["url"];write(path,insert_article(path.read_text(),article_links(p,posts)))
def validate(root,posts):
    pages={}
    for path in root.glob("*.html"):
        p=Page();p.feed(path.read_text());pages[path.name]=p
    dist=reachable(pages)
    missing=[p["url"] for p in posts if p["url"] not in dist or dist[p["url"]]>2]
    if missing:raise ValueError("article not reachable within two HTML links: "+repr(missing))
    canonical_seen=set()
    for name,page in pages.items():
        if name=="404.html":continue
        expected=BASE+("/" if name=="index.html" else "/"+name)
        if page.canonical!=[expected]:raise ValueError(name+": bad canonical "+repr(page.canonical))
        if expected in canonical_seen:raise ValueError("duplicate canonical")
        canonical_seen.add(expected)
        if not "".join(page.title_parts).strip() or not page.meta.get("description"):raise ValueError(name+": missing title/description")
        og=page.meta.get("og:image")
        if not og or not urlsplit(og).netloc=="notes.restatolabs.com" or not (root/urlsplit(og).path.lstrip("/")).is_file():raise ValueError(name+": missing OG image")
    print(f"SEO: {len(posts)}개 글, HTML 링크 2단계 이내 {len(posts)}개 · canonical/공유 이미지 검증 {len(pages)-1}개")
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--root",type=Path,default=ROOT);args=ap.parse_args()
    root=args.root.resolve();posts=json.loads((root/"search-index.json").read_text())
    if not isinstance(posts,list) or not posts or any(not isinstance(p,dict) or not SAFE_ARTICLE.fullmatch(p.get("url","")) or not (root/p["url"]).is_file() for p in posts): raise ValueError("Invalid or empty article index")
    if len({p["url"] for p in posts})!=len(posts):raise ValueError("duplicate articles")
    build(root,posts);validate(root,posts)
if __name__=="__main__":main()
