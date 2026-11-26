"""Real WebGL interaction checks for the direct-hit, opt-in analysis dashboard."""
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
from playwright.sync_api import sync_playwright
from guide_browser_check import APP, CLICK_POINT, QuietHandler, choose_arc, settle_canvas

OUTPUT = APP / 'verification/target-setup'


def visible_plate(page):
    ids = page.evaluate("arcTest.data.parts.filter(p=>p.geometry && p.resistanceGroup==='Armor' && !p.indestructibleTag).map(p=>p.id)")
    for ident in ids:
        point = page.evaluate(CLICK_POINT, ident)
        if point:
            return ident, point
    raise AssertionError('No exposed plate could be picked')


def ready(page):
    page.wait_for_function('window.arcTest?.ready', timeout=90000)
    assert page.evaluate('arcTest.viewer.renderer.info.render.calls > 0 && !arcTest.viewer.renderer.getContext().isContextLost()')


def run():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    # Live Server watches the workspace; writing a screenshot there can reload the page mid-test.
    captures = tempfile.TemporaryDirectory()
    staging = Path(captures.name)
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(APP)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = os.environ.get('ARC_TEST_URL', f'http://127.0.0.1:{server.server_port}/').rstrip('/') + '/?test=1'
    errors, results = [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'),
                args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
            for mobile in [False, True]:
                ctx = browser.new_context(viewport={'width':390 if mobile else 1366,'height':844 if mobile else 768},has_touch=mobile)
                page = ctx.new_page()
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
                page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status>=400 else None)
                page.on('requestfailed', lambda r: errors.append(r.url+' '+str(r.failure)))
                page.goto(url)
                ready(page)
                settle_canvas(page)
                page.evaluate('scrollTo(0,0)')
                layout = 'mobile' if mobile else 'desktop'
                page.screenshot(path=str(staging/f'default-{layout}.png'))
                assert page.locator('#how-it-works, #machine-guide, #guide-targets, #guide-evidence, .hint-bar').count()==0
                assert not page.locator('#analysis-options').evaluate('e=>e.open')
                assert not page.locator('#more-details').evaluate('e=>e.open')
                assert page.locator('#weapon-table th').count()==3
                if not mobile:
                    row=page.locator('#weapon-table tbody tr').nth(2).bounding_box()
                    assert row['y']+row['height']<=768, row
                else:
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    assert page.locator('#weapon').bounding_box()['width']>100
                    page.locator('.mobile-comparisons').tap()
                    assert page.locator('#weapon-table').evaluate('e=>e.scrollWidth<=e.clientWidth')
                    page.evaluate('scrollTo(0,0)')
                page.evaluate("""() => {
                  window.calls={traceShot:0,blastSamples:0};
                  for(const k in calls){const v=arcTest.viewer, f=v[k].bind(v);v[k]=(...a)=>{calls[k]++;return f(...a)}}
                }""")
                for arc in ['bastion','rocketeer','leaper']:
                    if arc!='bastion': choose_arc(page,arc,arc.title())
                    page.evaluate('scrollTo(0,0)')
                    settle_canvas(page)
                    plate, pos=visible_plate(page)
                    if not mobile:
                        pinned=page.evaluate('arcTest.state.selected')
                        page.mouse.move(pos['x'],pos['y'])
                        if pinned!=plate:
                            page.wait_for_function('id=>arcTest.state.hovered===id',arg=plate)
                        page.mouse.down()
                        page.mouse.move(pos['x']+26,pos['y']+9,steps=4)
                        page.mouse.up()
                        assert page.evaluate('arcTest.state.selected')==pinned
                        page.locator('#reset-camera').click()
                        settle_canvas(page)
                        plate,pos=visible_plate(page)
                    if mobile: page.touchscreen.tap(pos['x'],pos['y'])
                    else: page.mouse.click(pos['x'],pos['y'])
                    assert page.evaluate('arcTest.state.selected')==plate
                    assert page.locator('#remove-plate').is_visible()
                    # The selected surface writes a depth-tested red ID into the mask.
                    assert page.evaluate("""pos => {
                      const v=arcTest.viewer, target=v.highlightTarget;
                      const r=v.renderer.domElement.getBoundingClientRect(), pixel=new Uint8Array(4);
                      const x=Math.min(target.width-1,Math.max(0,Math.floor((pos.x-r.left)*target.width/r.width)));
                      const y=Math.min(target.height-1,Math.max(0,Math.floor((r.bottom-pos.y)*target.height/r.height)));
                      v.renderer.readRenderTargetPixels(target,x,y,1,1,pixel);
                      return pixel[0]>200 && pixel[1]<20 && pixel[2]<20;
                    }""",pos)
                    page.locator('#remove-plate').click()
                    assert page.evaluate('id=>arcTest.state.removed.has(id) && !arcTest.viewer.nodes.get(id).visible',plate)
                    assert page.evaluate('id=>arcTest.state.selected===id && arcTest.dashboard.placement===null',plate)
                    assert 'Removed' in page.locator('#part-details h2').inner_text()
                    assert page.locator('#weapon-table tbody tr').count()==0
                    page.mouse.move(0,0)
                    page.evaluate('scrollTo(0,0)')
                    page.screenshot(path=str(staging/f'{arc}-stripped-{layout}.png'))
                    page.locator('#model-tools > summary').click()
                    page.locator('#reveal').click()
                    page.locator('#restore').click()
                    assert page.evaluate('arcTest.state.removed.size===1')
                    page.locator('#undo-plate').click()
                    assert page.evaluate('arcTest.state.selected')==plate and page.evaluate('arcTest.state.removed.size')==0
                    results.append({'arc':arc,'viewport':layout,'plate':plate,'automaticSuccessor':False})
                assert page.evaluate('calls')=={'traceShot':0,'blastSamples':0}
                if mobile:
                    ctx.close()
                    continue
                # Inspect a plate from the directory: no aim line means no invented successor.
                page.locator('#parts-drawer > summary').click()
                page.locator('#part-search').fill(plate)
                page.locator('#part-list button[data-part="'+plate+'"]').click()
                page.locator('#remove-plate').click()
                assert 'Removed' in page.locator('#part-details h2').inner_text()
                page.locator('#undo-plate').click()
                page.locator('#weapon').fill('Jupiter')
                page.locator('#weapon').press('Tab')
                assert page.evaluate('arcTest.weapon.name')=='Jupiter'
                page.evaluate('scrollTo(0,0)')
                settle_canvas(page)
                plate,pos=visible_plate(page)
                page.mouse.click(pos['x'],pos['y'])
                page.locator('#analysis-options > summary').click()
                page.locator('#analysis-path').check()
                assert page.evaluate('calls.traceShot')==1
                page.mouse.move(pos['x']+12,pos['y'])
                page.locator('[data-sort="firingDps"]').click()
                assert page.evaluate('calls.traceShot')==1
                page.locator('#shot-azimuth').fill('33')
                assert page.evaluate('calls.traceShot')==2
                page.locator('#analysis-path').uncheck()
                assert page.evaluate('arcTest.dashboard.spatial.length===0 && !arcTest.viewer.shotOverlay.children.length')
                page.locator('#weapon').fill('Hullcracker')
                page.locator('#configuration').select_option('Launcher_AntiArc_Medium_01:IncendiaryRounds')
                assert page.evaluate('calls.blastSamples')==0
                assert not page.evaluate('arcTest.dashboard.events.length')
                page.locator('#analysis-blast').check()
                assert page.evaluate('calls.blastSamples')==1
                page.locator('#analysis-burn').check()
                assert not page.evaluate("arcTest.dashboard.events.some(e=>e.component==='burn')")
                page.locator('#burn-contact').check()
                page.locator('#blast-x').fill('100000')
                page.locator('#blast-x').press('Tab')
                assert page.evaluate('arcTest.dashboard.spatial.length===0')
                assert not page.evaluate("arcTest.dashboard.events.some(e=>e.component==='burn')")
                page.locator('#analysis-blast').uncheck()
                assert page.evaluate("arcTest.dashboard.events.some(e=>e.component==='burn')")
                page.locator('#analysis-burn').uncheck()
                assert not page.evaluate('arcTest.dashboard.events.length')
                page.locator('#weapon').fill('Il Toro')
                page.locator('#weapon').press('Tab')
                page.locator('#remove-plate').click()
                if not page.locator('#weapon-table tbody tr').count():
                    page.evaluate("arcTest.selectPart(arcTest.data.parts.find(p=>p.geometry && p.resistanceGroup==='Normal').id)")
                page.locator('#more-details > summary').click()
                page.locator('#pellets').fill('1')
                page.locator('#save-placement').click()
                snap=page.evaluate('arcTest.dashboard.saved[0]')
                choose_arc(page,'bastion','Bastion')
                page.locator('[data-load-placement="0"]').click()
                page.wait_for_function("arcTest.ready && arcTest.data.id==='leaper' && arcTest.weapon.name==='Il Toro'")
                assert page.locator('#pellets').input_value()=='1'
                assert page.evaluate('arcTest.state.removed.size')==1
                assert page.evaluate('arcTest.state.selected')==snap['part']
                page.reload(); ready(page)
                assert page.locator('[data-load-placement="0"]').count()==1
                ctx.close()
            browser.close()
        assert not errors, errors
        for capture in staging.glob('*.png'):
            shutil.copyfile(capture, OUTPUT/capture.name)
        (OUTPUT/'results.json').write_text(json.dumps({'surfaces':results,'errors':errors},indent=2)+'\n',encoding='utf-8')
        print('PASS: real WebGL, responsive layout, armor setup, optional analysis, comparisons and saved inputs.')
    finally:
        captures.cleanup()
        server.shutdown()
        server.server_close()


if __name__=='__main__':
    run()
