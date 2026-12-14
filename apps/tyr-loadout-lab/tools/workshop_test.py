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
    return page.locator(f'[data-component="{record}"]')


def rank(page, node, up=True):
    return page.locator(f'[data-work="rank"][data-id="{node}"][data-step="{1 if up else -1}"]')


def ids(page):
    return page.locator("[data-component]").evaluate_all("rows => rows.map(row => row.dataset.component)")


def no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")



def component_stat(card, key):
    return card.locator(f'[data-component-stat="{key}"]')


def check_components(page, width):
    select_tank(page, "blink")
    tab(page, "components")
    drive = component(page, "propagationdrive")
    field = drive.get_by_role("spinbutton", name="Ability activations")
    expect(drive.locator(".part-description")).to_contain_text("on ability use")
    expect(drive.locator("details")).to_have_count(0)
    expect(component(page, "bulkheads").locator(".component-stats thead th")).to_have_count(2)
    initial = ids(page)
    field.evaluate("e => { window.editedField=e; e.scrollIntoView({block:'center'}); }")
    y = field.bounding_box()["y"]
    for value in ["2", "12", "", "5"]:
        field.fill(value)
        assert ids(page) == initial
        assert field.evaluate("e => e===window.editedField && e===document.activeElement")
        assert abs(field.bounding_box()["y"] - y) < 2
    field.press("Tab")
    assert ids(page) == initial
    dpm = component_stat(drive, "dpm")
    if page.evaluate("original.cl") == 40062:
        expect(dpm.locator("[data-gains=off]")).to_have_text("+240")
        expect(dpm).to_contain_text("1 alternative · Duplicator +120")
        expect(drive.locator(".component-outcome")).to_have_text("1,200 HP target · 11 → 10 shots · 25 s → 22.5 s")
    update = drive.get_by_role("button", name="Update order")
    expect(update).to_be_visible()
    update.click()
    assert ids(page)[0] == "propagationdrive"
    expect(drive.get_by_role("button", name="Equip Propagation Drive")).to_be_focused()
    expect(update).to_be_hidden()
    action(page, "group", "Damage").click()
    expect(dpm).to_contain_text("Duplicator")
    expect(component(page, "bulkheads")).to_have_count(0)
    action(page, "group", "Durability").click()
    expect(drive).to_be_visible()
    expect(dpm).to_have_count(0)
    action(page, "group", "All").click()
    search = page.get_by_role("searchbox", name="Find a component")
    search.fill("propagation")
    expect(drive).to_be_visible()
    expect(component(page, "bulkheads")).to_be_hidden()
    search.fill("")
    expect(component(page, "bulkheads")).to_be_visible()

    action(page, "componentSettings").click()
    action(page, "componentExact").click()
    expect(component_stat(drive, "MaxHealth")).to_contain_text("ties Mobility Surger +100 HP")
    expect(component_stat(drive, "MaxHealth")).to_contain_text("1,050 → 1,150")
    action(page, "componentExact").click()
    action(page, "relative").click()
    expect(dpm.locator("[data-gains=off]")).to_contain_text("%")
    action(page, "sort").click()
    expect(action(page, "sort")).to_have_text("Lowest first ↑")
    action(page, "sort").click()
    action(page, "relative").click()

    absorber = component(page, "kineticabsorber")
    analyzer = component(page, "weaknessanalyzer")
    absorber.locator('[data-scene="bounceReload"]').fill("1")
    analyzer.locator('[data-scene="moduleReload"]').fill("1")
    page.locator("#sortStat").select_option("reload")
    expect(component_stat(absorber, "reload")).to_contain_text("Weakness Analyzer")
    expect(component_stat(analyzer, "reload")).to_contain_text("Kinetic Absorber")
    absorber.locator('[data-scene="bounceReload"]').fill("0")
    analyzer.locator('[data-scene="moduleReload"]').fill("0")
    page.locator("#sortStat").select_option("dpm")
    action(page, "componentSettings").click()

    armor = component(page, "microplating")
    armor.locator('[data-scene="incoming"]').fill("1")
    expect(armor.locator(".component-outcome")).to_contain_text("No damage taken")
    expect(component(page, "reactivemodules").locator('[data-scene="incoming"]')).to_have_value("1")
    armor.locator('[data-scene="incoming"]').fill("200")
    if width <= 390:
        summary = page.locator("#live-summary")
        for should_toggle in [False, True, True]:
            if should_toggle:
                summary.locator("summary").click()
            armor.locator('[data-scene="incoming"]').evaluate("e => e.scrollIntoView({block:'center'})")
            bar = summary.bounding_box()
            assert bar["y"] >= -1
            assert armor.locator('[data-scene="incoming"]').bounding_box()["y"] > bar["y"] + bar["height"]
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
    action(page, "componentSettings").click()
    page.locator("#sortColumn").select_option("off")
    expect(injector).not_to_contain_text("potential healing")
    expect(numbers.last).to_have_text("79.2")
    page.locator("#sortColumn").select_option("on")
    expect(injector).to_contain_text("-8.8 HP of potential healing")
    action(page, "componentSettings").click()
    action(component(page, "synchronizer"), "equip", "synchronizer").click()
    slot = page.get_by_role("combobox", name="Preview swaps for")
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
    stats = page.locator(".tank-stat-table")
    expect(stats).not_to_contain_text("Intra-clip reload")
    reverse = stats.get_by_role("button", name=re.compile("Reverse acceleration"))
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
    expect(stats).to_contain_text("Intra-clip reload")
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
    expect(drive.locator(".component-stats thead th")).to_have_count(3)
    if page.evaluate("original.cl") == 40062:
        bulk = component(page, "bulkheads")
        expect(bulk.locator("[data-gains=off]")).to_contain_text("+89.25 HP")
        # Ranks and the active Propagation Drive both increase Bulkheads' contribution.
        expect(bulk.locator("[data-gains=on]")).to_contain_text("+107.31 HP")
    expect(drive.locator(".component-outcome").first).to_contain_text("shots needed · 2 available")
    no_overflow(page)


