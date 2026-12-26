"""Actual WebGL bedroom regression: fixed eye height, navigation, click picking, touch controls."""
import json,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

BASE=os.environ.get("LODGE_TEST_URL","http://127.0.0.1:8010")
out=Path(os.environ.get("PREVIEW_DIR","previews"));out.mkdir(exist_ok=True)
with sync_playwright() as p:
    kwargs={"headless":True,"args":["--no-sandbox","--disable-dev-shm-usage","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}
    if os.environ.get("CHROMIUM_PATH"): kwargs["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=p.chromium.launch(**kwargs)
    page=browser.new_page(viewport={"width":1440,"height":1000})
    errors=[];remote=[];page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:remote.append(r.url) if "sketchfab" in r.url else None)
    page.goto(BASE,wait_until="networkidle")
    page.get_by_role("button",name="Launch 3D room tour").click()
    vp=page.locator(".walk-viewport")
    expect(vp).to_have_attribute("data-tour-state","ready",timeout=90000)
    vp.scroll_into_view_if_needed()
    def pose(): return json.loads(vp.get_attribute("data-position"))
    assert pose()["y"]==1.62 and pose()["z"]>2.3
    page.locator(".room-walk").screenshot(path=str(out/"walk-entry.png"),timeout=90000)
    page.get_by_role("button",name="Bed & linens").click()
    expect(page.get_by_text("IN THE ROOM",exact=True).first).to_be_visible(timeout=90000)
    page.wait_for_function("let p=JSON.parse(document.querySelector('.walk-viewport').dataset.position); Math.abs(p.z-1.28)<.08 && Math.abs(p.x-.05)<.08 && Math.abs(p.yaw)<.05",timeout=90000)
    assert pose()["y"]==1.62
    page.locator(".room-walk").screenshot(path=str(out/"walk-bed.png"),timeout=90000)
    # A click in the central bed/headboard area must resolve to a real intersected mesh.
    canvas=vp.locator("canvas"); rect=canvas.bounding_box()
    canvas.click(position={"x":rect["width"]*.50,"y":rect["height"]*.55})
    expect(page.locator(".walk-inspect strong")).to_have_text("Queen bed",timeout=15000)
    expect(page.get_by_text("An upholstered headboard",exact=False)).to_be_visible()
    page.get_by_role("button",name="Close details").click()
    # Drag changes gaze, not translation or floor height.
    before=pose()
    page.mouse.move(rect["x"]+rect["width"]*.55,rect["y"]+rect["height"]*.55)
    page.mouse.down();page.mouse.move(rect["x"]+rect["width"]*.66,rect["y"]+rect["height"]*.61,steps=5);page.mouse.up()
    after=pose();assert abs(after["yaw"]-before["yaw"])>.1 and after["x"]==before["x"] and after["z"]==before["z"] and after["y"]==1.62
    page.get_by_role("button",name="Window lounge").click()
    page.wait_for_function("let p=JSON.parse(document.querySelector('.walk-viewport').dataset.position); Math.abs(p.x+.90)<.08 && Math.abs(p.z-.62)<.08 && Math.abs(p.yaw-1.35)<.06",timeout=90000)
    page.locator(".room-walk").screenshot(path=str(out/"walk-window.png"),timeout=90000)
    page.get_by_role("button",name="Dressing area").click()
    page.wait_for_function("let p=JSON.parse(document.querySelector('.walk-viewport').dataset.position); Math.abs(p.x-1.30)<.08 && Math.abs(p.z-.62)<.08 && Math.abs(p.yaw+.60)<.06",timeout=90000)
    assert pose()["y"]==1.62
    page.locator(".room-walk").screenshot(path=str(out/"walk-dressing.png"),timeout=90000)
    page.get_by_role("button",name="Return to entrance").click()
    assert pose()["z"]>2.3
    # Keyboard walking into the room, bounded by geometry; press from the focused canvas.
    canvas.focus()
    page.keyboard.down("w");page.wait_for_timeout(2800);page.keyboard.up("w")
    assert pose()["z"]<3.0 and pose()["y"]==1.62
    page.keyboard.down("w");page.wait_for_timeout(4000);page.keyboard.up("w")
    assert -2.12<=pose()["z"]<=3.62 and -2.42<=pose()["x"]<=2.42
    assert not remote,remote
    assert not errors,errors
    page.close()
    mobile=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True,device_scale_factor=1)
    mobile.goto(BASE,wait_until="networkidle")
    mobile.get_by_role("button",name="Launch 3D room tour").tap()
    expect(mobile.locator(".walk-viewport")).to_have_attribute("data-tour-state","ready",timeout=90000)
    before=json.loads(mobile.locator(".walk-viewport").get_attribute("data-position"))
    button=mobile.get_by_role("button",name="Walk forward");button.scroll_into_view_if_needed()
    rect=button.bounding_box();mobile.mouse.move(rect["x"]+rect["width"]/2,rect["y"]+rect["height"]/2);mobile.mouse.down();mobile.wait_for_timeout(1100);mobile.mouse.up()
    after=json.loads(mobile.locator(".walk-viewport").get_attribute("data-position"))
    assert after["z"]<before["z"] and after["y"]==1.62
    mobile.get_by_role("button",name="Reading chair").tap()
    expect(mobile.locator(".walk-inspect strong")).to_have_text("Reading chair")
    assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    mobile.locator(".room-walk").screenshot(path=str(out/"walk-mobile.png"),timeout=90000)
    browser.close()
    print("PASS: actual WebGL rendering, eye-level fixed floor, guided walking, mesh click, drag gaze, collision bounds, mobile movement, no third-party Sketchfab requests")
