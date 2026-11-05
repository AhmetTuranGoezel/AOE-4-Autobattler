"""Offline recommendation UI/application regressions at desktop and phone sizes.

Uses only generated local snapshots. --live-images permits the Pokémon image
hosts already referenced by champions-data.json; it never refreshes source data.
Screenshots stay inside the app's ignored .tmp-smoke/recommendations directory.
"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parent.parent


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

    def member(slug, ability, names, nature='serious', picked=True):
        moves = [ids[name] for name in names]
        assert all(move in by_slug[slug]['moves'] for move in moves), (slug, names)
        return {'slug': slug, 'ability': ability, 'moves': moves, 'item': 'none',
                'nature': nature, 'spread': zero, 'picked': picked}

    one = [member('steelix', 'sturdy', ['Heavy Slam', 'Earthquake', 'Body Press', 'Protect'])]
    six = [*one,
           member('eelektross', 'levitate', ['Thunderbolt', 'Flamethrower', 'Giga Drain', 'Protect']),
           member('rotom-wash', 'levitate', ['Hydro Pump', 'Thunderbolt', 'Will-O-Wisp', 'Protect']),
           member('metagross', 'clear-body', ['Iron Head', 'Zen Headbutt', 'Bullet Punch', 'Protect']),
           member('hydreigon', 'levitate', ['Dark Pulse', 'Draco Meteor', 'Heat Wave', 'Protect'], picked=False),
           member('incineroar', 'intimidate', ['Fake Out', 'Flare Blitz', 'Darkest Lariat', 'Parting Shot'], picked=False)]
    saved_id = 'recommendation-regression-stable-id'
    opponent = {'mode': 'team', 'threats': ['slowbro'], 'opponentTitle': 'Isolated opponent',
                'opponentSets': {'slowbro': {'slug': 'slowbro', 'item': 'sitrus-berry', 'nature': 'bold',
                                           'spread': {**zero, 'hp': 32, 'def': 32, 'spd': 2}}}}
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(APP)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f'http://127.0.0.1:{server.server_port}/'
    output = APP / '.tmp-smoke' / 'recommendations'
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
                context.route('**/*', lambda route: route.continue_() if route.request.url.startswith(url) or (
                    live_images and route.request.resource_type == 'image'
                    and urlparse(route.request.url).netloc in image_hosts
                ) else route.abort())
                page = context.new_page()
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.on('dialog', lambda dialog: dialog.accept())

                def stored(key):
                    return page.evaluate('(key) => JSON.parse(localStorage.getItem(key))', key)

                def ready():
                    page.wait_for_function('''() => {
                      const panel = document.querySelector('.team-recommendations');
                      return panel && panel.getAttribute('aria-busy') !== 'true'
                        && panel.querySelector('.fit-method');
                    }''', timeout=120000)
                    assert not page.locator('.team-recommendations [role="alert"]').count()
                    assert page.locator('.team-recommendations [data-recommendation-build]').count() > 0

                def fresh(team):
                    page.goto(url)
                    try:
                        page.locator('#app').wait_for(state='visible')
                    except Exception:
                        print('Startup failure:', errors, page.locator('body').inner_text()[:1200], flush=True)
                        raise
                    page.evaluate('''({team, id, opponent}) => {
                      localStorage.clear();
                      localStorage.setItem('pc-team', JSON.stringify(team));
                      localStorage.setItem('pc-teams', JSON.stringify([{id, name:'Recommendation regression', members:team}]));
                      localStorage.setItem('pc-team-context', JSON.stringify({loadedId:id, name:'Recommendation regression', originalName:'Recommendation regression'}));
                      localStorage.setItem('pc-counters-state', JSON.stringify(opponent));
                    }''', {'team': team, 'id': saved_id, 'opponent': opponent})
                    page.reload()
                    page.locator('#results [data-slug]').first.wait_for(state='visible')
                    with page.expect_event('requestfinished', predicate=lambda request: request.url.endswith('/champions-teams.json'), timeout=45000):
                        page.locator('[data-tab="team"]').click()
                    # Wait on source evidence in the resulting UI, not Chrome's
                    # inspector body cache (the published snapshot exceeds it).
                    page.locator('.fit-quality-observed-complete').first.wait_for(timeout=120000)
                    ready()
                    assert stored('pc-team-context')['loadedId'] == saved_id

                def preserved(saved):
                    assert stored('pc-teams') == saved, 'Applying a recommendation must not silently overwrite a saved record'
                    assert stored('pc-team-context')['loadedId'] == saved_id, 'Stable loaded-team ID must survive apply'
                    assert stored('pc-counters-state') == opponent, 'Opponent builds must remain isolated'

                def shot(name, target='.team-recommendations'):
                    page.locator(target).first.evaluate('''el => {
                      const header = document.querySelector('.topbar')?.getBoundingClientRect().height || 0;
                      window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - header - 10));
                    }''')
                    page.evaluate('''() => { for (const img of document.images) {
                      const r = img.getBoundingClientRect();
                      if (r.bottom > 0 && r.top < innerHeight) img.loading = 'eager';
                    }}''')
                    if live_images:
                        page.wait_for_function('''() => [...document.images].filter(img => {
                          const r = img.getBoundingClientRect();
                          return r.width && r.height && r.bottom > 0 && r.top < innerHeight;
                        }).every(img => img.complete)''', timeout=45000)
                        state = page.locator('.team-recommendations .fit-rep-main img').evaluate_all('''imgs => {
                          const visible = imgs.filter(img => { const r=img.getBoundingClientRect(); return r.width && r.height && r.bottom>0 && r.top<innerHeight; });
                          return {count:visible.length, loaded:visible.filter(img=>img.naturalWidth>0).length};
                        }''')
                        if target == '.team-recommendations':
                            assert state['count'] > 0 and state['count'] == state['loaded'], (name, state)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), name
                    path = output / f'{name}-{width}.png'
                    page.screenshot(path=str(path))
                    screenshots.append(str(path.relative_to(APP)))

                fresh(one)
                saved = stored('pc-teams')
                headings = page.locator('.fit-build-grid > .fit-column > h4').all_text_contents()
                assert any('Best Fit' in text for text in headings)
                assert any('Creative Fit' in text for text in headings)
                assert any('Defensive Safety' in text for text in headings)
                cards = page.locator('[data-recommendation-build]')
                identities = cards.evaluate_all('els => els.map(el=>el.dataset.recommendationBuild)')
                assert len(identities) == len(set(identities)), 'No repeated build cards across categories'
                species = cards.locator('.fit-rep-main').evaluate_all('els => els.map(el=>el.dataset.open)')
                assert len(species) == len(set(species)), 'Near-identical variants of one Pokémon must not fill several categories'
                for index in range(cards.count()):
                    card = cards.nth(index)
                    assert card.locator('.fit-quality').inner_text()
                    assert card.locator('.fit-build-identity').inner_text()
                    assert 1 <= card.locator('.fit-build-moves > span').count() <= 4
                    assert card.locator('.fit-reasons > li').count() > 0
                    assert card.locator('.fit-build-points > span').count() == 6 or 'undisclosed' in card.inner_text().lower()
                shot('addition-ready')
                first = cards.first
                first.locator('.fit-breakdown > summary').click()
                assert 'response index' in first.locator('.fit-breakdown').inner_text()
                assert first.locator('.fit-breakdown dl > div').count() == 4
                shot('evidence-expanded', '[data-recommendation-build]')
                first.locator('.fit-breakdown > summary').click()
                inspect = first.locator('[data-open]')
                inspect.click()
                assert page.locator('#detail-tab-overview').get_attribute('aria-selected') == 'true'
                page.locator('#detail [data-close]').click()
                assert page.locator('[data-recommendation-build]').first.locator('[data-open]').evaluate('el => el === document.activeElement')
                before = stored('pc-team')
                page.locator('[data-apply-recommendation]').first.click()
                page.get_by_text('Applied ', exact=False).first.wait_for()
                after = stored('pc-team')
                assert len(after) == len(before) + 1 == 2
                assert all(row in after for row in before)
                assert len(after[-1]['moves']) <= 4
                preserved(saved)
                print(f'{width}px build cards, evidence, inspect/focus, addition, saved IDs and opponent isolation passed', flush=True)

                fresh(six)
                saved = stored('pc-teams')
                assert 'Specific replacements, not a seventh member' in page.locator('.fit-head').inner_text()
                assert all(text.startswith('Replace ') for text in page.locator('[data-apply-recommendation]').all_text_contents())
                shot('six-member-replacement')
                before = stored('pc-team')
                page.locator('[data-apply-recommendation]').first.click()
                page.get_by_text('Applied ', exact=False).first.wait_for()
                after = stored('pc-team')
                assert len(after) == len(before) == 6
                assert len({row['slug'] for row in before} - {row['slug'] for row in after}) == 1
                assert len({row['slug'] for row in after} - {row['slug'] for row in before}) == 1
                preserved(saved)
                print(f'{width}px full-roster apply replaces exactly one member and preserves six-member size', flush=True)

                fresh(six)
                saved = stored('pc-teams')
                page.locator('[data-team-scope="battle"]').click()
                ready()
                assert 'Valid Battle Four selections' in page.locator('.fit-head').inner_text()
                shot('battle-four-ready')
                page.locator('[data-apply-recommendation]').first.click()
                page.get_by_text('Applied ', exact=False).first.wait_for()
                after = stored('pc-team')
                assert len(after) == 6
                assert len([row for row in after if row.get('picked')]) == 4
                assert '4/4 battle picks' in page.locator('.team-battle-overview').inner_text()
                preserved(saved)
                ready()
                shot('battle-four-applied')
                page.reload()
                page.locator('[data-tab="team"]').click()
                assert len(stored('pc-team')) == 6
                assert sum(row.get('picked', False) for row in stored('pc-team')) == 4
                preserved(saved)
                print(f'{width}px Battle Four application/reload keeps six roster members and exactly four battle picks', flush=True)
                context.close()
            browser.close()
        assert not errors, errors
        print(f'Recommendation browser checks passed: {len(screenshots)} screenshots; real images {live_images}.', flush=True)
    finally:
        server.shutdown()
        thread.join(timeout=5)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live-images', action='store_true')
    run(parser.parse_args().live_images)
