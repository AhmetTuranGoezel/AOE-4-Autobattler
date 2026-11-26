"""Apply the Raiders of the North roster / 17.0 balance to the curated battler.

Run with local copies of https://data.aoe4world.com/{units,technologies}/all.json
(units first). Never fetch game data in the browser.
"""
import json
import sys
from pathlib import Path

from generate_unit_index import main as rebuild_index

ROOT = Path(__file__).resolve().parent.parent
CIV = {"sco": "Scots", "vik": "Vikings", "sen": "Sengoku Daimyo", "ja": "Japanese"}
ROSTERS = {
    "sco": "border-reiver cateran gallowglass highland-archer pikeman tacksman scout highland-cattle kirkman galley hulk carrack",
    "vik": "berserker bondi hirdman jylland-knight shield-maiden sk-ne-crossbowmen drakkar longship warship fishing-knarr volur scout",
    "sen": "ozutsu",
}
COMMON = {
    "Horseman": "horseman", "Knight/Lancer": "knight", "Archer": "archer",
    "Spearman": "spearman", "MAA": "man-at-arms", "Crossbow": "crossbowman",
    "Handcannoneer": "handcannoneer", "Culverin": "culverin",
}
BONUSES = {
    "archer ship": "Archer Ship", "naval fireship": "Demolition Ship",
    "war elephant": "Elephant", "worker elephant": "Worker Elephant",
    "cavalry archer": "Ranged Cavalry", "infantry light": "Light Infantry",
}


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def make_unit(rows, civ, template, technologies):
    first = rows[0]
    classes = first["classes"]
    display = " ".join(first["displayClasses"]).lower()
    armed = bool(first.get("weapons"))
    tags = [tag for tag in ("Infantry", "Cavalry", "Heavy", "Gunpowder", "Ship", "Worker")
            if tag.lower() in classes or tag.lower() in display.split()]
    if not armed:
        tags.append("Support" if "monk" in classes or "religious" in display else "Civilian")
    elif "ship" not in classes:
        style = "Melee" if first["weapons"][0]["type"] == "melee" else "Ranged"
        tags.append(style)
        if style == "Melee" and "Infantry" in tags:
            tags.append("Melee Infantry")
            if "light" in display:
                tags.append("Light Infantry")
    for source, tag in [("archer_ship", "Archer Ship"), ("springald_ship", "Springald Ship")]:
        if source in classes:
            tags.append(tag)
    weapon = first["weapons"][0] if armed else {}
    profile = dict(type=weapon.get("type", "none"), name=weapon.get("name", "No attack"),
                   range=weapon.get("range", {}).get("max", 0),
                   attackSpeed=weapon.get("speed", 1), ages={})
    if weapon.get("burst", {}).get("count", 1) > 1:
        profile["projectiles"] = weapon["burst"]["count"]
    source_rows = {x["age"]: x for x in rows}
    start = 3 if first["baseId"] == "border-reiver" else first["age"]
    row = first
    for age in range(start, 5):
        row = source_rows.get(age, first if age < first["age"] else row)
        w = row["weapons"][0] if armed else {}
        armor = {a["type"]: a["value"] for a in row.get("armor", [])}
        bonus = {}
        for m in w.get("modifiers", []):
            for target in m["target"].get("class", []):
                if m["value"]:
                    key = " ".join(target)
                    bonus[BONUSES.get(key, key.title())] = m["value"]
        stats = dict(hp=row["hitpoints"], meleeArmor=armor.get("melee", 0),
                     rangedArmor=armor.get("ranged", 0), attack=w.get("damage", 0), bonus=bonus)
        charge = next((x for x in row["weapons"] if x["id"] == "lance" and x != w), None)
        if charge:
            stats["chargeDamage"] = charge["damage"] - w["damage"]
        profile["ages"][str(age)] = stats
    generic = {}
    for item in template.get("upgrades", []):
        if item.get("civs") or item["name"] not in technologies:
            continue
        if item["category"] in ("attack", "hitpoints", "armor", "attackSpeed", "range"):
            generic[item["name"], item["category"]] = item
    return dict(civs=[CIV[civ]], costs={k: first["costs"][k] for k in
                ("food", "wood", "gold", "stone") if first["costs"].get(k)},
                trainingTime=first["costs"]["time"], population=first["costs"]["popcap"],
                speed=first["movement"]["speed"], tags=tags, weapons={"primary": profile},
                upgrades=list(generic.values()))


