"""Offline, real-WebGL damage guide checks and reproducible before/after captures."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[1]
OUTPUT = APP / 'verification/guide'
REPRESENTATIVE = {'bastion': 'Weakpoint_02', 'leaper': 'Thruster_01_C_01', 'rocketeer': 'ThrusterArmor_01'}
ANVIL = 'HandCannon_SingleAction_01'
KETTLE = 'AssaultRifle_Pneumatic_01'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


CLICK_POINT = """id => {
  const v = arcTest.viewer, rect = v.renderer.domElement.getBoundingClientRect();
  const nav = document.querySelector('.navigation-bar')?.getBoundingClientRect();
  let fallback = null;
  v.root.updateMatrixWorld(true); v.camera.updateMatrixWorld(true);
  for (const mesh of v.meshes.filter(m => m.userData.partId === id)) {
    const pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i=0; i<count-2; i+=Math.max(3, Math.floor(count/600/3)*3)) {
      const points = [0,1,2].map(k => { const j = index ? index.getX(i+k) : i+k; return v.camera.position.clone().set(pos.getX(j),pos.getY(j),pos.getZ(j)); });
      const point = points[0].add(points[1]).add(points[2]).multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld).project(v.camera);
      const x = Math.round(rect.left + (point.x+1)*rect.width/2), y = Math.round(rect.top + (1-point.y)*rect.height/2);
      if (point.z < 1 && x > Math.max(10,rect.left+15) && x < Math.min(innerWidth-10,rect.right-15)
          && y > Math.max(nav?.bottom || 10,rect.top+20) && y < Math.min(innerHeight-10,rect.bottom-55)
          && document.elementFromPoint(x,y) === v.renderer.domElement && v.pick(x,y) === id) {
        fallback ||= {x,y};
        if ([[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy]) => v.pick(x+dx,y+dy) === id)) return {x,y};
      }
    }
  }
  return fallback;
}"""


def settle_canvas(page):
    page.locator('#model-canvas').scroll_into_view_if_needed()
    page.evaluate("""() => new Promise(resolve => {
      let last = '', stable = 0, frames = 0;
      const check = () => {
        const r = document.getElementById('model-canvas').getBoundingClientRect();
        const value = [scrollX,scrollY,r.x,r.y,r.width,r.height].join(',');
        stable = value === last ? stable + 1 : 0; last = value;
        if (stable >= 3 || ++frames > 120) resolve(); else requestAnimationFrame(check);
      }; requestAnimationFrame(check);
    })""")


def choose_arc(page, ident, name):
    page.locator('#arc-picker-button').click()
    before = page.locator('#model-canvas').bounding_box()
    page.locator('#arc-search').fill(name)
    assert page.locator('[data-arc]:visible').count() == 1
    assert page.locator('#model-canvas').bounding_box() == before, 'Picker moved the model'
    page.locator(f'[data-arc="{ident}"]').click()
    page.wait_for_function('id => arcTest.ready && arcTest.data.id === id', arg=ident, timeout=90000)
    assert page.locator('#arc-picker-menu').is_hidden()
    assert page.locator('#picker-name').inner_text() == name
    assert page.evaluate('arcTest.viewer.renderer.info.render.calls') > 0
    assert page.evaluate('!arcTest.viewer.renderer.getContext().isContextLost()')


def select_part(page, ident):
    page.evaluate('id => arcTest.selectPart(id)', ident)


def capture(page, ident, phase):
    page.evaluate("scrollTo({top:0,behavior:'instant'}); document.querySelector('.details-panel').scrollTop=0")
    page.mouse.move(1, 1)
    page.screenshot(path=str(OUTPUT / f'{ident}-{phase}-desktop.png'))
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'Mobile overflow: {ident}'
    page.screenshot(path=str(OUTPUT / f'{ident}-{phase}-mobile.png'))
    page.locator('#part-details').scroll_into_view_if_needed()
    page.screenshot(path=str(OUTPUT / f'{ident}-{phase}-mobile-analysis.png'))
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")


def representative_flow(page, ident):
    select_part(page, REPRESENTATIVE[ident])
    capture(page, ident, 'after')
    if ident == 'leaper':
        assert page.locator('#part-details .badge.indestructible').is_visible()
        assert '5,000' not in page.locator('#part-details .part-hp').inner_text()
    if ident == 'bastion':
        select_part(page, 'HeadPivot')
        assert page.locator('#part-details .badge.indestructible').count() == 0
        assert 'not an additional' in page.locator('#part-details .part-hp').inner_text()
        select_part(page, 'Weakpoint_01_L_01')
        page.locator('#part-details details[data-detail="effects"] > summary').click()
        page.locator('#preview-break').click()
        assert page.evaluate("[...arcTest.state.previewHidden].join() === 'LowerLeg_01_L_01'")
        assert page.evaluate("!arcTest.viewer.nodes.get('LowerLeg_01_L_01').visible && arcTest.viewer.nodes.get('LowerLeg_01_Armor_01_L_01').visible")
        page.locator('#restore').click()
    armor = page.evaluate("arcTest.data.parts.find(p => p.geometry && p.resistanceGroup === 'Armor').id")
    select_part(page, armor)
    page.locator('#weapon').select_option(ANVIL)
    page.locator('[data-damage-type="physical"]').click()
    assert page.locator('#effective-multiplier').inner_text() == '0.6\u00d7'
    assert '60% gets through / 40% less' in page.locator('#part-details').inner_text()
    initial_color = page.evaluate('id => arcTest.viewer.meshes.find(m=>m.userData.partId===id).material.color.getHexString()', armor)
    canvas_before = page.locator('#model-canvas').bounding_box()
    page.locator('#weapon').select_option(KETTLE)
    assert page.locator('#effective-multiplier').inner_text() == '0.08\u00d7'
    assert 'Very Weak ARC penetration' in page.locator('#weapon-info').inner_text()
    assert '92% less' in page.locator('#part-details').inner_text()
    assert initial_color != page.evaluate('id => arcTest.viewer.meshes.find(m=>m.userData.partId===id).material.color.getHexString()', armor)
    assert page.locator('#model-canvas').bounding_box() == canvas_before
    page.evaluate("document.querySelector('.details-panel').scrollTop=0")
    page.screenshot(path=str(OUTPUT / f'{ident}-kettle-comparison.png'))
    for channel in ['fire', 'electric', 'melee']:
        page.locator(f'[data-damage-type="{channel}"]').click()
        assert page.locator('#effective-multiplier').inner_text() == '0.4\u00d7'
        assert 'does not give your weapon elemental damage' in page.locator('#channel-note').inner_text()
    page.locator('[data-compare-type="fire"]').focus()
    page.keyboard.press('Enter')
    assert page.locator('[data-compare-type="fire"]').evaluate('(el)=>el===document.activeElement')
    assert page.locator('#effective-multiplier').inner_text() == '0.4\u00d7'
    page.locator('#weapon').select_option(ANVIL)
    page.locator('[data-damage-type="physical"]').click()
    page.locator('#part-details details[data-detail="breakdown"] > summary').click()
    breakdown = page.locator('#part-details .breakdown').first.inner_text()
    assert '0.4\u00d7' in breakdown and '1.5\u00d7' in breakdown and '0.6\u00d7' in breakdown
    page.locator('#part-details details[data-detail="technical"] > summary').click()
    assert page.locator('#part-details pre').is_visible()
    assert armor in page.locator('#part-details pre').inner_text()
    assert '21d92d55' in page.locator('#part-details pre').inner_text()
    page.evaluate("document.querySelector('#part-details [data-detail=technical]').open=false; document.querySelector('#part-details [data-detail=breakdown]').open=false; document.querySelector('.details-panel').scrollTop=0")
    page.locator('[data-damage-type="explosive"]').click()
    assert page.locator('#effective-multiplier').inner_text() == 'Unknown'
    assert page.evaluate('arcTest.viewer.meshes.every(m => m.userData.multiplier === null)')
    page.locator('#explosive-setting').select_option('off')
    assert page.locator('#effective-multiplier').inner_text() == '0.8\u00d7'
    page.locator('#explosive-setting').select_option('on')
    assert page.locator('#effective-multiplier').inner_text() == '1.216\u00d7'
    page.locator('#explosive-setting').select_option('unknown')
    page.locator('[data-damage-type="physical"]').click()
    if ident == 'rocketeer':
        page.locator('#part-search').fill('Left thruster 1 / cover 1')
        assert page.locator('.part-button').count() == 1
        assert page.locator('.part-button').get_attribute('data-part') == 'ThrusterArmor_01'
        page.locator('#part-search').fill('')
        select_part(page, 'ThrusterArmor_01')
        page.locator('#hide-part').click()
        assert page.evaluate("!arcTest.viewer.nodes.get('ThrusterArmor_01').visible && arcTest.viewer.nodes.get('ThrusterArmor_02').visible && arcTest.viewer.nodes.get('Thruster_L_01').visible")
        page.locator('#restore').click()
        page.locator('#reveal').click()
        assert page.evaluate("arcTest.data.parts.filter(p=>/^Thruster_[LR]_\\d+$/.test(p.id)).every(p=>arcTest.viewer.nodes.get(p.id).visible)")
        assert page.evaluate("arcTest.data.parts.filter(p=>/^ThrusterArmor/.test(p.id)).every(p=>!arcTest.viewer.nodes.get(p.id).visible)")
        assert page.evaluate('arcTest.state.previewHidden.size') == 0
        assert 'inspection only' in page.locator('#view-status').inner_text()
        page.screenshot(path=str(OUTPUT / 'rocketeer-armor-inspection.png'))
        assert page.locator('#preview-break').is_disabled()
        select_part(page, 'Thruster_L_01')
        assert page.locator('#preview-break').is_disabled()
        page.locator('#restore').click()
    # Guide controls highlight real mapped targets without moving the camera.
    previous = page.evaluate('arcTest.viewer.camera.position.toArray()')
    page.locator('[data-guide-step="0"]').click()
    assert page.evaluate('arcTest.state.highlighted.size') > 0
    assert page.evaluate('arcTest.viewer.selectionEdges.children.length') > 1
    assert page.evaluate('arcTest.viewer.camera.position.toArray()') == previous
    assert page.locator('[data-guide-step="0"]').evaluate('(el)=>el===document.activeElement')
    page.keyboard.press('Enter')
    assert page.evaluate('arcTest.state.highlighted.size') == 0
    assert page.locator('[data-guide-step="0"]').evaluate('(el)=>el===document.activeElement')
    page.locator('#restore').click()
    # Optional calculator has no effect on the resistance multiplier map.
    select_part(page, armor)
    page.locator('#advanced-calculator > summary').click()
    page.locator('#damage-mode').select_option('distance')
    page.locator('#distance').fill('5')
    assert '28.8' in page.locator('#damage-results').inner_text()
    assert page.locator('#effective-multiplier').inner_text() == '0.6\u00d7'
    page.locator('#distance').fill('15')
    assert page.locator('#effective-multiplier').inner_text() == '0.6\u00d7'
    page.locator('#weapon').select_option('Launcher_AntiArc_Medium_01')
    assert 'OFF scenario' in page.locator('#damage-results').inner_text() and 'ON scenario' in page.locator('#damage-results').inner_text()
    page.locator('#weapon').select_option(ANVIL)
    page.locator('#advanced-calculator > summary').click()
    page.evaluate("scrollTo({top:0,behavior:'instant'})")


def check_arc(page, arc, exhaustive=True):
    ident = arc['id']
    choose_arc(page, ident, arc['name'])
    page.locator('#weapon').select_option(ANVIL)
    page.locator('[data-damage-type="physical"]').click()
    assert page.locator('#part-filter').input_value() == 'visible'
    assert page.locator('#display-mode').input_value() == 'damage'
    assert page.locator('.part-button').count() == arc['coverage']['partsWithGeometry']
    assert page.locator('#machine-guide [data-guide-step]').count() >= 2
    assert page.locator('#advanced-calculator').get_attribute('open') is None
    page.locator('#part-filter').select_option('all')
    assert page.locator('.part-button').count() == arc['coverage']['records']
    page.locator('#part-filter').select_option('visible')
    # Check all live material values against the selected type and actual weapon.
    for channel in ['physical', 'fire', 'electric', 'melee']:
        page.locator(f'[data-damage-type="{channel}"]').click()
        assert page.evaluate("""async () => {
          const { analyzeMultiplier } = await import('./src/damage-guide.mjs');
          const w = (await (await fetch('data/weapons.json')).json()).find(w=>w.id===document.getElementById('weapon').value);
          return arcTest.viewer.meshes.every(m => {
            const part = arcTest.data.parts.find(p=>p.id===m.userData.partId);
            const expected = analyzeMultiplier(part,w,arcTest.data,arcTest.state.damageType);
            return m.material===m.userData.responseMaterial && m.userData.multiplier===expected.factor && m.material.color.getHexString()===expected.color.slice(1);
          });
        }"""), f'Wrong damage colors: {ident}/{channel}'
    page.locator('[data-damage-type="physical"]').click()
    part_ids = page.evaluate('arcTest.data.parts.filter(p=>p.geometry).map(p=>p.id)')
    picks = []
    for part_id in part_ids if exhaustive else part_ids[:2]:
        select_part(page, part_id)
        if page.locator('#isolate').get_attribute('aria-pressed') != 'true':
            page.locator('#isolate').click()
        page.locator('#focus-part').click()
        settle_canvas(page)
        point = page.evaluate(CLICK_POINT, part_id)
        assert point, f'No clickable surface: {ident}/{part_id}'
        other = next(p for p in part_ids if p != part_id)
        page.evaluate('id => { arcTest.state.selected=id; }', other)
        page.mouse.move(1, 1)
        page.mouse.move(point['x'], point['y'])
        tip = page.locator('#shot-tooltip')
        tip.wait_for(state='visible', timeout=10000)
        assert tip.get_attribute('data-part') == part_id
        assert 'Click to pin' in tip.inner_text()
        assert page.evaluate('arcTest.state.selected') == other
        bounds = tip.bounding_box()
        assert bounds['width'] <= 265 and bounds['height'] < 300, f'Oversized tooltip: {ident}/{part_id}'
        assert bounds['x'] >= 0 and bounds['y'] >= 0 and bounds['y']+bounds['height'] <= 900
        page.mouse.click(point['x'], point['y'])
        assert page.evaluate('arcTest.state.selected') == part_id, f'Wrong pick: {ident}/{part_id}'
        assert page.locator('.part-button[aria-pressed=true]').get_attribute('data-part') == part_id
        picks.append(part_id)
    page.locator('#restore').click()
    page.locator('#reset-camera').click()
    settle_canvas(page)
    assembled = []
    for part_id in part_ids:
        point = page.evaluate(CLICK_POINT, part_id)
        if point:
            page.mouse.click(point['x'], point['y'])
            assert page.evaluate('arcTest.state.selected') == part_id
            assembled.append(part_id)
        if len(assembled) == 4:
            break
    assert len(assembled) >= 2, f'Too few assembled picks: {ident}'
    point = page.evaluate(CLICK_POINT, assembled[0])
    page.mouse.move(1, 1)
    page.mouse.move(point['x'], point['y'])
    page.locator('#shot-tooltip').wait_for(state='visible')
    page.screenshot(path=str(OUTPUT / f'{ident}-hover.png'))
    page.keyboard.press('Escape')
    assert page.locator('#shot-tooltip').is_hidden()
    for mode in ['original', 'hitzones', 'damage']:
        page.locator('#display-mode').select_option(mode)
        assert page.evaluate('(mode) => arcTest.viewer.meshes.every(m => m.material === m.userData[mode==="original"?"original":mode==="hitzones"?"colorMaterial":"responseMaterial"])', mode)
    before = page.evaluate('arcTest.state.selected')
    camera = page.evaluate('arcTest.viewer.camera.position.toArray()')
    box = page.locator('#model-canvas').bounding_box()
    page.mouse.move(box['x']+100, box['y']+90)
    page.mouse.down(); page.mouse.move(box['x']+190, box['y']+130, steps=8); page.mouse.up()
    assert page.evaluate('arcTest.state.selected') == before
    assert page.evaluate('arcTest.viewer.camera.position.toArray()') != camera
    assert page.locator('#shot-tooltip').is_hidden()
    page.locator('#reset-camera').click()
    zoom = page.evaluate('arcTest.viewer.camera.position.length()')
    page.locator('#zoom-in').click()
    assert page.evaluate('arcTest.viewer.camera.position.length()') < zoom
    page.locator('#zoom-out').click()
    page.mouse.move(box['x']+100, box['y']+90)
    page.mouse.down(button='right'); page.mouse.move(box['x']+160, box['y']+120, steps=5); page.mouse.up(button='right')
    assert page.evaluate('arcTest.viewer.controls.target.length()') > .001
    page.locator('#reset-camera').click()
    # Grouped parts remain keyboard selectable, even when difficult to click.
    page.locator('#part-search').fill(part_ids[-1])
    button = page.locator(f'.part-button[data-part="{part_ids[-1]}"]')
    button.focus(); page.keyboard.press('Enter')
    assert page.evaluate('arcTest.state.selected') == part_ids[-1]
    page.locator('#part-search').fill('')
    page.evaluate("document.querySelector('.inspection-options').open=true")
    page.locator('#cutaway').click()
    assert page.evaluate('arcTest.viewer.meshes.every(m=>m.material.clippingPlanes.length===1)')
    page.locator('#restore').click()
    page.evaluate("document.querySelector('.inspection-options').open=false")
    if ident in REPRESENTATIVE:
        representative_flow(page, ident)
    # Laptop workspace and mobile touch are checked with a live WebGL model.
    page.set_viewport_size({'width': 1366, 'height': 768})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")
    assert page.locator('.model-panel').bounding_box()['y'] + page.locator('.model-panel').bounding_box()['height'] <= 770
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    select_part(page, part_ids[0])
    page.locator('#isolate').click()
    page.locator('#focus-part').click()
    settle_canvas(page)
    point = page.evaluate(CLICK_POINT, part_ids[0])
    assert point, f'No mobile target: {ident}'
    page.evaluate('id => { arcTest.state.selected=id; }', part_ids[-1])
    page.touchscreen.tap(point['x'], point['y'])
    assert page.evaluate('arcTest.state.selected') == part_ids[0]
    assert page.locator('#shot-tooltip').is_hidden()
    page.locator('#restore').click()
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.evaluate("scrollTo({top:0,behavior:'instant'})")
    print(f'{ident}: {len(picks)} hover/click regions; damage maps, navigation and desktop/mobile controls passed', flush=True)
    return {'arc': ident, 'surfaceClicksVerified': len(picks), 'partsClicked': picks, 'assembledPartsClicked': assembled,
            'checks': ['alphabetical searchable overlay', 'real WebGL', 'geometry filter', 'all records', 'all damage maps', 'compact hover', 'click pin', 'grouped keyboard parts', 'drag guard', 'camera controls', 'cutaway', 'mobile touch', 'no overflow']}


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--before', action='store_true', help='Capture the old UI from the pre-refactor checkout')
    parser.add_argument('--capture-only', action='store_true')
    parser.add_argument('--arc', action='append')
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(APP)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'
    errors, http_errors = [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'),
                headless=True, args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
            context = browser.new_context(viewport={'width': 1440, 'height': 900}, has_touch=True)
            context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
            page = context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.on('response', lambda r: http_errors.append({'url': r.url, 'status': r.status}) if r.status >= 400 else None)
            page.goto(url + '?test=1', wait_until='networkidle')
            page.wait_for_function('window.arcTest?.ready', timeout=90000)
            if args.before or args.capture_only:
                if args.before:
                    assert page.locator('#damage-types').count() == 0, 'Capture --before from the pre-refactor UI, not this version.'
                for ident, part in REPRESENTATIVE.items():
                    page.evaluate('id => arcTest.switchArc(id)', ident)
                    page.wait_for_function('id => arcTest.ready && arcTest.data.id===id', arg=ident, timeout=90000)
                    select_part(page, part)
                    capture(page, ident, 'before' if args.before else 'after')
                assert not errors, errors
                browser.close()
                return
            names = page.locator('[data-arc] strong').all_text_contents()
            assert names == sorted(names), names
            stage = page.locator('#model-canvas').bounding_box()
            page.locator('#arc-picker-button').focus(); page.keyboard.press('Enter')
            assert page.locator('#arc-search').evaluate('(el)=>el===document.activeElement')
            assert page.locator('#model-canvas').bounding_box() == stage
            page.locator('#arc-search').fill('Leaper')
            page.keyboard.press('ArrowDown'); page.keyboard.press('Enter')
            page.wait_for_function("arcTest.ready && arcTest.data.id==='leaper'")
            assert page.locator('#arc-picker-menu').is_hidden()
            page.locator('#arc-picker-button').click(); page.keyboard.press('Escape')
            assert page.locator('#arc-picker-button').evaluate('(el)=>el===document.activeElement')
            page.locator('#arc-picker-button').click(); page.keyboard.press('ArrowUp')
            assert page.evaluate('document.activeElement.dataset.arc') == 'wasp'
            page.keyboard.press('Escape')
            catalog = json.loads((APP / 'data/catalog.json').read_text())
            arcs = [a for a in catalog['arcs'] if not args.arc or a['id'] in args.arc]
            results = [check_arc(page, a) for a in arcs]
            # Returning to an ARC restores its saved camera without jumping page position.
            page.evaluate("id=>arcTest.switchArc(id)", 'bastion')
            page.wait_for_function("arcTest.ready && arcTest.data.id==='bastion'")
            page.locator('#zoom-in').click()
            saved = page.evaluate('arcTest.viewer.cameraView()')
            choose_arc(page, 'rocketeer', 'Rocketeer')
            choose_arc(page, 'bastion', 'Bastion')
            actual = page.evaluate('arcTest.viewer.cameraView()')
            assert all(abs(x-y) < 1e-6 for x,y in zip(saved['offset'], actual['offset']))
            page.evaluate("async () => { const a=arcTest.switchArc('wasp'); const b=arcTest.switchArc('snitch'); await Promise.all([a,b]); }")
            page.wait_for_function("arcTest.ready && arcTest.data.id==='snitch'")
            assert not errors, errors
            assert not http_errors, http_errors
            output = {'browser': 'Chrome / software WebGL, external network blocked', 'arcs': results,
                      'browserErrors': errors, 'httpErrors': http_errors, 'representativeFlows': [a['id'] for a in arcs if a['id'] in REPRESENTATIVE]}
            filename = 'results.json' if not args.arc else 'results-' + '-'.join(args.arc) + '.json'
            (OUTPUT / filename).write_text(json.dumps(output, indent=2) + '\n')
            if not args.arc:
                (APP / 'verification/browser-results.json').write_text(json.dumps(output, indent=2) + '\n')
            browser.close()
    finally:
        server.shutdown(); server.server_close()


if __name__ == '__main__':
    from simplify_browser_check import run as run_current
    run_current()
