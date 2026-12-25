"""Real Chromium check of the built static site. No external requests needed."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import json, threading
from functools import partial
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parent.parent
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def end_headers(self):
        self.send_header("Cache-Control","no-store")
        super().end_headers()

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
            page.goto(base+"/",wait_until="domcontentloaded")
            expect(page.get_by_role("link",name="앱 설치 · 오프라인 보관함")).to_be_visible()
            manifest=ctx.request.get(base+"/manifest.webmanifest").json()
            assert manifest["display"]=="standalone"
            assert {"192x192","512x512"} <= {i["sizes"] for i in manifest["icons"]}
            page.goto(base+path,wait_until="domcontentloaded")
            save=page.get_by_role("button",name="오프라인 저장",exact=True)
            expect(save).to_be_enabled(timeout=20000);save.click()
            expect(page.get_by_role("button",name="저장됨 · 삭제")).to_be_visible(timeout=60000)
            title=page.locator("article.post h1").inner_text()
            page.goto(base+"/offline.html",wait_until="domcontentloaded")
            expect(page.get_by_role("link",name=catalog[path]["title"],exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),"Mobile overflow"
            # Verify fallback and image layout with actual browser network loss.
            ctx.set_offline(True)
            page.goto(base+"/",wait_until="domcontentloaded")
            expect(page.locator("#offline-fallback")).to_be_visible(timeout=15000)
            page.get_by_role("link",name=catalog[path]["title"],exact=True).click()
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
            browser.close()
        print("PWA browser check passed: mobile viewport, save, offline launch, offline body/image, live-data fallback, local removal, recovery.")
    finally:
        httpd.shutdown()
if __name__=="__main__":main()
