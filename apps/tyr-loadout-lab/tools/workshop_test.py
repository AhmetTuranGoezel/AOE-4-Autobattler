"""Exercise the bundled, offline workshop with Playwright's Chromium browser."""
import os
import re
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


URL = (Path(__file__).resolve().parents[1] / "index.html").as_uri()


def action(page, work, record=None):
    selector = f'[data-work="{work}"]'
    if record:
        selector += f'[data-id="{record}"]'
    return page.locator(selector)


def select_tank(page, tank):
    if action(page, "picker").is_visible():
        action(page, "picker").click()
    action(page, "select", tank).click()


def tab(page, name):
    action(page, "view", name).click()


def component(page, record):
    return page.locator(f'tbody[data-component="{record}"]')


def rank(page, node, up=True):
    return page.locator(f'[data-work="rank"][data-id="{node}"][data-step="{1 if up else -1}"]')


def ids(page):
    return page.locator("[data-component]").evaluate_all("rows => rows.map(row => row.dataset.component)")


def no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def check_components(page, width):
    select_tank(page, "blink")
    tab(page, "components")
    expect(page.locator(".components > thead th")).to_have_count(2)
    drive = component(page, "propagationdrive")
    field = drive.get_by_role("spinbutton", name="Ability activations")
    detail = drive.locator("[data-component-detail]")
    detail.locator("summary").click()
    initial = ids(page)
    field.evaluate("e => { window.editedField=e; e.scrollIntoView({block:'center'}); }")
    y = field.bounding_box()["y"]
    for value in ["2", "12", "", "5"]:
        field.fill(value)
        assert ids(page) == initial
        assert field.evaluate("e => e===window.editedField && e===document.activeElement")
        assert abs(field.bounding_box()["y"] - y) < 2
        assert detail.evaluate("e => e.open")
    field.press("Tab")
    assert ids(page) == initial
    current_revision = page.evaluate("original.cl")
    if current_revision == 40062:
        gains = drive.locator("[data-gains=off]")
        expect(gains).to_contain_text("Sustained DPM +240")
        expect(gains).to_contain_text("1 other component · Duplicator +120")
        expect(gains).to_contain_text("2 other components · ties Mobility Surger +100 HP")
        expect(detail).to_contain_text("Bulkheads +89.25 HP")
        outcomes = detail.locator(".outcomes tbody tr")
        assert outcomes.all_inner_texts() == [
            "Shots to destroy target\t11\t10",
            "Time to destroy target\t25 s\t22.5 s",
            "Hits to destroy your tank\t6\t6",
        ]
    update = drive.get_by_role("button", name="Update order")
    expect(update).to_be_visible()
    update.click()
    assert ids(page)[0] == "propagationdrive"
    expect(drive.get_by_role("button", name="Equip Propagation Drive")).to_be_focused()
    assert detail.evaluate("e => e.open")
    expect(update).to_be_hidden()
    action(page, "group", "Damage").click()
    expect(drive).to_be_visible()
    expect(drive.locator("[data-gains=off]")).to_contain_text("Duplicator")
    expect(component(page, "bulkheads")).to_have_count(0)
    action(page, "group", "Durability").click()
    expect(drive.locator("[data-analysis]")).to_contain_text("Duplicator")
    action(page, "group", "All").click()
    action(page, "relative").click()
    expect(drive.locator("[data-gains=off]")).to_contain_text("%")
    action(page, "sort", "off").click()
    expect(page.locator(".components > thead th").nth(1)).to_have_attribute("aria-sort", "ascending")
    action(page, "sort", "off").click()
    action(page, "relative").click()

    # Several distinct triggers reduce reload. The best substitute has the largest reduction.
    absorber = component(page, "kineticabsorber")
    analyzer = component(page, "weaknessanalyzer")
    absorber.locator('[data-scene="bounceReload"]').fill("1")
    analyzer.locator('[data-scene="moduleReload"]').fill("1")
    page.locator("#sortStat").select_option("reload")
    expect(absorber.locator("[data-gains=off] .upgrade-effect").first).to_contain_text("Weakness Analyzer")
    expect(analyzer.locator("[data-gains=off] .upgrade-effect").first).to_contain_text("Kinetic Absorber")
    absorber.locator('[data-scene="bounceReload"]').fill("0")
    analyzer.locator('[data-scene="moduleReload"]').fill("0")
    page.locator("#sortStat").select_option("dpm")

    armor = component(page, "microplating")
    armor.locator("details[data-component-detail] summary").click()
    armor.locator('[data-scene="incoming"]').fill("1")
    expect(armor.locator(".outcomes")).to_contain_text("No damage taken")
    expect(component(page, "reactivemodules").locator('[data-scene="incoming"]')).to_have_value("1")
    armor.locator('[data-scene="incoming"]').fill("200")
    if width <= 390:
        summary = page.locator("#live-summary")
        for click in [False, True, True]:
            if click:
                summary.locator("summary").click()
            armor.evaluate("e => e.scrollIntoView({block:'center'})")
            page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
            bar = summary.bounding_box()
            header = page.locator(".components > thead th").first.bounding_box()
            assert abs(header["y"] - bar["y"] - bar["height"]) < 2
    no_overflow(page)