def update(units, source, techs):
    for code, ids in ROSTERS.items():
        available = {u["baseId"] for u in source if code in u["civs"]}
        technologies = {t["name"] for t in techs if code in t["civs"]}
        if code == "vik":
            # Smithy and Pasture and Loom automatically research the blacksmith lines.
            technologies.update({"Bloomery", "Decarbonization", "Damascus Steel", "Steeled Arrow",
                                 "Balanced Projectiles", "Platecutter Point", "Fitted Leatherwork",
                                 "Insulated Helm", "Master Smiths", "Iron Undermesh", "Wedge Rivets", "Angled Surfaces"})
        for name, u in units.items():
            if code not in ("sco", "vik"):
                continue
            if "Common" in u["civs"] and COMMON.get(name, name.lower().replace(" ", "-")) not in available:
                if CIV[code] not in u.setdefault("exceptCivs", []):
                    u["exceptCivs"].append(CIV[code])
        for uid in ids.split():
            rows = sorted((u for u in source if u["baseId"] == uid and code in u["civs"]
                           and u.get("hitpoints") and not (uid == "sk-ne-crossbowmen" and u["age"] < 3)),
                          key=lambda u: u["age"])
            first = rows[0]
            name = first["name"].removeprefix("Early ")
            template = ("Handcannoneer" if "gunpowder" in first["classes"] else
                        "Crossbow" if uid == "sk-ne-crossbowmen" else
                        "Archer" if "ranged" in first["classes"] else
                        "Knight/Lancer" if "cavalry" in first["classes"] else "Spearman")
            if not first["weapons"] or "ship" in first["classes"]:
                template = ""
            units[name] = make_unit(rows, code, units.get(template, {}), technologies)
    units["Ozutsu"]["civs"].append("Japanese")
    units["Ozutsu"]["minAgeByCiv"] = {"Japanese": 4}
    if "Scots" not in units["Culverin"]["civs"]:
        units["Culverin"]["civs"].append("Scots")
    for name in ("Gallowglass", "Bondi", "Pikeman"):
        units[name]["effects"] = dict(units["Spearman"]["effects"])
    units["Gallowglass"]["effects"].update(units["Landsknecht"]["effects"])
    units["Cateran"]["torchBonus"] = 4
    units["Border Reiver"]["usesBuildingTorch"] = True
    for u in units.values():
        if "Cavalry" in u["tags"] and "Ranged" in u["tags"] and "Ranged Cavalry" not in u["tags"]:
            u["tags"].append("Ranged Cavalry")

    def add(names, civ, name, category, age, description, aura=False, reference=False):
        for n in names.split("|"):
            entries = units[n].setdefault("auras" if aura else "upgrades", [])
            entry = dict(name=name, category=category, civs=[civ], minAge=age, description=description)
            if reference:
                entry["displayOnly"] = True
            prior = next((e for e in entries if e["name"] == name and e.get("civs") == [civ]
                          and e["category"] == category), None)
            if prior:
                prior.update(entry)
            else:
                entries.append(entry)

    infantry = "Pikeman|Cateran|Gallowglass|MAA"
    add(infantry, "Scots", "Clan Traditions", "attack", 3, "+15% melee and torch damage")
    add(infantry, "Scots", "King's Blessing", "attackSpeed", 2, "+15% barracks attack speed", True)
    add(infantry+"|Highland Archer|Tacksman|Crossbow", "Scots", "Lion's Duty", "armor", 2,
        "+1 melee and ranged armor near defensive buildings", True)
    add("Cateran|Gallowglass|Highland Archer|Tacksman", "Scots", "Fear-Taic", "attack", 4,
        "+1 damage near another Tacksman", True)
    add("Tacksman|Border Reiver|Culverin|Ribauldequin", "Scots", "Feuds Aside", "attackSpeed", 4, "+20% attack speed")
    add("Tacksman|Border Reiver", "Scots", "Snaphance Locks", "attack", 4, "+5 vs melee infantry")
    add("Cateran", "Scots", "Basket-hilted Broadswords", "attackSpeed", 4, "+25% attack speed and +2 melee armor")
    add("MAA", "Scots", "Lochaber Axes", "attack", 3, "+3 damage and +4 vs cavalry; enables bracing")
    add("Galley", "Scots", "Birlinn Crews", "attackSpeed", 2, "+20% attack speed")
    add("Bondi|Berserker|Hirdman", "Vikings", "Leikr Training", "attack", 4, "+15% melee and torch damage, +20% HP and +0.3 range")
    add("Hirdman", "Vikings", "Ulfberht Swords", "attack", 3, "+5 damage")
    add("Shield Maiden", "Vikings", "Allied Buildings", "attack", 2, "+2 damage near allied buildings", True)
    add("Longship", "Vikings", "Extra Oars", "attack", 2, "+1 damage per arrow")
    add("Drakkar", "Vikings", "Snaerisspjot", "attack", 3, "+2 damage and +1 range")
    add("Longship|Drakkar|Warship", "Vikings", "Ship Barding", "armor", 4, "+25% HP and +1 ranged armor")
    add("Longship|Drakkar|Warship", "Vikings", "Reinforced Keel", "armor", 3, "+25% HP and +1 ranged armor")
    add("Bondi|Berserker|Hirdman|Shield Maiden|Jylland Knight|Sk\u00e5ne Crossbowmen|Archer|Horseman|Handcannoneer|Scout",
        "Vikings", "Hamingja", "armor", 2, "+1 melee and ranged armor near a Sacred Grove", True)
    add(infantry+"|Highland Archer|Tacksman|Crossbow|Horseman|Knight/Lancer|Ghillie|Border Reiver|Kirkman",
        "Scots", "Saint's Relic", "hitpoints", 2, "In range of the relic: regenerate HP each second according to age", True)
    ottoman_land = [name for name, unit in units.items()
                    if ("Ottomans" in unit["civs"] or
                        ("Common" in unit["civs"] and "Ottomans" not in unit.get("exceptCivs", [])))
                    and not {"Siege", "Ship"}.intersection(unit["tags"])]
    add("|".join(ottoman_land), "Ottomans", "Field Work", "hitpoints", 1,
        "Within an Imam's healing aura: 0.5 / 0.8 / 2 / 3 HP per second by age", True)
    for names, civ, label, cat, age, note in [
        ("Bondi", "Vikings", "Bondi Shield Wall", "hitpoints", 1, "Nearby Bondi temporarily gain health; formation is not simulated."),
        ("Berserker", "Vikings", "Berserkergang", "attack", 1, "Below 25% health, the individual Berserker heals and gains damage. Not simulated."),
        ("Berserker", "Vikings", "Hamrammr", "hitpoints", 2, "Berserkergang activates at 50% HP and heals 50% more. Not simulated."),
        ("Archer", "Vikings", "Hagl Brodda", "attack", 3, "Two weaker arrows land near the target; random impacts are not simulated."),
        (infantry+"|Highland Archer|Crossbow|Tacksman", "Scots", "Highland Ambush", "attack", 1,
         "Forest ambush bonus. Forest position and timing are not simulated."),
        ("Ghillie", "Scots", "Ghillie Stealth", "ability", 1, "Can conceal itself until revealed or engaged; detection is not simulated."),
    ]:
        add(names, civ, label, cat, age, note, reference=True)

    def ages(name):
        return units[name]["weapons"]["primary"]["ages"]
    for name, hp in [("Battering Ram", 410), ("Cheirosiphon", 330)]:
        for v in ages(name).values():
            v["hp"] = hp
    for i, age in enumerate(("2", "3", "4")):
        ages("Iron Pagoda")[age].update(hp=[210,255,295][i], attack=[17,21,24][i])
        bed = ages("Bed Crossbow")[age]
        bed.update(hp=[90,95,115][i], attack=[10,11,14][i], meleeArmor=i)
        bed["bonus"]["Melee Infantry"] = [6,6,7][i]
    units["Iron Pagoda"]["effects"] = {"aoeFalloff": {
        "name": "Pagoda Splash", "description": "Splash fades to 20% at the far edge.",
        "unitsHit": 2, "farMultiplier": 0.2}}
    ages("Varangian Guard")["2"]["hp"] = 115
    for age, bonus in [("3", 10), ("4", 12)]:
        ages("Jannisary")[age]["bonus"]["Cavalry"] = bonus
    units["Sipahi"]["weapons"]["primary"]["range"] = 0.6
    units["Landsknecht"]["costs"]["food"] = 50
    units["Gilded Landsknecht"]["costs"]["food"] = 100
    units["Black Rider"]["trainingTime"] = 30
    if "Heavy" not in units["Condottiero"]["tags"]:
        units["Condottiero"]["tags"].append("Heavy")
    for u in units.values():
        u["upgrades"] = [x for x in u.get("upgrades", []) if not
                         (x["name"] == "Khan and Torguuds" and x["category"] == "attackSpeed")]
        for t in u["upgrades"]:
            if t["name"] == "Khan and Torguuds" and t["category"] == "hitpoints":
                t["description"] = "+25 HP, -15% stone cost"


if __name__ == "__main__":
    path = ROOT / "units_restructured.json"
    units = read(path)
    update(units, read(sys.argv[1])["data"], read(sys.argv[2])["data"])
    path.write_text(json.dumps(units, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    rebuild_index()
