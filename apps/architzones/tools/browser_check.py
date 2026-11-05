"""Offline browser, mapping and interaction checks with screenshots and JSON results."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import argparse
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
OUTPUT = APP / "verification"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


CLICK_POINT = """id => {
  const v = arcTest.viewer, candidates = v.meshes.filter(m => m.userData.partId === id);
  const rect = v.renderer.domElement.getBoundingClientRect();
  let fallback = null;
  v.root.updateMatrixWorld(true); v.camera.updateMatrixWorld(true);
  for (const mesh of candidates) {
    const pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i=0; i<count-2; i+=Math.max(3, Math.floor(count/600/3)*3)) {
      const points = [0,1,2].map(k => { const j = index ? index.getX(i+k) : i+k; return v.camera.position.clone().set(pos.getX(j),pos.getY(j),pos.getZ(j)); });
      const point = points[0].add(points[1]).add(points[2]).multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld).project(v.camera);
      const x = Math.round(rect.left + (point.x+1)*rect.width/2), y = Math.round(rect.top + (1-point.y)*rect.height/2);
      if (point.z < 1 && x > Math.max(10,rect.left+15) && x < Math.min(innerWidth-10,rect.right-15) && y > Math.max(10,rect.top+20) && y < Math.min(innerHeight-10,rect.bottom-65) && document.elementFromPoint(x,y) === v.renderer.domElement && v.pick(x,y) === id) {
        fallback ||= {x,y};
        if ([[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy]) => v.pick(x+dx,y+dy) === id)) return {x,y};
      }
    }
  }
  return fallback;
}"""


def settle_canvas(page):
    page.locator('#model-canvas').scroll_into_view_if_needed()
    # Focus and smooth scrolling can move the stage after Playwright's scroll.
    page.evaluate("""() => new Promise(resolve => {
      let previous = '', stable = 0, frames = 0;
      const check = () => {
        const rect = document.getElementById('model-canvas').getBoundingClientRect();
        const current = [scrollX, scrollY, rect.x, rect.y, rect.width, rect.height].join(',');
        stable = current === previous ? stable + 1 : 0;
        previous = current;
        if (stable >= 3 || ++frames >= 120) resolve();
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    })""")


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--arc', action='append', help='Restrict the browser pass to an ARC id')
    args = parser.parse_args()
    OUTPUT.mkdir(exist_ok=True)
    (OUTPUT / "screenshots").mkdir(exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(APP)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/"
    errors, requests, results = [], [], []
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("CHROME_PATH", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True,
                args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
            context = browser.new_context(viewport={"width": 1536, "height": 1100}, device_scale_factor=1, has_touch=True)
            context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
            page.on("response", lambda response: requests.append({"url": response.url, "status": response.status}) if response.status >= 400 else None)
            page.goto(url + "?test=1", wait_until="networkidle")
            page.wait_for_function("window.arcTest?.ready", timeout=90000)
            catalog = json.loads((APP / "data/catalog.json").read_text())
            page.locator('#arc-search').fill('Queen')
            assert page.locator('[data-arc]:visible').count() == 1
            page.locator('#arc-search').fill('')
            for arc in [a for a in catalog["arcs"] if not args.arc or a['id'] in args.arc]:
                ident = arc["id"]
                page.locator(f'[data-arc="{ident}"]').click()
                page.wait_for_function("id => arcTest.ready && arcTest.data.id === id", arg=ident, timeout=90000)
                page.evaluate("""() => { window.pointerAudit=[]; const canvas=document.getElementById('model-canvas');
                  for(const [type,handler] of window.pointerAuditHandlers || []) canvas.removeEventListener(type,handler,true);
                  window.pointerAuditHandlers=[];
                  for (const type of ['pointerdown','pointerup']) { const handler=event => {
                    const rect=canvas.getBoundingClientRect(); pointerAudit.push({type,x:event.clientX,y:event.clientY,
                      hit:arcTest.viewer.pick(event.clientX,event.clientY),selected:arcTest.state.selected,rect:{x:rect.x,y:rect.y},pointer:arcTest.viewer.pointer});
                    if(pointerAudit.length>12) pointerAudit.shift();
                  }; canvas.addEventListener(type,handler,true); pointerAuditHandlers.push([type,handler]); } }""")
                counts = page.evaluate("({ records: arcTest.data.parts.length, nodes: arcTest.viewer.nodes.size, meshes: arcTest.viewer.meshes.length, images: arcTest.viewer.renderer.info.memory.textures })")
                assert counts["nodes"] == arc["coverage"]["partsWithGeometry"]
                assert page.locator('#part-filter').input_value() == 'visible'
                assert page.locator('#hitzone-mode').get_attribute('aria-pressed') == 'true'
                assert page.evaluate("arcTest.viewer.meshes.every(m => m.material === m.userData.colorMaterial)")
                assert page.locator(".part-button").count() == counts["nodes"]
                page.locator('#part-filter').select_option('all')
                assert page.locator('.part-button').count() == counts['records']
                page.locator('#part-filter').select_option('visible')
                picks = []
                part_ids = page.evaluate("arcTest.data.parts.filter(p => p.geometry).map(p => p.id)")
                # Check every selectable part, including concealed geometry, by
                # isolating it then clicking a projected triangle on its surface.
                for part_id in part_ids:
                    page.evaluate("id => arcTest.selectPart(id)", part_id)
                    if page.locator('#isolate').get_attribute('aria-pressed') != 'true':
                        page.locator('#isolate').click()
                    page.locator('#focus-part').click()
                    settle_canvas(page)
                    point = page.evaluate(CLICK_POINT, part_id)
                    assert point, f"No clickable surface: {ident}/{part_id}"
                    # Select a different record so the physical click must change it.
                    other = next(p for p in part_ids if p != part_id)
                    page.evaluate("id => { arcTest.state.selected = id; }", other)
                    page.mouse.move(1,1)
                    page.mouse.move(point['x'], point['y'])
                    tip = page.locator('#shot-tooltip')
                    tip.wait_for(state='visible',timeout=10000)
                    assert tip.get_attribute('data-part') == part_id
                    assert 'Damage reaching frame' in tip.inner_text() or 'setting OFF' in tip.inner_text()
                    assert page.evaluate('arcTest.state.selected') == other, 'Hover changed selection'
                    scroll_before_click = page.evaluate('scrollY')
                    page.mouse.click(point["x"], point["y"])
                    assert page.evaluate("arcTest.state.selected") == part_id, f"Wrong pick: {ident}/{part_id} point={point}; audit={page.evaluate('pointerAudit')}"
                    assert page.locator('[data-part][aria-pressed="true"]').get_attribute('data-part') == part_id
                    assert abs(page.evaluate('scrollY') - scroll_before_click) <= 1, 'Model selection scrolled the page'
                    picks.append(part_id)
                page.locator('#restore').click()
                page.locator('#reset-camera').click()
                settle_canvas(page)
                assembled_picks = []
                # Confirm nearest-surface selection on the full assembled model,
                # in addition to exhaustive isolated/concealed-surface checks.
                for part_id in part_ids:
                    point = page.evaluate(CLICK_POINT, part_id)
                    if point:
                        page.mouse.click(point['x'], point['y'])
                        assert page.evaluate('arcTest.state.selected') == part_id
                        assembled_picks.append(part_id)
                    if len(assembled_picks) == 4:
                        break
                assert len(assembled_picks) >= 2, f'Too few full-model selection checks: {ident}'
                page.locator('#original-mode').click()
                showcase = {'bastion':'Weakpoint_02', 'wasp':'Thruster_L_01', 'snitch':'Head_01', 'leaper':'Core'}.get(ident, assembled_picks[0])
                page.evaluate('id => arcTest.selectPart(id)', showcase)
                page.evaluate("window.scrollTo(0,0); document.getElementById('part-list').scrollTop=0")
                page.mouse.move(1, 1)
                page.screenshot(path=str(OUTPUT / f"screenshots/{ident}-desktop.png"), full_page=False)
                # A card must stay inside the viewport, dismiss with Escape, and
                # refresh from the current weapon/distance when hovered again.
                settle_canvas(page)
                hover_part = assembled_picks[0]
                point = page.evaluate(CLICK_POINT, hover_part)
                page.mouse.move(point['x'], point['y'])
                page.locator('#shot-tooltip').wait_for(state='visible')
                bounds = page.locator('#shot-tooltip').bounding_box()
                assert bounds['x'] >= 0 and bounds['x']+bounds['width'] <= 1536
                assert bounds['y'] >= 0 and bounds['y']+bounds['height'] <= 1100
                page.screenshot(path=str(OUTPUT / f'screenshots/{ident}-hover.png'))
                page.keyboard.press('Escape')
                assert page.locator('#shot-tooltip').is_hidden()
                page.locator('#hitzone-mode').click()
                page.locator('#reveal').click()
                page.locator('#explode').fill('0.3')
                page.screenshot(path=str(OUTPUT / f"screenshots/{ident}-layers.png"), full_page=False)
                page.locator('#restore').click()
                part_id = part_ids[0]
                page.evaluate("id => arcTest.selectPart(id)", part_id)
                page.locator('#hide-part').click()
                assert page.evaluate("id => !arcTest.viewer.nodes.get(id).visible", part_id)
                assert page.locator(f'.part-button[data-part="{part_id}"]').count() == 1
                page.locator('#restore').click()
                assert page.evaluate("[...arcTest.viewer.nodes.values()].every(n => n.visible)")
                page.locator('#cutaway').click()
                assert page.evaluate("arcTest.viewer.meshes.every(m => [m.material].flat().every(mat => mat.clippingPlanes.length === 1))")
                page.locator('#restore').click()
                page.locator('#part-search').fill('unfindable-part')
                assert page.locator('.part-button').count() == 0
                page.locator('#part-search').fill('')
                # Camera drags must preserve selection.
                before = page.evaluate('arcTest.state.selected')
                initial_camera = page.evaluate('arcTest.viewer.camera.position.toArray()')
                canvas = page.locator('#model-canvas').bounding_box()
                page.mouse.move(canvas['x'] + 140, canvas['y'] + 130)
                page.mouse.down(); page.mouse.move(canvas['x'] + 240, canvas['y'] + 170, steps=12); page.mouse.up()
                assert page.evaluate('arcTest.state.selected') == before
                assert page.evaluate('arcTest.viewer.camera.position.toArray()') != initial_camera
                page.locator('#reset-camera').click()
                before_zoom = page.evaluate('arcTest.viewer.camera.position.distanceTo(arcTest.viewer.controls.target)')
                page.locator('#zoom-in').click()
                assert page.evaluate('arcTest.viewer.camera.position.distanceTo(arcTest.viewer.controls.target)') < before_zoom
                page.locator('#zoom-out').click()
                settle_canvas(page)
                canvas = page.locator('#model-canvas').bounding_box()
                page.mouse.move(canvas['x']+140, canvas['y']+130)
                page.mouse.down(button='right')
                page.mouse.move(canvas['x']+190, canvas['y']+160, steps=5)
                page.mouse.up(button='right')
                assert page.evaluate('arcTest.viewer.controls.target.length()') > .001
                page.locator('#reset-camera').click()
                assert page.evaluate('arcTest.viewer.controls.target.length()') < .00001
                if ident == 'bastion':
                    page.evaluate("arcTest.selectPart('Weakpoint_02')")
                    assert '450' in page.locator('#part-details').inner_text()
                    assert '90 extra Break DMG' in page.locator('#part-details').inner_text()
                    page.locator('#preview-break').click()
                    assert page.evaluate("arcTest.state.previewHidden.has('Insides_02') && !arcTest.viewer.nodes.get('Insides_02').visible")
                    page.locator('#restore').click()
                page.locator('#weapon').select_option('HandCannon_SingleAction_01')
                page.locator('#damage-mode').select_option('distance')
                page.locator('#distance').fill('5')
                assert 'falloff 1.2x' in page.locator('#damage-results').inner_text()
                settle_canvas(page)
                point = page.evaluate(CLICK_POINT, hover_part)
                if point:
                    page.mouse.move(1,1)
                    page.mouse.move(point['x'],point['y'])
                    page.locator('#shot-tooltip').wait_for(state='visible')
                    assert '5 m / distance falloff applied' in page.locator('#shot-tooltip').inner_text()
                page.locator('#weapon').select_option('Launcher_AntiArc_Medium_01')
                page.locator('#damage-mode').select_option('baseline')
                assert 'OFF scenario' in page.locator('#damage-results').inner_text() and 'ON scenario' in page.locator('#damage-results').inner_text()
                page.locator('#weapon').select_option('HandCannon_SingleAction_01')
                page.set_viewport_size({'width': 390, 'height': 844})
                page.locator('#original-mode').click()
                page.locator('#reset-camera').click()
                page.evaluate('window.scrollTo(0,0)')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'Mobile overflow: {ident}'
                page.screenshot(path=str(OUTPUT / f'screenshots/{ident}-mobile.png'))
                page.locator('#part-search').fill(part_id)
                button = page.locator(f'.part-button[data-part="{part_id}"]')
                button.focus(); page.keyboard.press('Enter')
                assert page.evaluate('arcTest.state.selected') == part_id
                page.locator('#part-search').fill('')
                # Actual touch selection on the resized mobile viewport.
                page.evaluate('id => arcTest.selectPart(id)', part_id)
                page.locator('#isolate').click()
                page.locator('#focus-part').click()
                settle_canvas(page)
                point = page.evaluate(CLICK_POINT, part_id)
                assert point, f'No mobile touch target: {ident}/{part_id}'
                other = next(p for p in part_ids if p != part_id)
                page.evaluate('id => { arcTest.state.selected=id; }', other)
                page.touchscreen.tap(point['x'], point['y'])
                assert page.evaluate('arcTest.state.selected') == part_id
                page.locator('#restore').click()
                page.set_viewport_size({'width':1536,'height':1100})
                results.append({'arc':ident, **counts, 'surfaceClicksVerified':len(picks), 'partsClicked':picks,
                                'assembledPartsClicked':assembled_picks,
                                'checks':['geometry-only default','hitzone-color default','model/list synchronization','hover shot details','hover preserves selection','tooltip viewport bounds','Escape dismissal','isolation','hidden-part retention','restore','cutaway','drag guard','search','keyboard selection','mobile overflow','mobile touch selection','damage controls']})
                print(f"{ident}: {len(picks)} actual surface clicks and desktop/mobile controls passed", flush=True)
            # Rapid ARC switching exercises stale load disposal.
            if len(catalog['arcs']) > 1:
                page.evaluate("async () => { const a=arcTest.switchArc('wasp'); const b=arcTest.switchArc('snitch'); await Promise.all([a,b]); }")
                page.wait_for_function("arcTest.ready && arcTest.data.id === 'snitch'")
            assert not errors, errors
            assert not requests, requests
            write_result = {'browser':'Chromium (installed Chrome), software WebGL; network blocked except localhost',
                            'desktop': [1536,1100], 'mobile':[390,844], 'arcs':results, 'browserErrors':errors, 'httpErrors':requests}
            filename = 'browser-results.json' if not args.arc else 'browser-results-' + '-'.join(args.arc) + '.json'
            (OUTPUT / filename).write_text(json.dumps(write_result,indent=2)+'\n')
            browser.close()
    finally:
        server.shutdown(); server.server_close()


if __name__ == '__main__':
    run()
