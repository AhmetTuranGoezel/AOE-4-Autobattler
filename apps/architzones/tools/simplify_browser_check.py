"""Check the uncluttered default Hydra layout with actual WebGL."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from guide_browser_check import CLICK_POINT, QuietHandler, choose_arc, settle_canvas

APP = Path(__file__).resolve().parents[1]
OUTPUT = APP / 'verification/simplification'


def open_menu(page, ident):
    if page.locator(f'#{ident}').get_attribute('open') is None:
        page.locator(f'#{ident} > summary').click()


def closed_default(page):
    assert page.locator('#arc-picker-menu').is_hidden()
    assert page.locator('.overlay-menu[open]').count() == 0
    assert page.locator('#more-details').get_attribute('open') is None
    assert page.locator('#more-details details[open]').count() == 0
    assert not page.locator('#include-technical').is_checked()
    assert len(page.locator('#part-details').inner_text().split()) < 40
    assert page.evaluate("['#weapon-info','.percentage-change','.part-hp','#arc-hint'].every(s=>parseFloat(getComputedStyle(document.querySelector(s)).fontSize)>=14)")


def visual_flow(page, size):
    # This is a fresh load: do not collapse anything to manufacture the default.
    closed_default(page)
    assert page.locator('#weapon-info').inner_text().count('ARC penetration') == 1
    assert page.locator('#part-details').inner_text().count('\u00d7') == 1
    assert page.locator('#part-list .part-button').count() == 22
    assert page.evaluate('!arcTest.viewer.renderer.getContext().isContextLost()')
    assert page.evaluate("""async () => {
      const {Box3,Vector3}=await import('three'), v=arcTest.viewer;
      const b=new Box3().setFromObject(v.root);
      return [b.min.x,b.max.x].every(x=>[b.min.y,b.max.y].every(y=>[b.min.z,b.max.z].every(z=>{
        const p=new Vector3(x,y,z).project(v.camera); return Math.abs(p.x)<=1 && Math.abs(p.y)<=1 && p.z<1;
      })));
    }"""), 'Initial fit clips model bounds'
    page.screenshot(path=str(OUTPUT / f'hydra-{size}-after-default.png'))
    point = page.evaluate(CLICK_POINT, 'Armor_01')
    assert point, f'No assembled armor target at {size}'
    if size == 'mobile':
        page.touchscreen.tap(point['x'], point['y'])
        assert page.locator('#shot-tooltip').is_hidden()
    else:
        page.mouse.click(point['x'], point['y'])
    assert page.evaluate('arcTest.state.selected') == 'Armor_01'
    assert page.locator('#effective-multiplier').inner_text() == '0.6\u00d7'
    assert '40% less damage' in page.locator('#part-details').inner_text()
    closed_default(page)
    page.screenshot(path=str(OUTPUT / f'hydra-{size}-after-selected.png'))
    point = page.evaluate(CLICK_POINT, 'Turret_01')
    assert point
    page.mouse.move(1, 1); page.mouse.move(point['x'], point['y'])
    page.locator('#shot-tooltip').wait_for(state='visible')
    assert page.evaluate('arcTest.state.selected') == 'Armor_01'
    assert 'Anvil' not in page.locator('#shot-tooltip').inner_text()
    assert len(page.locator('#shot-tooltip').inner_text().split()) < 40
    bounds = page.locator('#shot-tooltip').bounding_box()
    viewport = page.viewport_size
    assert bounds['x'] >= 0 and bounds['x'] + bounds['width'] <= viewport['width']
    assert bounds['y'] >= 0 and bounds['y'] + bounds['height'] <= viewport['height']
    page.screenshot(path=str(OUTPUT / f'hydra-{size}-after-hover.png'))
    page.keyboard.press('Escape')
    assert page.locator('#shot-tooltip').is_hidden()
    # Visible camera controls and camera drags preserve the pinned part.
    camera = page.evaluate('arcTest.viewer.camera.position.toArray()')
    canvas = page.locator('#model-canvas').bounding_box()
    page.mouse.move(canvas['x']+canvas['width']*.4, canvas['y']+canvas['height']*.4)
    page.mouse.down(); page.mouse.move(canvas['x']+canvas['width']*.4+60, canvas['y']+canvas['height']*.4+30, steps=8); page.mouse.up()
    assert page.evaluate('arcTest.state.selected') == 'Armor_01'
    assert page.evaluate('arcTest.viewer.camera.position.toArray()') != camera
    page.locator('#reset-camera').click()
    distance = page.evaluate('arcTest.viewer.camera.position.length()')
    page.locator('#zoom-in').click()
    assert page.evaluate('arcTest.viewer.camera.position.length()') < distance
    page.locator('#zoom-out').click()
    page.mouse.move(canvas['x']+canvas['width']*.4, canvas['y']+canvas['height']*.4)
    page.mouse.down(button='right'); page.mouse.move(canvas['x']+canvas['width']*.4+40, canvas['y']+canvas['height']*.4+20, steps=5); page.mouse.up(button='right')
    assert page.evaluate('arcTest.viewer.controls.target.length()') > .001
    page.locator('#reset-camera').click()
    # Type changes are direct controls, independent of all disclosures.
    for channel, value in [('fire', '0.4\u00d7'), ('electric', '0.4\u00d7'), ('melee', '0.4\u00d7'), ('physical', '0.6\u00d7')]:
        page.locator(f'[data-damage-type="{channel}"]').click()
        assert page.locator('#effective-multiplier').inner_text() == value
        assert page.evaluate("""async id=>{
          const {multiplierColor}=await import('./src/damage-guide.mjs');
          const f=parseFloat(document.getElementById('effective-multiplier').textContent);
          return arcTest.viewer.meshes.filter(m=>m.userData.partId===id).every(m=>
            Math.abs(m.userData.multiplier-f)<1e-8 && m.material===m.userData.responseMaterial && m.material.color.getHexString()===multiplierColor(f).slice(1));
        }""", 'Armor_01')
        closed_default(page)
    page.locator('#weapon').select_option('AssaultRifle_Pneumatic_01')
    assert page.locator('#effective-multiplier').inner_text() == '0.08\u00d7'
    assert 'Very Weak ARC penetration' in page.locator('#weapon-info').inner_text()
    page.locator('#weapon').select_option('HandCannon_SingleAction_01')
    open_menu(page, 'compare-types')
    assert page.locator('[data-compare-type]').count() == 4
    assert page.locator('[data-compare-type="physical"]').count() == 0
    assert page.locator('#more-details').get_attribute('open') is None
    page.locator('[data-compare-type="fire"]').click()
    assert page.locator('#effective-multiplier').inner_text() == '0.4\u00d7'
    assert page.locator('[data-compare-type="fire"]').count() == 0
    assert page.locator('[data-damage-type="fire"]').evaluate('(el)=>el===document.activeElement')
    page.keyboard.press('Escape')
    page.locator('[data-damage-type="physical"]').click()
    # The directory is a drawer; technical records are an explicit opt-in.
    open_menu(page, 'parts-drawer')
    assert page.locator('#part-list .part-button').count() == 22
    page.locator('#include-technical').check()
    assert page.locator('#part-list .part-button').count() == 32
    technical = page.evaluate('arcTest.data.parts.find(p=>!p.geometry).id')
    page.locator('#part-search').fill(technical)
    page.locator(f'.part-button[data-part="{technical}"]').click()
    assert page.evaluate('arcTest.state.selected') == technical
    assert page.locator('#more-details details[open]').count() == 0
    page.locator('#part-search').fill('Main')
    page.locator('.part-button[data-part="Main"]').click()
    assert page.locator('#effective-multiplier').inner_text() == 'Unknown'
    page.locator('#part-search').fill('CenterAxis_01')
    fixed = page.locator('.part-button[data-part="CenterAxis_01"]')
    fixed.focus(); page.keyboard.press('Enter')
    assert page.locator('#part-details .indestructible').is_visible()
    assert 'Part HP' not in page.locator('#part-details').inner_text()
    assert 'does not establish zero surface damage' in page.locator('#part-details .indestructible').get_attribute('aria-description')
    page.keyboard.press('Escape')
    page.locator('#show-weak-points').click()
    assert page.evaluate('arcTest.state.highlighted.size') == 3
    assert page.evaluate('arcTest.viewer.selectionEdges.children.length') >= 3
    open_menu(page, 'model-tools')
    page.locator('#hide-part').click()
    assert page.evaluate("!arcTest.viewer.nodes.get('CenterAxis_01').visible && arcTest.viewer.nodes.get('Turret_01').visible")
    page.locator('#restore').click()
    page.locator('#reveal').click()
    assert page.evaluate("arcTest.data.parts.filter(p=>p.geometry&&p.resistanceGroup==='Armor').every(p=>!arcTest.viewer.nodes.get(p.id).visible)")
    assert page.evaluate("arcTest.viewer.nodes.get('Turret_01').visible")
    page.locator('#restore').click()
    page.locator('#cutaway').click()
    assert page.evaluate('arcTest.viewer.meshes.every(m=>m.material.clippingPlanes.length===1)')
    page.locator('#explode').fill('0.25')
    assert page.evaluate('arcTest.state.explode') == .25
    page.locator('#restore').click()
    for mode in ['original', 'hitzones', 'damage']:
        page.locator('#display-mode').select_option(mode)
        assert page.evaluate('mode=>arcTest.viewer.meshes.every(m=>m.material===m.userData[mode==="original"?"original":mode==="hitzones"?"colorMaterial":"responseMaterial"])', mode)
    page.keyboard.press('Escape')
    open_menu(page, 'how-it-works')
    assert page.locator('#machine-guide [data-guide-step]').count() == 3
    page.locator('#machine-guide [data-guide-step="0"]').click()
    assert page.evaluate('arcTest.state.highlighted.size') == 3
    page.keyboard.press('Escape')
    # Evidence is available through one entry and does not open on selection.
    page.locator('#more-details > summary').click()
    assert page.locator('#more-details details[open]').count() == 0
    page.locator('#part-evidence-section > summary').click()
    page.locator('#part-evidence [data-detail="technical"] > summary').click()
    assert page.locator('#part-evidence pre').is_visible()
    for section in ['advanced-calculator', 'source-details', 'observations']:
        assert page.locator(f'#{section}').get_attribute('open') is None
    page.evaluate("arcTest.selectPart('Armor_01')")
    for section in ['advanced-calculator', 'source-details', 'observations']:
        assert page.locator(f'#{section}').get_attribute('open') is None
    page.locator('#advanced-calculator > summary').click()
    page.locator('#damage-mode').select_option('distance')
    page.locator('#distance').fill('5')
    assert '28.8' in page.locator('#damage-results').inner_text()
    page.locator('#more-details > summary').click()
    page.locator('#arc-picker-button').click()
    page.locator('#arc-search').fill('Rocketeer')
    page.keyboard.press('ArrowDown'); page.keyboard.press('Enter')
    page.wait_for_function("arcTest.ready && arcTest.data.id==='rocketeer'")
    assert page.locator('#picker-name').inner_text() == 'Rocketeer'
    assert page.locator('#more-details').get_attribute('open') is None
    assert page.locator('.overlay-menu[open]').count() == 0
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    return {'viewport': size, 'wordCount': len(page.locator('#part-details').inner_text().split()),
            'checks': ['fresh closed default', 'whole-model fit', 'actual surface selection', 'compact hover', 'immediate types and colors', 'weapon modifiers', 'other-types comparison', 'keyboard directory', 'technical opt-in', 'unknown and indestructible', 'weak-point highlight', 'inspection tools', 'orbit/pan/zoom/reset', 'full guide', 'evidence disclosure', 'calculator', 'ARC switching', 'no horizontal overflow']}


def destruction_regressions(page):
    choose_arc(page, 'bastion', 'Bastion')
    page.evaluate("arcTest.selectPart('Weakpoint_02')")
    assert page.locator('#more-details').get_attribute('open') is None
    page.locator('#more-details > summary').click()
    page.locator('#part-evidence-section > summary').click()
    page.locator('#part-evidence [data-detail="effects"] > summary').click()
    page.locator('#preview-break').click()
    assert page.evaluate("[...arcTest.state.previewHidden].join()==='Insides_02' && !arcTest.viewer.nodes.get('Insides_02').visible")
    open_menu(page, 'model-tools'); page.locator('#restore').click(); page.keyboard.press('Escape')
    page.locator('#more-details > summary').click()
    choose_arc(page, 'rocketeer', 'Rocketeer')
    page.evaluate("arcTest.selectPart('ThrusterArmor_01')")
    open_menu(page, 'model-tools'); page.locator('#reveal').click()
    assert page.evaluate("arcTest.data.parts.filter(p=>/^Thruster_[LR]_\\d+$/.test(p.id)).every(p=>arcTest.viewer.nodes.get(p.id).visible)")
    assert page.evaluate("arcTest.data.parts.filter(p=>/^ThrusterArmor/.test(p.id)).every(p=>!arcTest.viewer.nodes.get(p.id).visible)")
    assert page.locator('#preview-break').is_disabled()
    page.locator('#restore').click(); page.keyboard.press('Escape')


def model_audit(page, entries, all_parts):
    results = []
    for entry in entries:
        choose_arc(page, entry['id'], entry['name'])
        ids = page.evaluate('arcTest.data.parts.filter(p=>p.geometry).map(p=>p.id)')
        assert page.evaluate('arcTest.viewer.nodes.size') == len(ids)
        selected = ids if all_parts else ids[:1]
        picks = []
        for ident in selected:
            page.evaluate('id=>arcTest.selectPart(id)', ident)
            open_menu(page, 'model-tools')
            if page.locator('#isolate').get_attribute('aria-pressed') != 'true':
                page.locator('#isolate').click()
            page.locator('#focus-part').click()
            settle_canvas(page)
            point = page.evaluate(CLICK_POINT, ident)
            assert point, f'No pick target: {entry["id"]}/{ident}'
            other = next(p for p in ids if p != ident)
            page.evaluate('id=>{arcTest.state.selected=id}', other)
            page.mouse.move(1,1); page.mouse.move(point['x'],point['y'])
            page.locator('#shot-tooltip').wait_for(state='visible', timeout=10000)
            assert page.locator('#shot-tooltip').get_attribute('data-part') == ident
            assert page.evaluate('arcTest.state.selected') == other
            page.mouse.click(point['x'],point['y'])
            assert page.evaluate('arcTest.state.selected') == ident
            assert len(page.locator('#part-details').inner_text().split()) < 40
            assert page.locator('#more-details').get_attribute('open') is None
            picks.append(ident)
        open_menu(page, 'model-tools'); page.locator('#restore').click()
        page.keyboard.press('Escape'); page.locator('#reset-camera').click()
        print(f'{entry["id"]}: {len(picks)} compact-card hover/click targets passed', flush=True)
        results.append({'arc': entry['id'], 'mappedParts': len(ids), 'surfaceClicksVerified': len(picks), 'partsClicked': picks})
    return results


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', action='store_true')
    parser.add_argument('--arc', action='append')
    parser.add_argument('--all-parts', action='store_true')
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(APP)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    errors, http_errors, views = [], [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'),
                headless=True, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            for size, viewport in [('desktop', {'width': 1440, 'height': 900}), ('mobile', {'width': 390, 'height': 844})]:
                context = browser.new_context(viewport=viewport, has_touch=True)
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
                page = context.new_page()
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
                page.on('response', lambda r: http_errors.append(r.status) if r.status >= 400 else None)
                page.goto(url + '?test=1#hydra', wait_until='networkidle')
                page.wait_for_function("arcTest.ready && arcTest.data.id === 'hydra'", timeout=90000)
                assert page.evaluate('arcTest.viewer.renderer.info.render.calls') > 0
                phase = 'before' if args.before else 'after'
                if not args.before:
                    views.append(visual_flow(page, size))
                    context.close()
                    continue
                assert page.locator('#more-details').count() == 0, 'Before captures require the old UI.'
                page.screenshot(path=str(OUTPUT / f'hydra-{size}-{phase}-default.png'))
                point = page.evaluate(CLICK_POINT, 'Armor_01')
                if point:
                    page.mouse.click(point['x'], point['y'])
                    page.screenshot(path=str(OUTPUT / f'hydra-{size}-{phase}-selected.png'))
                point = page.evaluate(CLICK_POINT, 'Turret_01')
                if point:
                    page.mouse.move(1, 1)
                    page.mouse.move(point['x'], point['y'])
                    page.locator('#shot-tooltip').wait_for(state='visible')
                    page.screenshot(path=str(OUTPUT / f'hydra-{size}-{phase}-hover.png'))
                context.close()
            arcs = []
            if not args.before:
                context = browser.new_context(viewport={'width':1440,'height':900}, has_touch=True)
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
                page = context.new_page()
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
                page.on('response', lambda r: http_errors.append(r.status) if r.status >= 400 else None)
                page.goto(url+'?test=1#hydra', wait_until='networkidle')
                page.wait_for_function('arcTest.ready', timeout=90000)
                catalog = json.loads((APP/'data/catalog.json').read_text())
                entries = [a for a in catalog['arcs'] if not args.arc or a['id'] in args.arc]
                arcs = model_audit(page, entries, args.all_parts or not args.arc)
                destruction_regressions(page)
                context.close()
            assert not errors, errors
            assert not http_errors, http_errors
            if not args.before:
                filename = 'results.json' if not args.arc else 'results-'+'-'.join(args.arc)+'.json'
                (OUTPUT/filename).write_text(json.dumps({'browser':'Chrome / real software WebGL, external requests blocked', 'views':views,'arcs':arcs,'browserErrors':errors,'httpErrors':http_errors}, indent=2)+'\n')
            browser.close()
            print(f'Hydra {phase} captures complete.', flush=True)
    finally:
        server.shutdown(); server.server_close()


if __name__ == '__main__':
    run()