def check_compare(page):
    tab(page, "tree")
    action(page, "resetRanks").click()
    tab(page, "stats")
    page.locator("#work-slot").select_option("0")
    tab(page, "components")
    action(component(page, "bulkheads"), "equip", "bulkheads").click()
    action(page, "builds").click()
    page.locator("#buildName").fill("Alecto standard")
    action(page, "saveNamed").click()
    references = page.evaluate("state.savedBuilds.map(build=>'saved:'+build.id)")
    draft = page.evaluate("JSON.stringify([state.kits,state.ranks,state.savedBuilds])")

    action(page, "builds").click()
    page.locator("#savedChoice").select_option(references[0][len("saved:"):])
    action(page, "compareSaved").click()
    left = page.get_by_role("combobox", name="Left build")
    right = page.get_by_role("combobox", name="Right build")
    expect(left).to_have_value("current")
    expect(right).to_have_value(references[0])
    left.select_option(references[1])
    cards = page.locator(".compare-card")
    expect(cards.first).to_contain_text("Alecto standard")
    expect(cards.last).to_contain_text("Alecto test")
    expect(cards.last).to_contain_text("High Explosive")
    expect(cards.last).to_contain_text("Bulkheads")
    hp = page.locator('[data-compare-stat="MaxHealth"] td')
    dpm = page.locator('[data-compare-stat="dpm"] td')
    if page.evaluate("original.cl") == 40062:
        assert hp.all_inner_texts() == ["1,150", "1,369.81", "+219.81 HP"]
        assert dpm.all_inner_texts() == ["2,880", "3,456", "+576"]
    expect(page.locator('[data-compare-stat="ttk"]')).to_contain_text("Beyond supply")
    action(page, "compareSwap").click()
    expect(left).to_have_value(references[0])
    expect(right).to_have_value(references[1])
    assert page.evaluate("JSON.stringify([state.kits,state.ranks,state.savedBuilds])") == draft
    page.reload()
    expect(left).to_have_value(references[0])
    expect(right).to_have_value(references[1])
    left.select_option("stock:vtol")
    expect(cards.first).to_contain_text("Ikarus")
    expect(page.locator('[data-compare-stat="burst"] td').nth(1)).to_have_text("—")
    left.select_option("draft:blink")
    expect(cards.first).to_contain_text("Propagation Drive")
    page.get_by_role("button", name="Battle conditions", exact=True).click()
    page.locator("#sc_hp").fill("720")
    page.get_by_role("button", name="Apply settings").click()
    expect(page.locator(".compare-conditions")).to_contain_text("720 HP target")
    expect(page.locator('[data-compare-stat="shots"] td').first).to_have_text("6")
    expect(left).to_have_value("draft:blink")
    assert page.evaluate("JSON.stringify([state.kits,state.ranks,state.savedBuilds])") == draft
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


