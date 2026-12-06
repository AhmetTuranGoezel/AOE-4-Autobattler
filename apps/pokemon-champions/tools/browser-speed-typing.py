"""Verify Team move typing and Speed layouts on desktop and phone."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


APP = Path(__file__).resolve().parent.parent


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run(live_images=False):
    data = json.loads((APP / "champions-data.json").read_text(encoding="utf-8"))
    moves = {move["name"]: int(mid) for mid, move in data["moves"].items()}
    image_hosts = {urlparse(mon.get(key) or "").netloc
                   for mon in data["pokemon"] for key in ("sprite", "artwork")} - {""}
    cases = (
        ("sylveon", "pixilate", "Hyper Voice", "fairy", True),
        ("pinsir-mega", "aerilate", "Quick Attack", "flying", True),
        ("feraligatr-mega", "dragonize", "Double-Edge", "dragon", False),
        ("glalie-mega", "refrigerate", "Explosion", "ice", False),
        ("primarina", "liquid-voice", "Hyper Voice", "water", True),
        ("heatran", "flash-fire", "Heat Wave", "fire", True),
    )
    team = [{"slug": slug, "ability": ability, "moves": [moves[move]], "picked": picked}
            for slug, ability, move, _, picked in cases]
    team[0]["moves"].append(moves["Protect"])
    team[-1].update(item="choice-scarf", nature="timid",
                    spread={"hp": 0, "atk": 0, "def": 0, "spa": 0, "spd": 0, "spe": 32})

    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(APP)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/"
    output = APP / ".tmp-smoke" / "speed-typing"
    output.mkdir(parents=True, exist_ok=True)
    count = 0
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROME_PATH", r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
                headless=True,
                args=["--renderer-process-limit=2"],
            )
            for width, height in ((1440, 1000), (390, 844)):
                context = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 640)
                context.set_default_timeout(12000)
                context.route("**/*", lambda route: route.continue_() if (
                    route.request.url.startswith(url) or
                    (live_images and route.request.resource_type == "image"
                     and urlparse(route.request.url).netloc in image_hosts)
                ) else route.abort())
                context.add_init_script(script=f"localStorage.setItem('pc-team', JSON.stringify({json.dumps(team)}))")
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))

                def shot(label, target=None, sprites=None):
                    nonlocal count
                    if target:
                        target.evaluate("""el => {
                          const detail = el.closest('.detail');
                          const offset = el.getBoundingClientRect().top;
                          if (detail) {
                            const tabs = detail.querySelector('.detail-tabs');
                            detail.scrollTop += offset - (tabs?.getBoundingClientRect().height || 0) - 48;
                          }
                          else window.scrollBy(0, offset - (document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0) - 12);
                        }""")
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), label
                    for overlay in page.locator("#detail.open, #popup.open").all():
                        assert overlay.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), label
                    if live_images and sprites:
                        page.wait_for_function("""selector => {
                          const visible = [...document.querySelectorAll(selector)].filter(img => {
                            const r = (img.closest('.speed-sprite') || img).getBoundingClientRect();
                            return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
                          });
                          return visible.length > 0 && visible.every(img => img.complete && img.naturalWidth > 0);
                        }""", arg=sprites, timeout=16000)
                    page.screenshot(path=str(output / f"{label}-{width}.png"))
                    count += 1

                page.goto(url, wait_until="domcontentloaded")
                page.locator("#results [data-slug]").first.wait_for()
                page.locator("#view-table").click()
                page.locator("#search").fill("Heatran")
                page.locator('#results [data-slug="heatran"] .nm-top').click()
                detail = page.locator("#detail")
                speed = detail.locator(".overview-speed")
                comparison = speed.locator("[data-speed-compare]")
                expect(detail.locator(".stat-summary-row")).to_have_count(6)
                assert detail.locator(".stat-summary-row").last.bounding_box()["y"] < height - 20
                assert speed.locator("[data-benchmark-value]").all_text_contents() == ["141", "129", "97", "87"]
                expect(speed.locator("[data-current-speed]")).to_have_text("97")
                expect(comparison.locator("[data-speed-count]")).to_have_count(0)
                columns = speed.locator(".speed-benchmarks").evaluate("el => getComputedStyle(el).gridTemplateColumns.split(' ').length")
                assert columns == (2 if width < 640 else 4)
                shot("overview", sprites="#detail .detail-art")

                summary = comparison.locator("summary")
                summary.focus()
                summary.press("Enter")
                expect(comparison.locator("[data-speed-preset]")).to_have_value("max")
                expect(comparison.locator(".speed-results-head strong")).to_have_text("Heatran · 97 Speed")
                expect(comparison.locator("[data-speed-count]")).to_have_count(3)
                assert sum(map(int, comparison.locator("[data-speed-count]").all_text_contents())) == (
                    sum(mon.get("available") is not False and mon["stats"]["spe"] > 0 for mon in data["pokemon"]) - 1
                )
                shot("overview-nearby", speed, "#detail .speed-neighbor-list img")

                detail.locator("[data-lab-toggle]").click()
                expect(comparison.locator("[data-speed-preset]")).to_be_visible()
                detail.locator("[data-lab-nature]").select_option("timid")
                expect(speed.locator("[data-current-speed]")).to_have_text("106")
                points = detail.locator('[data-pt-num="spe"]')
                points.fill("32")
                expect(points).to_be_focused()
                expect(speed.locator("[data-current-speed]")).to_have_text("141")
                expect(comparison.locator(".speed-results-head strong")).to_have_text("Heatran · 141 Speed")
                preset = comparison.locator("[data-speed-preset]")
                preset.focus()
                preset.select_option("uninvested")
                expect(preset).to_be_focused()
                detail.locator("[data-lab-toggle]").click()
                expect(comparison.locator("[data-speed-preset]")).to_have_value("uninvested")
                detail.locator(".detail-visualization > summary").click()
                expect(detail.locator(".stat-context-table")).to_contain_text("166–198")
                shot("overview-stat-context", detail.locator(".detail-visualization"))
                detail.locator('[data-form="heatran-mega"]').click()
                expect(speed.locator("[data-current-speed]")).to_have_text("87")
                expect(comparison.locator("[data-speed-preset]")).to_have_value("uninvested")
                detail.locator("[data-close]").click()

                page.locator('[data-tab="team"]').click()
                team_root = page.locator("#team-results")

                def member(slug):
                    return team_root.locator(".team-member").filter(has=page.locator(f'[data-team-remove="{slug}"]'))

                for slug, _, move, kind, _ in cases:
                    chip = member(slug).locator(".tm-move", has_text=move)
                    expect(chip).to_have_attribute("data-attack-type", kind)
                    if move != "Heat Wave":
                        expect(chip.locator(".tm-move-type")).to_have_text(kind.capitalize())
                sylveon = member("sylveon")
                voice = sylveon.locator(f'[data-move-info="{moves["Hyper Voice"]}"]')
                expect(sylveon.locator(".tm-move", has_text="Protect")).to_have_attribute("data-attack-type", "normal")
                fighting = team_root.locator('.team-off [data-defending-type="fighting"] .tm-cell').first
                expect(fighting).to_have_text("★2")
                shot("team-moves", sylveon, ".team-member img.tm-spr")

                voice.focus()
                voice.press("Enter")
                expect(page.locator("#popup .info-build-type")).to_contain_text("Normal → Fairy via Pixilate · ×1.2 power")
                shot("team-move-popup")
                page.keyboard.press("Escape")
                expect(voice).to_be_focused()
                picker = sylveon.locator(".tm-move-add")
                picker.fill("Quick Attack")
                expect(sylveon.get_by_role("option", name="fairy Quick Attack")).to_be_visible()
                picker.press("Escape")
                for ability in ("cute-charm", "null", "pixilate"):
                    choice = sylveon.locator(f'[data-set-ability="{ability}"]')
                    choice.focus()
                    choice.press("Space")
                    expect(choice).to_be_focused()
                    expect(choice).to_have_attribute("aria-pressed", "true")
                    expected_type = "fairy" if ability == "pixilate" else "normal"
                    expect(sylveon.locator(".tm-move", has_text="Hyper Voice")).to_have_attribute("data-attack-type", expected_type)
                    expect(fighting).to_have_text("★2" if ability == "pixilate" else "1")
                    picker.fill("Quick Attack")
                    expect(sylveon.get_by_role("option", name=f"{expected_type} Quick Attack")).to_be_visible()
                    picker.press("Escape")
                assert page.evaluate("""() => JSON.parse(localStorage.getItem('pc-team')).find(m => m.slug === 'sylveon').moves""") == team[0]["moves"]

                team_speed = team_root.locator(".team-speed")
                team_compare = team_speed.locator("[data-speed-compare]")
                heatran_speed = team_speed.locator('[data-team-speed-row="heatran"] .spd-val b')
                expect(heatran_speed).to_have_text("211")
                expect(team_speed.locator("[data-team-speed-row]").first).to_have_attribute("data-team-speed-row", "heatran")
                shot("team-speed", team_speed, ".team-speed .spd-row img")
                team_compare.locator("summary").click()
                selection = team_compare.locator("[data-speed-member]")
                expect(selection).to_have_value("heatran")
                expect(team_compare.locator(".speed-results-head strong")).to_have_text("Heatran · 211 Speed")
                selection.select_option("sylveon")
                team_compare.locator("[data-speed-preset]").select_option("uninvested")
                expect(team_compare.locator(".speed-results-head strong")).to_have_text("Sylveon · 80 Speed")
                ties = team_compare.locator("[data-speed-ties]")
                ties.click()
                expect(ties).to_be_focused()
                expect(ties).to_have_attribute("aria-expanded", "true")
                assert team_compare.locator(".speed-more-ties li").count() > 0
                ties.click()
                expect(ties).to_have_attribute("aria-expanded", "false")
                shot("team-speed-nearby", team_compare, ".team-speed .speed-neighbor-list img")
                selection.select_option("feraligatr-mega")
                team_root.locator('[data-team-scope="battle"]').click()
                expect(selection).to_have_value("heatran")
                expect(team_speed.locator("[data-team-speed-row]")).to_have_count(4)
                expect(team_compare.locator("[data-speed-preset]")).to_have_value("uninvested")
                member("heatran").locator("[data-team-item]").select_option("iron-ball")
                expect(heatran_speed).to_have_text("70")
                expect(team_compare.locator(".speed-results-head strong")).to_have_text("Heatran · 70 Speed")
                assert not errors, errors
                context.close()
            browser.close()
        print(f"Speed/typing browser checks passed: 1440×1000 and 390×844, {count} screenshots; "
              f"live sprites {'verified' if live_images else 'disabled'}.")
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live-images", action="store_true", help="Allow the shipped public sprite and artwork hosts.")
    run(parser.parse_args().live_images)
