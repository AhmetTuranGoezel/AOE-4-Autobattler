"""Verify point allocation in-place in three working views (no data refresh)."""
import argparse
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

APP = Path(__file__).resolve().parents[1]
ZERO = dict.fromkeys(("hp", "atk", "def", "spa", "spd", "spe"), 0)


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def run(live):
    data = json.loads((APP / "champions-data.json").read_text(encoding="utf-8"))
    hosts = {urlparse(m.get(k) or "").netloc for m in data["pokemon"] for k in ("artwork", "sprite")} - {""}
    moves = {m["name"]: int(mid) for mid,m in data["moves"].items()}
    out = APP / ".tmp-smoke" / "points"
    out.mkdir(parents=True, exist_ok=True)
    seed = {"pc-team": [{"slug": "heatran", "moves": []}, {"slug": "steelix", "moves": [], "spread": {**ZERO, "def": 9}}],
            "pc-counters-state": {"mode": "ehp", "editing": 0, "targets": [
                {"slug": "heatran", "nature": "Serious", "spread": ZERO, "defStage": 1, "targetMoves":[moves["Heat Wave"],moves["Earth Power"]]},
                {"slug": "steelix", "nature": "Serious", "spread": {**ZERO, "hp": 11}}]}}
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(APP))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}/"
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True)
                for w, h in ((1440, 1000), (390, 844)):
                    ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=w < 640)
                    ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) or (
                        live and route.request.resource_type == "image" and urlparse(route.request.url).netloc in hosts) else route.abort())
                    ctx.add_init_script(script=f"for (const [k,v] of Object.entries({json.dumps(seed)})) localStorage.setItem(k, JSON.stringify(v))")
                    p = ctx.new_page()
                    errors = []
                    p.on("pageerror", lambda error: errors.append(str(error)))
                    def stored(key):
                        return p.evaluate("k => JSON.parse(localStorage.getItem(k))", key)
                    def shot(name, image):
                        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), (name, w, p.evaluate("""() => [...document.querySelectorAll('#ehp-controls *')].filter(e => e.getBoundingClientRect().right > innerWidth+1).slice(0,12).map(e => [e.className, Math.round(e.getBoundingClientRect().right)])"""))
                        if live:
                            p.wait_for_function("s => document.querySelector(s)?.naturalWidth > 0", arg=image)
                        p.screenshot(path=str(out / f"{name}-{w}.png"))
                    p.goto(url)
                    p.locator("#view-table").click()
                    p.locator("#search").fill("Heatran")
                    p.locator('#results [data-slug="heatran"] .nm-top').click()
                    detail = p.locator("#detail")
                    assert not detail.locator("#stat-lab-tools, [popovertarget=stat-lab-tools]").count()
                    detail.locator('[data-speed-mode="build"]').click()
                    detail.evaluate("el => el.scrollTop = 0")
                    for key in ZERO:
                        row = detail.locator(f'[data-stat-row="{key}"]')
                        for css in ("[data-pt-max]", "[data-pt-clear]", "[data-pt-num]", "[data-stat-current]", ".ws-bar"):
                            box = row.locator(css).bounding_box()
                            assert box and 0 <= box["x"] <= box["x"] + box["width"] <= w and box["y"] + box["height"] <= h, (key, css, box)
                    def local_max(key):
                        detail.locator(f'[data-pt-max="{key}"]').click()
                    whole_scroll = detail.evaluate("el => el.scrollTop")
                    local_max("spe")
                    expect(detail.locator("[data-current-speed]")).to_have_text("129")
                    expect(detail.locator("[data-speed-marker]")).to_have_attribute("data-speed-marker", "129")
                    expect(detail.locator('[data-pt-max="spe"]')).to_be_focused()
                    assert detail.evaluate("el => el.scrollTop") == whole_scroll and not p.locator(":popover-open").count()
                    detail.locator('[data-pt-clear="spe"]').click()
                    local_max("hp")
                    local_max("spa")
                    local_max("spe")
                    assert [int(e.input_value()) for e in detail.locator("[data-pt-num]").all()] == [32,0,0,32,0,2]
                    detail.locator('[data-pt-num="spe"]').fill("1")
                    expect(detail.locator("[data-current-speed]")).to_have_text("98")
                    expect(detail.locator("[data-build-points]")).to_have_text("1 left")
                    assert detail.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                    shot("overview", "#detail .detail-art")
                    detail.locator("[data-pt-reset]").click()
                    assert all(e.input_value() == "0" for e in detail.locator("[data-pt-num]").all())
                    detail.locator("[data-close]").click()
                    p.locator('[data-tab="team"]').click()
                    before = stored("pc-team")
                    member = p.locator(".team-member").filter(has=p.locator('[data-team-remove="heatran"]'))
                    stat = member.locator('[data-team-stat="spe"]')
                    member.locator('[data-team-edit-stat="spe"]').press("Enter")
                    expect(stat).to_be_focused()
                    expect(stat).to_have_value("")
                    assert stored("pc-team") == before
                    def endpoint(key, which):
                        return member.locator(f'[data-team-point="{key}"][data-endpoint="{which}"]')
                    endpoint("spe", "zero").click()
                    assert stored("pc-team")[0]["spread"] == ZERO
                    stat.fill("")
                    stat.press_sequentially("17")
                    expect(stat).to_have_value("17")
                    stat.press("ArrowUp")
                    expect(stat).to_have_value("18")
                    endpoint("spe", "zero").click()
                    endpoint("hp", "max").click()
                    endpoint("spa", "max").click()
                    endpoint("spe", "max").click()
                    expect(stat).to_have_value("2")
                    expect(endpoint("spe", "max")).to_be_focused()
                    stat.fill("1")
                    assert stored("pc-team")[0]["spread"] == {**ZERO, "hp":32, "spa":32, "spe":1}
                    assert stored("pc-team")[1]["spread"] == before[1]["spread"]
                    member.evaluate("el => window.scrollBy(0,el.getBoundingClientRect().top-document.querySelector('.topbar').getBoundingClientRect().bottom-5)")
                    shot("team", ".team-member .tm-spr")
                    p.locator('[data-tab="calc"]').click()
                    target = p.locator('[data-calc-editor="target-0"]')
                    target.locator("summary").click()
                    def damage_limit(key, which):
                        return target.locator(f'[data-eb-point-limit="{key}"][data-limit="{which}"]')
                    before = stored("pc-counters-state")["targets"]
                    damage_limit("hp", "max").click()
                    damage_limit("spa", "max").click()
                    damage_limit("spe", "max").click()
                    field = target.locator('[data-eb-point="spe"]')
                    expect(field).to_have_value("2")
                    damage_limit("spa", "zero").click()
                    field.fill("")
                    field.press_sequentially("17")
                    expect(field).to_have_value("17")
                    expect(field).to_be_focused()
                    target.locator('[data-ebstep="spread.spe"][data-dir="1"]').click()
                    expect(field).to_have_value("19")
                    target.locator('[data-ebstep="spread.spe"][data-dir="-1"]').click()
                    expect(field).to_have_value("17")
                    after = stored("pc-counters-state")["targets"]
                    assert after[1] == before[1] and after[0]["defStage"] == before[0]["defStage"]
                    assert after[0]["spread"] == {**ZERO, "hp":32, "spe":17}
                    target.evaluate("el => el.scrollIntoView({block:'center'})")
                    shot("damage", ".cl-target img")
                    assert not errors, errors
                    ctx.close()
                browser.close()
        finally:
            server.shutdown()
            thread.join()
    print("Point controls passed: Overview, Team, Damage at 1440×1000 and 390×844; six screenshots.")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--live-images", action="store_true")
    run(args.parse_args().live_images)