def check_component_baselines(browser):
    page = browser.new_page()
    page.set_default_timeout(5000)
    page.goto(URL)
    select_tank(page, "blink")
    tab(page, "components")
    action(page, "componentSettings").click()
    action(page, "componentExact").click()
    for item in ["duplicator", "overflowshunt"]:
        action(component(page, item), "equip", item).click()
    component(page, "overflowshunt").locator('[data-scene="energy"]').fill("100")
    drive = component(page, "propagationdrive")
    drive.locator('[data-scene="uses"]').fill("5")
    dpm = component_stat(drive, "dpm")
    expect(dpm.locator("[data-gains=off]")).to_contain_text("2,640 → 2,880")
    expect(dpm.locator("[data-gains=on]")).to_contain_text("3,036 → 3,300")
    expect(drive).to_contain_text("10 → 9 shots")
    expect(drive).not_to_contain_text("In your kit")
    page.locator("#sortColumn").select_option("off")
    expect(drive).to_contain_text("11 → 10 shots")
    page.locator("#sortColumn").select_option("on")
    action(drive, "equip", "propagationdrive").click()
    expect(dpm.locator("[data-gains=on]")).to_contain_text("3,036 → 3,300")
    page.locator("#preview-slot").select_option("2")
    swap = component_stat(component(page, "bulkheads"), "dpm")
    expect(swap.locator("[data-gains=on]")).to_contain_text("3,300 → 3,036")
    assert page.evaluate("kit(T()).ids") == ["duplicator", "overflowshunt", "propagationdrive"]
    action(page, "settings").click()
    action(page, "expert").click()
    page.locator("#nav-compare").click()
    page.locator("#sort").select_option("on")
    expect(page.locator('[data-c=propagationdrive] .num')).to_have_text(["3,036", "3,300", "+264"])
    expect(page.locator('[data-c=bulkheads] .num')).to_have_text(["3,300", "3,036", "-264"])
    page.close()
    print("Passed component, combat and ranking comparisons with equipped parts and zero ranks.")


