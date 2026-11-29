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
from browser_support import APP, CLICK_POINT, QuietHandler, choose_arc, settle_canvas

OUTPUT = APP / 'verification/combat-analysis'

def mask_counts(page):
    return page.evaluate("""() => {
      const v=arcTest.viewer, t=v.contours.target, pixels=new Uint8Array(t.width*t.height*4);
      v.render();
      v.renderer.readRenderTargetPixels(t,0,0,t.width,t.height,pixels);
      let selected=0, hover=0;
      for(let i=0;i<pixels.length;i+=4){ selected+=pixels[i]>200; hover+=pixels[i+1]>200; }
      return {selected,hover};
    }""")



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
                assert not page.locator('#analysis-options').evaluate('e=>e.open')
                assert not page.locator('#more-details').evaluate('e=>e.open')
                assert page.locator('#weapon-table th').count()==4
                assert page.locator('#timing-controls').is_hidden()
                page.locator('[data-view="cadence"]').click()
                page.locator('#weapon').fill('Rattler')
                page.locator('#weapon').press('Tab')
                page.locator('#missing-rounds').fill('3')
                assert '~2 s' in page.locator('#reload-preview').inner_text()
                page.locator('#missing-rounds').fill('0')
                assert page.locator('#reload-preview').inner_text().endswith(': 0 s')
                page.locator('#missing-rounds').fill('')
                assert '~4 s' in page.locator('#reload-preview').inner_text()
                row = page.locator('[data-weapon-row="AssaultRifle_LowTier_01"]')
                rpm = row.locator('td').nth(4)
                manual = rpm.inner_text()
                page.locator('#automatic-reload').check()
                assert rpm.inner_text() != manual
                page.locator('#automatic-reload').uncheck()
                assert rpm.inner_text() == manual
                page.locator('#weapon-comparison').screenshot(path=str(staging/f'rates-{layout}.png'))
                page.locator('[data-view="all"]').click()
                for key in ['shot','referenceHits','ammoType','firingDps','sustainedDps','magazineDamage','reloadSeconds','effectiveRpm','armorMultiplier','weakpointMultiplier','armorPropagationMultiplier']:
                    page.locator(f'[data-sort="{key}"]').click()
                    assert page.locator('#ranking-metric').input_value()==key
                page.locator('[data-view="hits"]').click()
                assert page.locator('#how-it-works,[data-guide-step],#guide-targets').count()==0
                if not mobile:
                    row=page.locator('#weapon-table tbody tr').nth(2).bounding_box()
                    assert row['y']+row['height']<=768, row
                else:
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    assert page.locator('#weapon').bounding_box()['width']>100
                    page.locator('.mobile-comparisons').tap()
                    assert page.locator('#weapon-table').evaluate('e=>e.clientWidth<=innerWidth')
                    page.evaluate('scrollTo(0,0)')
                page.evaluate("""() => {
                  window.calls={traceShot:0,blastSamples:0};
                  for(const k in calls){const v=arcTest.viewer, f=v[k].bind(v);v[k]=(...a)=>{calls[k]++;return f(...a)}}
                }""")
                for arc in ['bastion','hornet','rocketeer','leaper']:
                    if arc!='bastion': choose_arc(page,arc,arc.title())
                    page.evaluate('scrollTo(0,0)')
                    settle_canvas(page)
                    core=page.evaluate("arcTest.data.parts.find(p=>p.geometry && /^Core/.test(p.id)).id")
                    page.evaluate("id=>arcTest.selectPart(id)",core)
                    intact=mask_counts(page)['selected']
                    position=page.evaluate('arcTest.viewer.cameraView()')
                    page.locator('#model-tools > summary').click()
                    page.locator('#isolate').click()
                    page.locator('#model-tools > summary').click()
                    page.evaluate('v=>arcTest.viewer.restoreCameraView(v)',position)
                    isolated=mask_counts(page)['selected']
                    page.evaluate('id=>arcTest.viewer.focusPart(id)',core)
                    assert isolated>0 and intact<=isolated, (arc,intact,isolated)
                    page.locator('#model-tools > summary').click()
                    page.locator('#display-mode').select_option('original')
                    page.locator('#model-tools > summary').click()
                    page.screenshot(path=str(staging/f'{arc}-core-{layout}.png'))
                    page.locator('#model-tools > summary').click()
                    page.locator('#display-mode').select_option('damage')
                    page.locator('#isolate').click()
                    page.locator('#model-tools > summary').click()
                    page.locator('#weapon').fill('Ferro')
                    page.locator('#weapon').press('Tab')
                    assert page.evaluate('arcTest.weapon.name')=='Ferro'
                    page.locator('#weapon').fill('Anvil')
                    page.locator('#weapon').press('Tab')
                    settle_canvas(page)
                    plate, pos=visible_plate(page)
                    page.mouse.move(pos['x'],pos['y'])
                    page.wait_for_function('id=>arcTest.state.hovered===id',arg=plate)
                    assert mask_counts(page)['hover']>0
                    page.screenshot(path=str(staging/f'{arc}-hover-{layout}.png'))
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
                    page.screenshot(path=str(staging/f'{arc}-plate-{layout}.png'))
                    aim=page.evaluate('arcTest.dashboard.placement')
                    page.locator('#remove-plate').click()
                    assert page.evaluate('id=>arcTest.state.removed.has(id) && !arcTest.viewer.nodes.get(id).visible',plate)
                    assert page.evaluate('arcTest.state.selected')==plate
                    assert page.evaluate('arcTest.dashboard.placement')==aim
                    assert mask_counts(page)['selected']==0
                    assert page.locator('#part-details h2').inner_text() in page.locator('#ranking-context').inner_text()
                    page.mouse.move(0,0)
                    page.evaluate('scrollTo(0,0)')
                    page.screenshot(path=str(staging/f'{arc}-stripped-{layout}.png'))
                    page.locator('#model-tools > summary').click()
                    page.locator('#reveal').click()
                    page.locator('#restore').click()
                    assert page.evaluate('arcTest.state.removed.size===1')
                    page.locator('#undo-plate').click()
                    assert page.evaluate('arcTest.state.selected')==plate and page.evaluate('arcTest.state.removed.size')==0
                    if arc=='bastion':
                        page.evaluate('scrollTo(0,0)')
                        settle_canvas(page)
                        for ident in page.evaluate("arcTest.data.parts.filter(p=>p.geometry && p.resistanceGroup==='WeakPoint').map(p=>p.id)"):
                            joint=page.evaluate(CLICK_POINT,ident)
                            if joint:
                                if mobile: page.touchscreen.tap(joint['x'],joint['y'])
                                else: page.mouse.click(joint['x'],joint['y'])
                                assert page.evaluate('arcTest.state.selected')==ident
                                assert mask_counts(page)['selected']>0
                                page.screenshot(path=str(staging/f'weak-point-{layout}.png'))
                                break
                        else: raise AssertionError('No visible weak point')
                    results.append({'arc':arc,'viewport':layout,'plate':plate,'core':core,'intactPixels':intact,'isolatedPixels':isolated})
                assert page.evaluate('calls')=={'traceShot':0,'blastSamples':0}
                if mobile:
                    ctx.close()
                    continue
                # Inspect a plate from the directory: no aim line means no invented successor.
                page.locator('#parts-drawer > summary').click()
                page.locator('#part-search').fill(plate)
                page.locator('#part-list button[data-part="'+plate+'"]').click()
                page.locator('#remove-plate').click()
                assert 'Hidden for inspection' in page.locator('#part-details').inner_text()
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
                page.locator('[data-view="cadence"]').click()
                page.locator('[data-sort="firingDps"]').click()
                assert page.evaluate('calls.traceShot')==1
                page.locator('#shot-azimuth').fill('33')
                assert page.evaluate('calls.traceShot')==2
                comparison=page.evaluate("arcTest.dashboard.spatial.map(r=>[r.recipient,r.damage])")
                page.locator('#remove-plate').click()
                assert comparison==page.evaluate("arcTest.dashboard.spatial.map(r=>[r.recipient,r.damage])")
                assert page.evaluate('calls.traceShot')==2
                page.locator('#undo-plate').click()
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
                page.locator('[data-view="hits"]').click()
                page.locator('#expand-weapons').click()
                pellets_row=page.locator('[data-weapon-row="Shotgun_PumpAction_01"] td').nth(1)
                before=pellets_row.inner_text()
                page.locator('#pellets').fill('1')
                assert pellets_row.inner_text()==before
                assert page.locator('.shot-readout strong').inner_text()!=before
                page.locator('#weapon').fill('Anvil')
                assert pellets_row.inner_text()==before
                page.locator('#weapon').fill('Il Toro')
                page.locator('#pellets').fill('1')
                assert pellets_row.inner_text()==before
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