def check_match(page):
    panel = page.locator("[data-match-panel]")
    summary = panel.locator(":scope > summary")
    summary.click()
    numbers = panel.locator(".match-totals dd")
    for key, value in {"dealt": 2000, "blocked": 1000, "taken": 1000, "spotAssist": 500, "trackAssist": 500, "uses": 4}.items():
        field = panel.locator(f'[data-match="{key}"]')
        field.fill(str(value))
        expect(field).to_be_focused()
    if page.evaluate("original.cl") == 40062:
        expect(numbers.first).to_have_text("138")
    booster = panel.locator('[data-match-component="corebooster"]')
    booster.get_by_role("button").click()
    events = panel.locator('[data-match="gainEvents"]')
    expect(events).to_be_focused()
    events.fill("20")
    expect(booster).to_contain_text("+10 energy earned")
    secondary = panel.locator('details[data-fold^="match-other-"]')
    secondary.locator("summary").click()
    panel.locator('[data-match="uses"]').fill("5")
    assert secondary.evaluate("e=>e.open")
    expect(secondary.locator('[data-match-component="propagationdrive"]')).to_contain_text("+100 HP at life end")
    panel.locator('[data-match="uses"]').fill("4")
    for item in ["coreinjector", "powerconverter"]:
        action(component(page, item), "equip", item).click()
    expect(numbers.last).to_have_text("79.2")
    injector = panel.locator('[data-match-component="coreinjector"]')
    expect(injector).to_contain_text("+8.8 energy saved")
    expect(injector).to_contain_text("-8.8 HP of potential healing")
    action(component(page, "synchronizer"), "equip", "synchronizer").click()
    slot = panel.get_by_role("combobox", name="Match estimate replacement slot")
    slot.select_option("1")
    expect(panel.locator(".match-baseline")).to_contain_text("Power Converter")
    assert page.evaluate("kit(T()).ids") == ["coreinjector", "powerconverter", "synchronizer"]
    select_tank(page, "sonar")
    tab(page, "components")
    summary.click()
    expect(panel.locator('[data-match="dealt"]')).to_have_value("")
    select_tank(page, "blink")
    tab(page, "components")
    page.reload()
    summary.click()
    expect(panel.locator('[data-match="dealt"]')).to_have_value("2000")
    expect(numbers.last).to_have_text("79.2")
    for item in ["coreinjector", "powerconverter", "synchronizer"]:
        action(component(page, item), "equip", item).click()
    no_overflow(page)
    summary.click()


