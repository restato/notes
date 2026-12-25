"""Real Chromium check of the built static site. No external requests needed."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import json, threading
from functools import partial
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parent.parent
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def end_headers(self):
        self.send_header("Cache-Control","no-store")
        super().end_headers()

def check_mobile_reader(browser, base, catalog):
    # Test the iOS standalone detection branch in a real mobile-sized Chromium.
    # This is not an actual iPhone OS install.
    ctx=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,service_workers="allow")
    ctx.add_init_script('Object.defineProperty(navigator,"standalone",{get:()=>true, configurable:true});')
    page=ctx.new_page()
    page.goto(base+"/",wait_until="domcontentloaded")
    dock=page.get_by_role("navigation",name="앱 탐색",exact=True)
    expect(dock).to_be_visible()
    expect(dock.get_by_role("link")).to_have_count(4)
    expect(dock.get_by_role("link",name="피드",exact=True)).to_have_attribute("aria-current","page")
    expect(page.locator(".site-header nav a[href='index.html#feed']")).not_to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    dock.get_by_role("link",name="탐색",exact=True).click()
    expect(dock.get_by_role("link",name="탐색",exact=True)).to_have_attribute("aria-current","page")
    dock.get_by_role("link",name="검색",exact=True).click()
    expect(dock.get_by_role("link",name="검색",exact=True)).to_have_attribute("aria-current","page")
    dock.get_by_role("link",name="보관함",exact=True).click()
    expect(dock.get_by_role("link",name="보관함",exact=True)).to_have_attribute("aria-current","page")
    path="/agent-theater-2026-12-25.html"
    if path not in catalog: path=next(iter(catalog))
    page.goto(base+path,wait_until="domcontentloaded")
    article=page.locator("article.post")
    size=page.locator(".reader-size")
    expect(size).to_be_visible()
    normal=article.evaluate("el=>parseFloat(getComputedStyle(el).fontSize)")
    size.select_option("large")
    expect(article).to_have_attribute("data-reader-size","large")
    assert article.evaluate("el=>parseFloat(getComputedStyle(el).fontSize)")>normal
    expect(dock.get_by_role("link",name="피드",exact=True)).to_have_attribute("aria-current","location")
    expect(page.get_by_role("link",name="이전 화면",exact=True)).to_be_visible()
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    page.mouse.wheel(0,1000)
    page.wait_for_function("""(path)=>{const h=JSON.parse(localStorage.getItem("notes:reader:history:v1")||"[]");const r=h.find(x=>x.path===path);return r?.position?.ratio>.035 && r.position.ratio<.985;}""",arg=path,timeout=15000)
    page.goto(base+"/offline.html",wait_until="domcontentloaded")
    recent=page.locator("#reader-history").get_by_role("link",name="최근 읽기: "+catalog[path]["title"],exact=True)
    expect(recent).to_be_visible()
    recent.click()
    expect(size).to_have_value("large")
    resume=page.locator(".reader-resume")
    expect(resume).to_be_visible()
    resume.click()
    page.wait_for_function("window.scrollY>100",timeout=10000)
    # Clear only history, never the explicitly saved offline item.
    page.locator(".pwa-toolbar").scroll_into_view_if_needed()
    save=page.get_by_role("button",name="오프라인 저장",exact=True)
    expect(save).to_be_enabled(timeout=20000)
    save.click()
    expect(page.get_by_role("button",name="저장됨 · 삭제")).to_be_visible(timeout=60000)
    dock.get_by_role("link",name="보관함",exact=True).click()
    expect(page.locator("#offline-list").get_by_role("link",name=catalog[path]["title"],exact=True)).to_be_visible()
    page.get_by_role("button",name="최근 읽은 글 기록만 지우기").click()
    expect(page.get_by_text("최근 읽기 기록을 지웠어요. 오프라인에 저장한 글은 그대로입니다.",exact=True)).to_be_visible()
    expect(page.locator("#offline-list").get_by_role("link",name=catalog[path]["title"],exact=True)).to_be_visible()
    ctx.set_offline(True)
    page.goto(base+"/gpus.html",wait_until="domcontentloaded")
    expect(page.locator("#offline-fallback")).to_be_visible()
    expect(dock.get_by_role("link",name="보관함",exact=True)).to_have_attribute("aria-current","page")
    page.locator("#offline-list").get_by_role("link",name=catalog[path]["title"],exact=True).click()
    expect(article).to_be_visible()
    expect(size).to_have_value("large")
    expect(dock).to_be_visible()
    ctx.close()
    print("Mobile reader check passed: standalone four-tab navigation, web layout isolation, font persistence, read resume, recent history clear, saved article preserved offline.")

def main():
    catalog=json.loads((ROOT/"offline-catalog.json").read_text())["articles"]
    path=next(k for k,v in catalog.items() if any(a.endswith(".svg") and "/images/" in a for a in v["assets"]))
    httpd=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(ROOT)))
    thread=threading.Thread(target=httpd.serve_forever,daemon=True);thread.start()
    base=f"http://127.0.0.1:{httpd.server_port}"
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(channel="chrome",headless=True,args=["--no-sandbox"])
            ctx=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True,service_workers="allow")
            page=ctx.new_page()
            home_requests=[]
            page.on("request",lambda req: home_requests.append(urlsplit(req.url).path) if req.url.startswith(base) else None)
            page.goto(base+"/",wait_until="domcontentloaded")
            expect(page.locator("#feed-list .feed-item").first).to_be_visible()
            assert home_requests.count("/home-feed-data.json")==1,home_requests
            assert not set(home_requests).intersection({"/search-index.json","/links.json","/models.html","/personas.json"}),home_requests
            page.locator('[data-feed-filter="model"]').click()
            expect(page.locator("#feed-list .feed-item").first).to_be_visible()
            print("Home projection test passed: one feed data request, model filter works.")
            expect(page.get_by_role("link",name="앱 설치 · 오프라인 보관함")).to_be_visible()
            expect(page.locator("nav.notes-app-dock")).to_have_count(0)
            manifest=ctx.request.get(base+"/manifest.webmanifest").json()
            assert manifest["display"]=="standalone"
            assert {"192x192","512x512"} <= {i["sizes"] for i in manifest["icons"]}
            page.goto(base+path,wait_until="domcontentloaded")
            save=page.get_by_role("button",name="오프라인 저장",exact=True)
            expect(save).to_be_enabled(timeout=20000);save.click()
            expect(page.get_by_role("button",name="저장됨 · 삭제")).to_be_visible(timeout=60000)
            title=page.locator("article.post h1").inner_text()
            page.goto(base+"/offline.html",wait_until="domcontentloaded")
            expect(page.locator("#offline-list").get_by_role("link",name=catalog[path]["title"],exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),"Mobile overflow"
            # Verify fallback and image layout with actual browser network loss.
            ctx.set_offline(True)
            page.goto(base+"/",wait_until="domcontentloaded")
            expect(page.locator("#offline-fallback")).to_be_visible(timeout=15000)
            page.locator("#offline-list").get_by_role("link",name=catalog[path]["title"],exact=True).click()
            expect(page.locator("article.post h1")).to_have_text(title)
            image=page.locator('article.post img[src*="images/"]').first
            image.scroll_into_view_if_needed()
            expect(image).to_be_visible()
            page.wait_for_function("(img)=>img.complete && img.naturalWidth>0",arg=image.element_handle(),timeout=15000)
            page.goto(base+"/gpus.html",wait_until="domcontentloaded")
            expect(page.locator("#offline-fallback")).to_be_visible()
            # No cached live dashboard while offline; remove the article from the offline library.
            page.get_by_role("button",name=catalog[path]["title"]+" 삭제").click()
            expect(page.get_by_text("아직 저장한 글이 없어요.",exact=False)).to_be_visible()
            page.goto(base+path,wait_until="domcontentloaded")
            expect(page.locator("#offline-fallback")).to_be_visible()
            ctx.set_offline(False)
            page.goto(base+path,wait_until="domcontentloaded")
            expect(page.locator("article.post h1")).to_have_text(title)
            ctx.close()
            check_mobile_reader(browser, base, catalog)
            browser.close()
        print("PWA browser check passed: mobile viewport, save, offline launch, offline body/image, live-data fallback, local removal, recovery.")
    finally:
        httpd.shutdown()
if __name__=="__main__":main()
