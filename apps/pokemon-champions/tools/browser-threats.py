"""Offline evaluated-opponent inspection regressions and responsive screenshots.

Uses the checked-in Champions snapshots, never a live data refresh. --live-images
only permits the image hosts already referenced by champions-data.json. Browser
instrumentation observes the recommendation worker's existing result; it does
not call the engine or introduce app/test hooks. Output is ignored under
.tmp-smoke/threats.
"""
import argparse
from collections import Counter
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import re
import threading
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent
PANEL = '#fit-evaluated-opponents'
TOGGLE = '[data-toggle-evaluated-threats]'
ROWS = f'{PANEL} details.fit-threat-row'

# Count rank requests and keep the most recent *real* result for exact evidence
# comparisons. Opening/filtering the inspector must not post another rank job.
OBSERVE_WORKER = """(() => {
  const observed = window.__threatRegression = {rankCalls:0, result:null, pending:0};
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      this.isRecommendationWorker = String(url).includes('recommendation-worker.js');
      if (this.isRecommendationWorker) this.addEventListener('message', event => {
        if (event.data?.result) observed.result = event.data.result;
      });
    }
    postMessage(message, ...rest) {
      if (this.isRecommendationWorker && message?.type === 'rank') observed.rankCalls++;
      return super.postMessage(message, ...rest);
    }
  };
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target.matches?.('.team-recommendations[aria-busy="true"]')) observed.pending++;
      for (const node of record.addedNodes) {
        if (node.nodeType === 1 && (node.matches('.team-recommendations[aria-busy="true"]')
            || node.querySelector('.team-recommendations[aria-busy="true"]'))) observed.pending++;
      }
    }
  }).observe(document, {subtree:true, childList:true, attributes:true, attributeFilter:['aria-busy']});
})();"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run(live_images=False):
    data = json.loads((APP / 'champions-data.json').read_text(encoding='utf-8'))
    by_slug = {mon['slug']: mon for mon in data['pokemon']}
    ids = {move['name']: int(key) for key, move in data['moves'].items()}
    image_hosts = {urlparse(mon.get(key) or '').netloc
                   for mon in data['pokemon'] for key in ('sprite', 'artwork')} - {''}
    zero = {key: 0 for key in ('hp', 'atk', 'def', 'spa', 'spd', 'spe')}

    def member(slug, ability, names, picked=True):
        moves = [ids[name] for name in names]
        assert all(move in by_slug[slug]['moves'] for move in moves), (slug, names)
        return {'slug': slug, 'ability': ability, 'moves': moves, 'item': 'none',
                'nature': 'serious', 'spread': zero, 'picked': picked}

    one = [member('steelix', 'sturdy', ['Heavy Slam', 'Earthquake', 'Body Press', 'Protect'])]
    six = [*one,
           member('eelektross', 'levitate', ['Thunderbolt', 'Flamethrower', 'Giga Drain', 'Protect']),
           member('rotom-wash', 'levitate', ['Hydro Pump', 'Thunderbolt', 'Will-O-Wisp', 'Protect']),
           member('metagross', 'clear-body', ['Iron Head', 'Zen Headbutt', 'Bullet Punch', 'Protect']),
           member('hydreigon', 'levitate', ['Dark Pulse', 'Draco Meteor', 'Heat Wave', 'Protect'], picked=False),
           member('incineroar', 'intimidate', ['Fake Out', 'Flare Blitz', 'Darkest Lariat', 'Parting Shot'], picked=False)]
    saved_id = 'threat-inspector-regression-stable-id'
    opponent = {'mode': 'team', 'threats': ['slowbro'], 'opponentTitle': 'Isolated opponent',
                'opponentSets': {'slowbro': {'slug': 'slowbro', 'item': 'sitrus-berry', 'nature': 'bold',
                                           'spread': {**zero, 'hp': 32, 'def': 32, 'spd': 2}}}}
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(APP)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f'http://127.0.0.1:{server.server_port}/'
    output = APP / '.tmp-smoke' / 'threats'
    output.mkdir(parents=True, exist_ok=True)
    errors, screenshots = [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'),
                headless=True, args=['--renderer-process-limit=2'])
            for width, height in ((1440, 1000), (390, 844)):
                context = browser.new_context(viewport={'width': width, 'height': height})
                context.set_default_timeout(30000)
                context.add_init_script(OBSERVE_WORKER)
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) or (
                    live_images and route.request.resource_type == 'image'
                    and urlparse(route.request.url).netloc in image_hosts
                ) else route.abort())
                page = context.new_page()
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.on('dialog', lambda dialog: dialog.accept())
                source_requests = []
                page.on('request', lambda request: source_requests.append(request.url)
                        if re.search(r'/champions-[^/?]+\.json(?:\?|$)', request.url) else None)

                def stored(key):
                    return page.evaluate('(key) => JSON.parse(localStorage.getItem(key))', key)

                def ready():
                    page.wait_for_function("""() => {
                      const panel = document.querySelector('.team-recommendations');
                      const result = window.__threatRegression.result;
                      return panel && panel.getAttribute('aria-busy') !== 'true'
                        && panel.querySelector('[data-toggle-evaluated-threats]')
                        && result && !result.error && result.threatCount > 0;
                    }""", timeout=120000)
                    assert not page.locator('.team-recommendations [role="alert"]').count()

                def fresh(team):
                    page.goto(url)
                    page.locator('#app').wait_for(state='visible')
                    page.evaluate("""({team, id, opponent}) => {
                      localStorage.clear();
                      localStorage.setItem('pc-team', JSON.stringify(team));
                      localStorage.setItem('pc-teams', JSON.stringify([{id, name:'Threat regression', members:team}]));
                      localStorage.setItem('pc-team-context', JSON.stringify({loadedId:id, name:'Threat regression', originalName:'Threat regression'}));
                      localStorage.setItem('pc-counters-state', JSON.stringify(opponent));
                    }""", {'team': team, 'id': saved_id, 'opponent': opponent})
                    page.reload()
                    page.locator('#results [data-slug]').first.wait_for(state='visible')
                    with page.expect_event('requestfinished', predicate=lambda request: request.url.endswith('/champions-teams.json'), timeout=45000):
                        page.locator('[data-tab="team"]').click()
                    page.locator('.fit-quality-observed-complete').first.wait_for(timeout=120000)
                    ready()

                def expected():
                    return page.evaluate("""async () => {
                      const {displayName} = await import('./src/data.js');
                      const {itemLabel} = await import('./src/item-model.js');
                      const result = window.__threatRegression.result;
                      return {
                        count:result.threatCount, scope:result.scope,
                        team:result.baseline.team.map(build=>build.slug),
                        threats:result.threats.map((build,index)=>({
                          key:(build.id || `threat-${index}`)+`#${index}`, id:build.id,
                          slug:build.slug, name:displayName(build.mon),
                          moves:build.moves, ability:build.ability,
                          item:(build.sourceItem ?? build.item) === 'none' ? 'No held item' : itemLabel(build.sourceItem ?? build.item),
                          nature:build.nature, spread:build.spread,
                          source:build.source, weight:build.weight || 1,
                          response:result.baseline.rows[index]?.value ?? null,
                        })),
                        cards:[...result.best,...result.creative,...result.defensive].map(row=>({
                          id:row.build.id,
                          changes:row.changes.map(change=>({
                            id:change.threat.id, before:change.before,
                            after:change.after,gain:change.gain,
                          })),
                        })),
                      };
                    }""")

                def stable_state():
                    return page.evaluate("""() => ({
                      rankCalls:window.__threatRegression.rankCalls,
                      pending:window.__threatRegression.pending,
                      scores:[...document.querySelectorAll('[data-recommendation-build]')].map(card=>[
                        card.dataset.recommendationBuild,card.querySelector('.fit-score')?.textContent]),
                      storage:Object.fromEntries(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])),
                    })"""), len(source_requests)

                def unchanged(before):
                    assert stable_state() == before, 'Inspection must not rerank, paint pending, change scores/storage, or refetch snapshots'

                def panel_info(evidence):
                    panel = page.locator(PANEL)
                    assert panel.get_attribute('data-threat-count') == str(evidence['count'])
                    assert panel.get_attribute('data-evaluated-team').split(',') == evidence['team']
                    assert panel.get_attribute('data-analysis-scope') == evidence['scope']
                    assert 'Opponents evaluated' in panel.text_content(), (panel.inner_text()[:1500], errors)
                    assert re.search(rf'\b{evidence["count"]} threats\b', page.locator(TOGGLE).inner_text())
                    assert page.locator(TOGGLE).get_attribute('aria-controls') == PANEL[1:]

                def row_values(evidence, expand=False):
                    lookup = {threat['key']: threat for threat in evidence['threats']}
                    keys = page.locator(ROWS).evaluate_all('els => els.map(el=>el.dataset.threatKey)')
                    assert len(keys) == len(set(keys)), 'Each evaluated build must retain its own row identity'
                    for index, key in enumerate(keys):
                        assert key in lookup, key
                        threat, row = lookup[key], page.locator(ROWS).nth(index)
                        assert math.isclose(float(row.get_attribute('data-response')), threat['response'], abs_tol=1e-12)
                        assert math.isclose(float(row.get_attribute('data-weight')), threat['weight'], abs_tol=1e-12)
                        assert threat['name'] in row.locator(':scope > summary').inner_text()
                        if expand:
                            row.locator(':scope > summary').click()
                            assert row.get_attribute('open') is not None
                            body = row.inner_text()
                            for move in threat['moves']:
                                assert data['moves'][str(move)]['name'] in body, (key, move)
                            if threat['ability']:
                                assert data['abilities'][threat['ability']]['name'] in body, key
                            assert threat['item'] in body, key
                            if threat['nature']:
                                assert threat['nature'].lower() in body.lower(), key
                            else:
                                assert 'undisclosed' in body.lower(), key
                            points = row.locator('.fit-threat-points dd').all_text_contents()
                            assert [int(value) for value in points] == [
                                (threat['spread'] or {}).get(stat, 0) for stat in zero], key
                            if not threat['spread']:
                                assert 'undisclosed' in body.lower() and 'zero-point' in body.lower(), key
                            provenance = row.locator('.fit-threat-provenance')
                            provenance.locator('summary').click()
                            body = provenance.inner_text()
                            assert threat['source']['label'] in body, key
                            if threat['source'].get('date'):
                                assert threat['source']['date'] in body, key
                            if threat['source'].get('regulation'):
                                assert threat['source']['regulation'] in body, key
                            if threat['source'].get('url'):
                                assert threat['source']['url'] in provenance.locator('a').evaluate_all('els=>els.map(el=>el.href)'), key
                            provenance.locator('summary').click()
                            row.locator(':scope > summary').click()
                    return keys

                def shot(name, target=PANEL):
                    page.locator(target).first.evaluate("""el => {
                      const top = document.querySelector('.topbar')?.getBoundingClientRect().height || 0;
                      window.scrollTo(0,Math.max(0,el.getBoundingClientRect().top+scrollY-top-10));
                    }""")
                    page.evaluate("""() => {for (const img of document.images) {
                      const rect=img.getBoundingClientRect();
                      if(rect.width && rect.height && rect.bottom>0 && rect.top<innerHeight) img.loading='eager';
                    }}""")
                    if live_images:
                        page.wait_for_function("""() => [...document.images].filter(img=>{
                          const r=img.getBoundingClientRect();
                          return r.width && r.height && r.bottom>0 && r.top<innerHeight;
                        }).every(img=>img.complete)""", timeout=45000)
                        if target == PANEL:
                            sprites = page.locator(f'{ROWS} img').evaluate_all("""images => {
                              const visible=images.filter(img=>{const r=img.getBoundingClientRect();return r.width&&r.height&&r.bottom>0&&r.top<innerHeight;});
                              return {count:visible.length,loaded:visible.filter(img=>img.naturalWidth>0).length};
                            }""")
                            assert sprites['count'] > 0 and sprites['count'] == sprites['loaded'], (name, sprites)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), name
                    path = output / f'{name}-{width}.png'
                    page.screenshot(path=str(path))
                    screenshots.append(str(path.relative_to(APP)))

                def matchup_changes(evidence):
                    by_key = {threat['key']: threat['id'] for threat in evidence['threats']}
                    for card_data in evidence['cards']:
                        card = page.locator('[data-recommendation-build]').filter(
                            has=page.locator('[data-apply-recommendation]')).all()
                        card = next(card for card in card if card.get_attribute('data-recommendation-build') == card_data['id'])
                        disclosure = card.locator('details.fit-matchup-changes')
                        assert disclosure.locator(':scope > summary').text_content().strip().startswith('Evaluated matchup changes')
                        disclosure.locator(':scope > summary').click()
                        assert disclosure.get_attribute('open') is not None
                        lookup = {change['id']: change for change in card_data['changes']}
                        found = []
                        for group in ('improved', 'worse', 'unchanged'):
                            section = disclosure.locator(f'[data-matchup-group="{group}"]')
                            assert section.count() == 1
                            changes = section.locator('[data-matchup-threat]').evaluate_all("""els=>els.map(el=>({
                              key:el.dataset.matchupThreat,before:Number(el.dataset.before),after:Number(el.dataset.after),gain:Number(el.dataset.gain),
                            }))""")
                            for change in changes:
                                key = by_key.get(change['key'], change['key'])
                                assert key in lookup, (group, key)
                                exact = lookup[key]
                                for value in ('before', 'after', 'gain'):
                                    assert math.isclose(change[value], exact[value], abs_tol=1e-12), (key, value)
                                assert math.isclose(change['gain'], change['after'] - change['before'], abs_tol=1e-12)
                                expected_group = 'improved' if exact['gain'] >= .01 else 'worse' if exact['gain'] <= -.01 else 'unchanged'
                                assert group == expected_group, (key, group, exact['gain'])
                                found.append(key)
                        assert len(found) == len(lookup) == evidence['count'] and len(found) == len(set(found))
                        disclosure.locator(':scope > summary').click()

                fresh(one)
                evidence = expected()
                assert evidence['count'] == len(evidence['threats']) > 6
                assert evidence['team'] == [row['slug'] for row in one]
                assert page.locator(PANEL).is_hidden()
                assert page.locator(TOGGLE).get_attribute('aria-expanded') == 'false'
                shot('closed-threat-count', '.team-recommendations')
                before = stable_state()
                page.locator(TOGGLE).focus()
                page.keyboard.press('Enter')
                assert page.locator(PANEL).is_visible()
                assert page.locator(TOGGLE).get_attribute('aria-expanded') == 'true'
                panel_info(evidence)
                assert page.locator(f'{PANEL} [data-threat-view="all"]').get_attribute('aria-pressed') == 'true'
                assert page.locator(f'{PANEL} [data-threat-view="dangerous"]').get_attribute('aria-pressed') == 'false'
                assert 0 < page.locator(ROWS).count() <= 6
                row_values(evidence, expand=True)
                shot('all-opponents')
                page.locator(ROWS).first.locator(':scope > summary').click()
                shot('exact-build-expanded', f'{ROWS}[open] .fit-threat-build')
                page.locator(ROWS).first.locator(':scope > summary').click()
                page.locator(f'{PANEL} [data-threat-show-all]').click()
                assert page.locator(ROWS).count() == evidence['count']
                keys = row_values(evidence, expand=True)
                assert set(keys) == {threat['key'] for threat in evidence['threats']}
                variants = Counter(threat['slug'] for threat in evidence['threats'])
                assert any(count > 1 for count in variants.values()), 'Real snapshot must exercise distinct same-species builds'
                page.locator(f'{PANEL} [data-threat-view="dangerous"]').click()
                assert page.locator(f'{PANEL} [data-threat-view="dangerous"]').get_attribute('aria-pressed') == 'true'
                assert page.locator(f'{PANEL} [data-threat-view="all"]').get_attribute('aria-pressed') == 'false'
                dangerous = [threat for threat in evidence['threats'] if threat['response'] is not None and threat['response'] < .65]
                if page.locator(f'{PANEL} [data-threat-show-all]').count() and page.locator(f'{PANEL} [data-threat-show-all]').is_visible():
                    page.locator(f'{PANEL} [data-threat-show-all]').click()
                danger_keys = row_values(evidence)
                assert set(danger_keys) == {threat['key'] for threat in dangerous}
                values = [next(threat['response'] for threat in dangerous if threat['key'] == key) for key in danger_keys]
                assert values == sorted(values), 'Dangerous opponents should put weakest modeled responses first'
                page.locator('[data-tab="pokemon"]').click()
                assert page.locator(PANEL).is_hidden()
                page.locator('[data-tab="team"]').click()
                ready()
                assert page.locator(PANEL).is_visible()
                assert page.locator(f'{PANEL} [data-threat-view="dangerous"]').get_attribute('aria-pressed') == 'true'
                assert row_values(evidence) == danger_keys, 'Tab navigation must preserve the current inspector view'
                shot('dangerous-opponents')
                page.locator(f'{PANEL} [data-close-evaluated-threats]').click()
                assert page.locator(PANEL).is_hidden()
                assert page.locator(TOGGLE).evaluate('el=>el===document.activeElement')
                page.keyboard.press('Space')
                assert page.locator(PANEL).is_visible()
                page.locator(f'{PANEL} [data-threat-view="all"]').click()
                page.keyboard.press('Escape')
                assert page.locator(PANEL).is_hidden()
                assert page.locator(TOGGLE).evaluate('el=>el===document.activeElement')
                page.keyboard.press('Enter')
                page.locator(TOGGLE).click()
                assert page.locator(PANEL).is_hidden()
                assert page.locator(TOGGLE).get_attribute('aria-expanded') == 'false'
                matchup_changes(evidence)
                first_changes = page.locator('details.fit-matchup-changes').first
                first_changes.locator(':scope > summary').click()
                first_group = first_changes.locator('[data-matchup-group]').filter(has=page.locator('[data-matchup-threat]')).first
                first_group.locator(':scope > summary').click()
                first_change = first_group.locator('[data-matchup-threat]').first
                first_change.locator(':scope > summary').click()
                shot('recommendation-matchup-changes', 'details.fit-matchup-changes [data-matchup-threat]')
                first_change.locator(':scope > summary').click()
                first_group.locator(':scope > summary').click()
                first_changes.locator(':scope > summary').click()
                unchanged(before)
                print(f'{width}px exact pool/build variants, keyboard/focus, views, show-all and card deltas passed without reranking/refetch/storage changes', flush=True)

                saved = stored('pc-teams')
                page.locator('[data-apply-recommendation]').first.click()
                page.get_by_text('Applied ', exact=False).first.wait_for()
                ready()
                applied = expected()
                page.locator(TOGGLE).click()
                panel_info(applied)
                assert applied['team'] == [row['slug'] for row in stored('pc-team')]
                assert len(applied['team']) == 2 and applied['team'] != evidence['team']
                assert stored('pc-teams') == saved
                assert stored('pc-team-context')['loadedId'] == saved_id
                assert stored('pc-counters-state') == opponent
                row_values(applied)

                fresh(six)
                full = expected()
                assert full['team'] == [row['slug'] for row in six]
                page.locator(TOGGLE).click()
                panel_info(full)
                page.locator('[data-team-scope="battle"]').click()
                ready()
                battle = expected()
                assert battle['scope'] == 'battle'
                assert battle['team'] == [row['slug'] for row in six if row['picked']]
                assert battle['team'] != full['team']
                if page.locator(PANEL).is_hidden():
                    page.locator(TOGGLE).click()
                panel_info(battle)
                row_values(battle)
                shot('battle-four-opponents')
                page.locator('[data-team-scope="full"]').click()
                ready()
                restored = expected()
                assert restored['scope'] == 'full' and restored['team'] == full['team']
                if page.locator(PANEL).is_hidden():
                    page.locator(TOGGLE).click()
                panel_info(restored)
                assert stored('pc-counters-state') == opponent
                print(f'{width}px apply and full/Battle Four scope keep the inspected baseline and count current', flush=True)
                context.close()
            browser.close()
        assert not errors, errors
        print(f'Threat browser checks passed: {len(screenshots)} screenshots; real images {live_images}.', flush=True)
    finally:
        server.shutdown()
        thread.join(timeout=5)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live-images', action='store_true')
    run(parser.parse_args().live_images)