def check_loadout(page):
    for item in ["bulkheads", "duplicator", "microplating"]:
        button = action(component(page, item), "equip", item)
        button.click()
        expect(button).to_be_focused()
    drive = component(page, "propagationdrive")
    replace = drive.get_by_role("button", name="Replace a component with Propagation Drive")
    replace.click()
    modal = page.get_by_role("dialog")
    expect(modal.get_by_role("radio")).to_have_count(3)
    confirm = modal.get_by_role("button", name="Replace component", exact=True)
    expect(confirm).to_be_disabled()
    modal.get_by_label(re.compile("Duplicator")).check()
    if page.evaluate("original.cl") == 40062:
        expect(modal.locator("#swap-preview")).to_contain_text("+108.5 HP")
        expect(modal.locator("#swap-preview")).to_contain_text("+120")
    modal.get_by_role("button", name="Cancel").click()
    expect(replace).to_be_focused()
    expect(page.locator(".equipment")).to_contain_text("Duplicator")
    replace.click()
    modal.get_by_label(re.compile("Duplicator")).check()
    confirm.click()
    expect(drive.get_by_role("button", name="Remove Propagation Drive")).to_be_focused()
    assert page.evaluate("kit(T()).ids") == ["bulkheads", "propagationdrive", "microplating"]

    tab(page, "stats")
    page.locator("#work-slot").select_option("1")
    page.locator("#work-shell").select_option("highexplosive")
    expect(page.locator(".workspace .stats").last).not_to_contain_text("Intra-clip reload")
    reverse = page.locator(".workspace .stats").last.get_by_role("button", name=re.compile("Reverse acceleration"))
    assert reverse.inner_text().count("m/s²") == 1
    tab(page, "tree")
    hp = rank(page, "blink-talent001")
    hp.click()
    hp.click()
    hp.click()
    expect(action(page, "tier").nth(1)).to_contain_text("2 more points in earlier tiers")
    old_kit = page.evaluate("structuredClone(kit(T()))")
    action(page, "builds").click()
    page.locator("#buildName").fill("Alecto test")
    action(page, "saveNamed").click()
    action(page, "resetRanks").click()
    assert page.evaluate("totalRanks(tree(T()))") == 0
    assert page.evaluate("kit(T())") == old_kit
    select_tank(page, "vtol")
    tab(page, "stats")
    expect(page.locator(".workspace .stats").last).to_contain_text("Intra-clip reload")
    select_tank(page, "blink")
    page.reload()
    action(page, "undoRanks").click()
    assert page.evaluate("totalRanks(tree(T()))") == 3
    action(page, "resetRanks").click()
    hp.click()
    expect(action(page, "undoRanks")).to_have_count(0)
    action(page, "resetRanks").click()
    action(page, "builds").click()
    action(page, "loadNamed").click()
    assert page.evaluate("totalRanks(tree(T()))") == 3
    assert page.evaluate("kit(T())") == old_kit
    assert page.evaluate("state.resetUndo?.blink || null") is None
    tab(page, "components")
    expect(page.locator(".components > thead th")).to_have_count(3)
    if page.evaluate("original.cl") == 40062:
        bulk = component(page, "bulkheads")
        expect(bulk.locator("[data-gains=off]")).to_contain_text("+89.25 HP")
        expect(bulk.locator("[data-gains=on]")).to_contain_text("+98.81 HP")
    if not drive.locator("[data-component-detail]").evaluate("e => e.open"):
        drive.locator("[data-component-detail] summary").click()
    expect(drive.locator("[data-analysis]")).to_contain_text("Beyond supply")
    no_overflow(page)


def check_prerequisites(page):
    select_tank(page, "sonar")
    damage, speed = "sonar-talent019", "sonar-talent020"
    tier = page.locator('[data-work=tier][data-tier="4"]')
    if tier.get_attribute("aria-expanded") == "false":
        tier.click()
    action(page, "talent", speed).click()
    expect(page.locator(".prerequisite [data-work=talent]")).to_have_attribute("data-id", damage)
    expect(page.locator("#talent-inspector")).to_contain_text("Full rank in Shell Damage")
    for node in ["sonar-talent001", "sonar-talent002", "sonar-talent003", "sonar-talent008"]:
        for _ in range(5):
            rank(page, node).click()
    expect(rank(page, speed)).to_be_disabled()
    action(page, "talent", damage).click()
    expect(page.locator("#talent-inspector")).to_contain_text("Reload Time")
    rank(page, damage).click()
    expect(rank(page, speed)).to_be_disabled()
    rank(page, damage).click()
    rank(page, speed).click()
    expect(rank(page, damage, up=False)).to_be_disabled()
    while page.evaluate("totalRanks(tree(T()))") < 31:
        page.locator('[data-work=rank][data-step="1"]:enabled:visible').first.click()
    expect(page.locator('[data-work=rank][data-step="1"]:enabled')).to_have_count(0)
    assert page.evaluate("rankIssues(T(),tree(T()))") == []


def check_missing_values(page):
    # Unknown inputs and mixed-benefit stats stay outside the per-stat comparisons.
    actual = page.evaluate("""() => {
        const source={id:'a',name:'A'}, fields=[
          {k:'dpm',a:null,b:10},{k:'Mass',a:20,b:30},{k:'reload',a:2,b:2.5}
        ];
        const index=indexAlternatives([{source,fields}],c=>c.fields);
        const unknown={MaxHealth:null,incomingHit:null,shots:null,ttk:null};
        const doc=new DOMParser().parseFromString(combatOutcomes(T(),unknown,unknown),'text/html');
        return [index.size,fields.every(f=>alternativesFor(source,f,index)===null),
          Array.from(doc.querySelectorAll('tbody td'),td=>td.textContent)];
    }""")
    assert actual == [0, True, ["—"] * 6]


def main():
    os.chdir(tempfile.gettempdir())
    with sync_playwright() as pw, pw.chromium.launch() as browser:
        for width in [320, 390, 1440]:
            page = browser.new_page(viewport={"width": width, "height": 850})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(5000)
            page.goto(URL)
            check_components(page, width)
            check_match(page)
            check_loadout(page)
            check_prerequisites(page)
            check_missing_values(page)
            assert not errors, errors
            page.close()
            print(f"Passed workshop interactions at {width}px")


if __name__ == "__main__":
    main()
