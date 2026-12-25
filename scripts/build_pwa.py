#!/usr/bin/env python3
"""Decoration and offline catalog generated in the deployment artifact only."""
from __future__ import annotations
import argparse, hashlib, html, json, re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT=Path(__file__).resolve().parent.parent
ORIGIN="notes.restatolabs.com"
ASSET_EXT={".css",".js",".png",".jpg",".jpeg",".webp",".avif",".gif",".svg",".ico",".woff",".woff2",".webmanifest"}
ICONS=["/pwa-icon-192.png","/pwa-icon-512.png","/pwa-maskable-512.png","/apple-touch-icon.png"]
MARKER_START="<!-- NOTES:PWA:START -->"
MARKER_END="<!-- NOTES:PWA:END -->"
FOOTER="<span class=\"pwa-footer\"><a href=\"/offline.html\">앱·보관함</a></span>"
class Assets(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.assets=set();self.meta={}
    def handle_starttag(self,tag,attrs):
        a=dict(attrs); val=None
        if tag=="meta": self.meta[a.get("name") or a.get("property")]=a.get("content")
        if tag in {"script","img","source"}: val=a.get("src")
        if tag=="link" and set((a.get("rel") or "").split()) & {"stylesheet","icon","apple-touch-icon","manifest"}:val=a.get("href")
        if tag in {"img","source"} and a.get("srcset"):raise ValueError("srcset must be explicitly supported before offline publication")
        if not val:return
        u=urlsplit(val)
        if u.scheme not in ("","https","http") or (u.netloc and u.netloc!=ORIGIN):return
        path="/"+u.path.lstrip("/")
        if Path(unquote(path)).suffix.lower() in ASSET_EXT:
            self.assets.add(path+("?" + u.query if u.query else ""))
def assets(path,root):
    parser=Assets();parser.feed(path.read_text(encoding="utf-8"))
    for url in parser.assets:
        target=(root/unquote(urlsplit(url).path).lstrip("/")).resolve()
        if not target.is_relative_to(root) or not target.is_file():raise ValueError(f"{path.name}: missing local offline asset {url}")
    return sorted(parser.assets)
def bake(root):
    posts=json.loads((root/"search-index.json").read_text())
    article_paths={p["url"]:p for p in posts}
    extensions=("pwa.css","pwa.js","app-shell.css","app-shell.js","reader.css","reader.js")
    version=hashlib.sha256(b"".join((root/name).read_bytes() for name in extensions)).hexdigest()[:12]
    for path in root.glob("*.html"):
        if path.name=="404.html":continue
        source=path.read_text(encoding="utf-8")
        article=path.name in article_paths
        marker=re.escape(MARKER_START)+r".*?"+re.escape(MARKER_END)
        undecorated=re.sub(marker,"",source,flags=re.S)
        block=f'{MARKER_START}\n  <link rel="manifest" href="/manifest.webmanifest">\n'
        for name in extensions:
            if name.startswith("reader.") and not (article or path.name in {"index.html","offline.html"}):continue
            if name.endswith(".css"):
                block+=f'  <link rel="stylesheet" href="/{name}?v={version}">\n'
            else:
                block+=f'  <script defer src="/{name}?v={version}"></script>\n'
        if "apple-touch-icon" not in undecorated:block+='  <link rel="apple-touch-icon" href="/apple-touch-icon.png">\n'
        if "apple-mobile-web-app-capable" not in undecorated:block+='  <meta name="apple-mobile-web-app-capable" content="yes">\n  <meta name="apple-mobile-web-app-title" content="노트">\n'
        if article: block+='  <meta name="notes-offline-article" content="1">\n'
        block+=MARKER_END
        if re.search(marker,source,re.S):
            source=re.sub(marker,lambda _:block,source,flags=re.S)
        else:
            if "</head>" not in source:raise ValueError("No head "+path.name)
            source=source.replace("</head>",block+"\n</head>",1)
        if path.name=="offline.html":
            source=re.sub(r'((?:href|src)=")(style\.css|blog\.js)(?=[?"])',r'\1/\2',source)
        if path.name!="offline.html" and FOOTER not in source and "</footer>" in source:
            source=source.replace("</footer>",FOOTER+"\n</footer>",1)
        path.write_text(source,encoding="utf-8")
    catalog={"schema":1,"articles":{}}
    for filename,p in article_paths.items():
        path=root/filename
        deps=assets(path,root)
        catalog["articles"]["/"+filename]={"title":p["title"],"assets":deps}
    (root/"offline-catalog.json").write_text(json.dumps(catalog,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    shell=sorted(set(["/offline.html",*assets(root/"offline.html",root),*ICONS]))
    for url in shell:
        if not (root/unquote(urlsplit(url).path).lstrip("/")).is_file():raise ValueError("Missing shell asset "+url)
    # New shell only if its actual content or worker changes, not on every scheduled data deploy.
    worker=(root/"sw.js").read_text()
    pattern=r"/\* PWA_CONFIG_START \*/ .*? /\* PWA_CONFIG_END \*/"
    normalized=re.sub(pattern,"/* CONFIG */",worker,flags=re.S)
    hashed=hashlib.sha256(normalized.encode())
    for url in shell:
        hashed.update(url.encode());hashed.update((root/unquote(urlsplit(url).path).lstrip("/")).read_bytes())
    cfg={"version":hashed.hexdigest()[:16],"shell":shell}
    worker,n=re.subn(pattern,lambda _: "/* PWA_CONFIG_START */ "+json.dumps(cfg,separators=(",",":"))+" /* PWA_CONFIG_END */",worker,flags=re.S)
    if n!=1:raise ValueError("Missing worker config marker")
    (root/"sw.js").write_text(worker)
    print(f"PWA: 설치 가능 · {len(article_paths)}개 글 오프라인 저장 가능 · 셸 {len(shell)}개 · 버전 {cfg['version']}")
def main():
    parser=argparse.ArgumentParser();parser.add_argument("--root",type=Path,default=ROOT)
    bake(parser.parse_args().root.resolve())
if __name__=="__main__":main()
