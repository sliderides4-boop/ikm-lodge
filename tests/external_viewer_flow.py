"""Browser regression checks for Sketchfab's async Viewer API and plain iframe fallback."""
import os
from playwright.sync_api import sync_playwright, expect

BASE=os.getenv("LODGE_TEST_URL","http://127.0.0.1:8002")
SCRIPT="https://static.sketchfab.com/api/sketchfab-viewer-1.12.1.js"
MODEL="714b70694e2943c68cfc3ed31234dbce"

def mock(kind):
    return """window.Sketchfab=class{
    constructor(version,frame){window.sdkVersion=version;this.frame=frame}
    init(id,opts){
      window.requestedModel=id;
      if(KIND==='error'){opts.error();return}
      this.frame.src='about:blank';
      const events={};
      const api={addEventListener(name,cb){events[name]=cb},start(){events.viewerready?.()},stop(){},
      getCameraLookAt(cb){if(KIND==='camera-error')cb('camera unavailable');else cb(null,{position:[10,5,4],target:[0,0,1]})},
      setCameraLookAt(p,t,d){window.lastCamera={p,t,d}}};opts.success(api);
    }}""".replace("KIND",repr(kind))

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH","/tmp/chromium"),headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    for kind in ["ready","camera-error","error","sdk-fail"]:
        page=browser.new_page(viewport={"width":1366,"height":900})
        page.route("https://sketchfab.com/models/**", lambda route:route.fulfill(status=200,content_type="text/html",body="<html><body>Standard model viewer</body></html>"))
        page.route(SCRIPT,lambda route:route.abort() if kind=="sdk-fail" else route.fulfill(status=200,content_type="application/javascript",body=mock(kind)))
        page.goto(BASE,wait_until="domcontentloaded")
        page.get_by_role("button",name="Sketchfab room").click()
        if kind=="ready":
            page.wait_for_function("window.lastCamera !== undefined")
            assert page.evaluate("window.sdkVersion")=="1.12.1"
            assert page.evaluate("window.requestedModel")==MODEL
            page.get_by_role("button",name="Camera A different perspective").click()
            page.wait_for_function("Math.abs(window.lastCamera.p[0]-10)>0.1")
            expect(page.get_by_title("Interactive Sketchfab room tour")).to_be_visible()
            page.get_by_role("button",name="Use standard viewer").click()
        elif kind=="camera-error":
            expect(page.locator('[data-viewer-state="manual"]')).to_be_visible()
            expect(page.get_by_title("Interactive Sketchfab room tour")).to_be_visible()
            expect(page.locator(".tour-loading")).to_have_count(0)
            page.get_by_role("button",name="Use standard viewer").click()
        if kind in ["error","sdk-fail"]:
            expect(page.get_by_text("Sketchfab did not finish loading.")).to_be_visible()
            expect(page.get_by_role("button",name="Built-in room")).to_have_attribute("aria-pressed","true")
            page.get_by_role("button",name="Try standard embed").click()
        iframe=page.get_by_title("Standard Sketchfab room viewer")
        expect(iframe).to_be_visible()
        assert MODEL in iframe.get_attribute("src")
        expect(page.get_by_role("link",name="Open in new tab")).to_be_visible()
        page.get_by_role("button",name="Switch to built-in room").click()
        expect(page.get_by_role("button",name="Sketchfab room")).to_have_attribute("aria-pressed","false")
        page.close()
        print("PASS",kind)
    browser.close()
