"""Browser regression for the 17.0 roster and report workflow (Playwright + Chrome)."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page, width):
    page.set_viewport_size({"width": width, "height": 850})
    page.emulate_media(reduced_motion="reduce" if width < 600 else "no-preference")
    page.goto(url, wait_until="domcontentloaded")
    report = page.locator("#results")
    expect(page.locator("#civSelectA .custom-select-header")).to_be_visible()

    expect(page.locator(".battle-verdict, [data-show-report], #adjustBattle")).to_have_count(0)

    def checkbox(control, *, wrapped=False):
        box = page.locator(control).first
        expect(box).to_be_visible()
        text = box.locator("..").locator(":scope > .form-check-label, :scope > span")
        expect(box).to_have_accessible_name(text.inner_text())
        metrics = box.evaluate("""box => {
            const label = box.parentElement.querySelector(".form-check-label, span");
            const b = box.getBoundingClientRect(), l = label.getBoundingClientRect();
            const line = parseFloat(getComputedStyle(label).lineHeight);
            return [l.left - b.right, b.top + b.height/2 - l.top - line/2, l.height/line];
        }""")
        gap, offset, lines = metrics
        assert 3 <= gap <= 12 and abs(offset) < 1.5, (control, metrics)
        if wrapped:
            assert lines > 1.5, (control, metrics)
        before = box.is_checked()
        text.click()
        expect(box).to_be_checked(checked=not before)
        box.focus()
        box.press("Space")
        expect(box).to_be_checked(checked=before)

    def reported(mode):
        expect(report).to_have_attribute("data-page", mode)
        expect(report).to_be_focused()
        expect(page.locator("#winnerText")).not_to_be_empty()
        expect(page.locator("#winnerText")).to_be_in_viewport()
        expect(page.locator("#battleDuration")).to_contain_text("s")
        expect(page.locator("#battleLogContainer")).to_be_empty()

    def pick(control, value):
        page.locator(f"#{control} .custom-select-header").click()
        menu = page.locator(".custom-select-dropdown.show")
        menu.locator("input").fill(value)
        menu.locator(f'.custom-select-option[data-value="{value}"]').click()

    def switch(name):
        page.locator(f'button[data-page="{name}"]').click()
        expect(report).to_be_hidden()
        expect(page.locator("#battleLogContainer")).to_be_empty()

    pick("civSelectA", "Vikings")
    pick("unitASelect", "Sk\u00e5ne Crossbowmen")
    assert page.locator("#unitAAge option").all_text_contents() == ["Age 3", "Age 4"]
    pick("civSelectB", "Scots")
    pick("unitBSelect", "Gallowglass")
    for control in ("#autoBalance", "#overkillEnabled", "#rangeSpeedEnabled"):
        checkbox(control)
    for side in "AB":
        for section, field in (("splitDmg", "splitDamage"), ("firstHit", "firstHitEnabled")):
            page.locator(f'[data-bs-target="#collapse{side}_{section}"]').click()
            checkbox(f"#{side}_{field}")
    checkbox("#B_effectsContainer .effect-checkbox", wrapped=width < 600)
    clan = page.locator('#B_techContainer [data-tech-key="Clan Traditions|attack"]')
    expect(clan).to_have_count(1)
    pick("unitBSelect", "Cateran")
    page.locator("#unitBAge").select_option("2")
    expect(clan).to_have_count(0)
    page.locator("#unitBAge").select_option("3")
    clan.click()
    expect(page.locator("#B_buffAttackPct")).to_have_value("15")
    page.locator("#unitBAge").select_option("2")
    expect(page.locator("#B_buffAttackPct")).to_have_value("0")
    page.keyboard.press("Control+Enter")
    reported("unitBattler")

    switch("vsBuilding")
    expect(page.locator("#autoBalanceToggleItem")).to_be_hidden()
    expect(page.locator("#rangeSpeedToggleItem")).to_be_hidden()
    checkbox("#overkillEnabled")
    pick("civSelectA", "Scots")
    pick("unitASelect", "Border Reiver")
    page.locator("#battleBtn").click()
    reported("vsBuilding")
    page.locator("#battleLogCollapse summary").click()
    expect(page.locator("#battleLogContainer")).to_contain_text("Torch")
    pick("civSelectA", "Sengoku Daimyo")
    pick("unitASelect", "Ozutsu")
    page.locator("#unitAAge").select_option("3")
    expect(page.locator("#A_hp")).to_have_value("140")
    expect(page.locator("#A_buildingAttackSummary")).to_contain_text("24 + 80 vs Building = 104")
    pick("civSelectA", "Japanese")
    assert page.locator("#unitAAge option").all_text_contents() == ["Age 4"]
    switch("multiBattle")
    checkbox("#autoBalance")
    checkbox("#rangeSpeedEnabled")
    for side in "AB":
        checkbox(f"#multiSplit{side}")
        page.locator(f'.multi-add-tile[data-side="{side}"]').click()
        checkbox(f'#multiStack{side} [data-field="firstHitEnabled"]')
    page.locator("#battleBtnMulti").click()
    reported("multiBattle")
    switch("rankings")
    page.keyboard.press("Control+Enter")
    expect(report).to_be_hidden()
    switch("buildOrder")
    switch("unitBattler")
    pick("civSelectA", "Vikings")
    pick("unitASelect", "V\u00f6lur")
    pick("civSelectB", "Scots")
    pick("unitBSelect", "Kirkman")
    page.locator("#battleBtn").click()
    expect(page.locator("#winnerText")).to_contain_text("Draw", ignore_case=True)
    print(f"PASS {width}px: both new civs, all five tabs, all battle modes, focus and shortcut")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    handler = partial(QuietServer, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        url = f"http://127.0.0.1:{server.server_port}/"
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel="chrome")
        try:
            for width in (1440, 390):
                page = browser.new_page()
                errors = []
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.set_default_timeout(8000)
                check(page, width)
                assert not errors, errors
                page.close()
        finally:
            browser.close()
            server.shutdown()