def check_ram_estimates(browser, width):
    mobile = width == 320
    page = browser.new_page(viewport={"width": width, "height": 800}, has_touch=mobile)
    page.set_default_timeout(5000)
    page.goto(URL)
    select_tank(page, "ram")
    tip = page.locator("#tip")
    estimate = page.locator("#talent-inspector .ram-estimate")

    def show_speed(container, name="Forward speed"):
        speed = container.get_by_role("button", name=re.compile(name))
        speed.evaluate("el=>el.scrollIntoView({block:'center'})")
        if mobile:
            speed.tap()
        else:
            speed.focus()
        expect(tip).to_be_visible()
        expect(speed).to_have_attribute("aria-describedby", "tip")
        expect(tip).to_contain_text("Estimated ram damage")
        rect = tip.bounding_box()
        assert rect["x"] >= 0 and rect["x"] + rect["width"] <= width
        assert rect["y"] >= 0 and rect["y"] + rect["height"] <= 800

    def inspect(node, tier):
        toggle = page.locator(f'[data-work=tier][data-tier="{tier}"]')
        if toggle.get_attribute("aria-expanded") == "false":
            toggle.click()
        action(page, "talent", node).click()
        expect(estimate).to_be_hidden()
        page.locator("#talent-inspector summary").click()

    if mobile:
        page.locator("#live-summary summary").click()
    show_speed(page.locator("#live-summary"))
    expect(tip).to_contain_text("Normal 100")
    expect(tip).to_contain_text("Maul ability 531.38")
    expect(tip.locator(".ram-estimate b")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(tip).to_be_hidden()
    if mobile:
        page.locator("#live-summary summary").click()
    inspect("ram-talent023", 5)
    expect(estimate).to_contain_text("Normal 100 → 102.5 +2.5 (+2.5%)")
    expect(estimate).to_contain_text("Maul ability 531.38 → 542.93 +11.55 (+2.17%)")
    # Unlock Ram Damage without changing top speed, then exercise the actual stepper.
    page.evaluate("""() => {
        setRanks('ram',{'ram-talent002':5,'ram-talent003':5,'ram-talent007':5,
          'ram-talent009':5,'ram-talent011':3,'ram-talent019':2});
        render();
    }""")
    rank(page, "ram-talent023").click()
    expect(estimate).to_contain_text("Normal 102.5 → 105")
    for _ in range(4):
        rank(page, "ram-talent023").click()
    expect(estimate).to_contain_text("Normal 100 → 112.5 +12.5 (+12.5%)")
    expect(estimate).to_contain_text("Maul ability 531.38 → 589.14 +57.76 (+10.87%)")
    action(page, "resetRanks").click()
    inspect("ram-talent015", 3)
    expect(estimate).to_have_count(0)
    page.locator('#talent-inspector [data-scene="road"]').check()
    expect(estimate).to_be_visible()
    expect(estimate).to_contain_text("Normal 100 → 112.36")
    inspect("ram-talent027", 6)
    expect(estimate).to_have_count(0)
    no_overflow(page)

    tab(page, "components")
    part = component(page, "frictioncapacitor")
    show_speed(part)
    expect(tip).to_contain_text("Normal 100 → 110.25")
    part.locator('[data-scene="landed"]').check()
    show_speed(part)
    expect(tip).to_contain_text("Normal 100 → 156.25")
    tab(page, "stats")
    page.locator("#work-slot").select_option("1")
    page.locator("#work-shell").select_option("unstable")
    show_speed(page.locator(".tank-stat-table"))
    expect(tip).to_contain_text("Normal 100 → 42.25 -57.75 (-57.75%)")
    tab(page, "compare")
    page.locator("#compare-right").select_option("stock:blink")
    show_speed(page.locator(".compare-table"))
    expect(tip).to_contain_text("Maul ability (left)")
    page.locator("#compare-left").select_option("stock:sonar")
    show_speed(page.locator(".compare-table"))
    expect(tip).not_to_contain_text("Maul")
    no_overflow(page)

    # Equipped parts alone enable the same comparison as allocated points.
    tab(page, "stats")
    page.locator("#work-slot").select_option("0")
    tab(page, "components")
    part.locator('[data-scene="landed"]').uncheck()
    action(page, "componentSettings").click()
    basis = page.locator("#sortColumn")
    expect(basis).to_have_count(0)
    for item, trigger in [("driftsparker", "drift"), ("extendedgearing", "throttle")]:
        card = component(page, item)
        card.locator(f'[data-scene="{trigger}"]').check()
        action(card, "equip", item).click()
    expect(basis).to_have_value("on")
    speed = component_stat(part, "MaxSpeed")
    expect(speed.locator("[data-gains=off]")).to_have_text("+2 km/h")
    expect(speed.locator("[data-gains=on]")).to_have_text("+2.6 km/h")
    basis.select_option("off")
    show_speed(part)
    expect(tip).to_contain_text("No tech")
    expect(tip).to_contain_text("Normal 100 → 110.25")
    basis.select_option("on")
    # A third part previews the exact same change before and after equipping it.
    for equipped in [False, True]:
        if equipped:
            action(part, "equip", "frictioncapacitor").click()
        show_speed(part)
        expect(tip).to_contain_text("Normal 169 → 186.32 +17.32 (+10.25%)")
        expect(tip).to_contain_text("Maul ability 545.27 → 548.53")
    equipment = page.locator(".equipment")
    show_speed(equipment, "Equipped")
    expect(tip).to_contain_text("40 → 54.6 km/h")
    expect(tip).to_contain_text("Normal 100 → 186.32")
    expect(tip).to_contain_text("Maul ability 531.38 → 548.53")
    if mobile:
        page.locator("#live-summary summary").click()
    show_speed(page.locator("#live-summary"))
    expect(tip).to_contain_text("Normal 100 → 186.32")
    if mobile:
        page.locator("#live-summary summary").click()
    drift = component(page, "driftsparker").locator('[data-scene="drift"]')
    drift.uncheck()
    show_speed(equipment, "Equipped")
    expect(tip).to_contain_text("Inactive boosts from Drift Sparker")
    expect(tip).to_contain_text("Normal 100 → 145.81")
    drift.check()
    action(component(page, "bulkheads"), "equip", "bulkheads").click()
    page.get_by_role("dialog").get_by_label(re.compile("Friction Capacitor")).check()
    expect(page.locator("#swap-preview")).to_contain_text("Normal 186.32 → 169")
    page.get_by_role("button", name="Cancel").click()
    # With both kinds of upgrades, the baseline includes the other two slots and all ranks.
    page.evaluate("""() => {
        setRanks('ram',{'ram-talent002':5,'ram-talent003':5,'ram-talent006':5,
          'ram-talent009':5,'ram-talent011':3,'ram-talent019':2,'ram-talent023':5});
        render();
    }""")
    basis.select_option("off")
    show_speed(part)
    expect(tip).to_contain_text("Normal 100 → 110.25")
    basis.select_option("on")
    show_speed(part)
    expect(tip).to_contain_text("With tech")
    expect(tip).to_contain_text("Normal 224.85 → 246")
    show_speed(equipment, "Equipped")
    expect(tip).to_contain_text("Normal 100 → 246")
    expect(tip).to_contain_text("Maul ability 531.38 → 614.51")
    assert page.evaluate("totalRanks(tree(T()))") == 30
    no_overflow(page)
    page.close()
    print(f"Passed ram damage tooltips and upgrade previews at {width}px")


def check_game_build_codes(browser):
    sample = (Path(__file__).parent / "fixtures" / "tricera.tyr").read_text().strip()
    page = browser.new_page(viewport={"width": 320, "height": 850})
    page.add_init_script("""Object.defineProperty(navigator,'clipboard',{value:{
      readText: async () => window.testGameCode,
      writeText: async code => { window.copiedGameCode=code; }
    }});""")
    page.goto(URL)
    page.evaluate("code => window.testGameCode=code", sample)
    action(page, "gameImport").click()
    page.locator("#game-import-code").fill("TYR01_bad")
    action(page, "gamePreview").click()
    expect(page.locator("#game-code-status")).to_contain_text("incomplete")
    assert page.evaluate("state.savedBuilds.length") == 0
    action(page, "gamePaste").click()
    preview = page.locator(".game-build-preview")
    expect(preview).to_contain_text("Tricera · 30 talent points · Keystone")
    expect(preview).to_contain_text("Slow Mana+ Spot-")
    expect(preview).to_contain_text("Overflow Shunt")
    no_overflow(page)

    action(page, "gameSave").click()
    expect(page.get_by_role("heading", name="Select a tank")).to_be_visible()
    action(page, "builds").click()
    action(page, "loadNamed").click()
    expect(page.get_by_role("heading", name="Tricera", exact=True)).to_be_visible()
    assert page.evaluate("kit(T()).ammo") == ["standard", "unstable", "momentum"]
    assert page.evaluate("tree(T())['sentinel-talent027']") == 1
    page.reload()
    action(page, "builds").click()
    action(page, "gameExportSaved").click()
    expect(page.locator("#game-export-code")).to_have_value(sample)
    action(page, "gameCopy").click()
    expect(page.locator("#game-code-status")).to_have_text("Game code copied.")
    assert page.evaluate("window.copiedGameCode") == sample
    page.get_by_role("button", name="Close", exact=True).click()

    action(page, "builds").click()
    page.locator("#buildName").fill("Renamed Tricera")
    action(page, "gameExportDraft").click()
    expect(page.locator("#game-export-code")).to_be_visible()
    assert page.evaluate("async () => (await decodeGameCode(el('game-export-code').value)).name") == "Renamed Tricera"
    page.get_by_role("button", name="Close", exact=True).click()
    action(page, "builds").click()
    action(page, "gameImport").click()
    page.locator("#game-import-code").fill(sample)
    action(page, "gamePreview").click()
    expect(preview).to_contain_text("replaces your current Tricera draft")
    action(page, "gameLoad").click()
    expect(page.get_by_role("heading", name="Tricera", exact=True)).to_be_visible()
    assert page.evaluate("state.savedBuilds.length") == 2
    page.close()
    print("Passed game-code import, preview, save, load and clipboard export.")


def main():
    os.chdir(tempfile.gettempdir())
    with sync_playwright() as pw, pw.chromium.launch() as browser:
        check_game_build_codes(browser)
        check_component_baselines(browser)
        for width in [320, 390, 1440]:
            if width != 390:
                check_ram_estimates(browser, width)
            page = browser.new_page(viewport={"width": width, "height": 850})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(5000)
            page.goto(URL)
            check_components(page, width)
            check_match(page)
            check_loadout(page)
            check_compare(page)
            check_prerequisites(page)
            check_missing_values(page)
            assert not errors, errors
            page.close()
            print(f"Passed workshop interactions at {width}px")


if __name__ == "__main__":
    main()
