"""Normalize a pinned checkout of StokeGames/GameData for the Tyr companion."""
import argparse
import base64
import copy
import hashlib
import json
import math
import re
import subprocess
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
DATA = APP / "data"

# These five conversion rates are published in talent notes, independently of rank bonuses.
ENERGY_NOTES = {
    "dealt": "Dealing damage generates {}% of the damage value as energy",
    "taken": "Taking damage generates {}% of the damage taken as Energy",
    "blocked": "Bouncing shots generates {}% of the blocked value as energy by default",
    "spotAssist": "Spotting assists happen when an ally damages an enemy you spotted. Spotting assists generate {}% of the assist value as energy by default.",
    "trackAssist": "Tracking assists happen when an ally damages an enemy whose track you broke. Tracking assists generate {}% of the assist value as energy by default.",
}


def energy_note(note):
    for channel, template in ENERGY_NOTES.items():
        prefix, suffix = template.split("{}")
        match = re.fullmatch(re.escape(prefix) + r"(\d+(?:\.\d+)?)" + re.escape(suffix), note or "")
        if match:
            return channel, float(match[1]) / 100, template
    return None


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def keyed(rows):
    entries = {row["id"]: row for row in rows}
    if len(entries) != len(rows) or any(not re.fullmatch(r"[a-zA-Z0-9_-]+", k) or k in {"constructor", "prototype", "__proto__"} for k in entries):
        raise ValueError("Invalid or duplicate source ID")
    return entries


def signature(record, effects, scalar_paths=()):
    """Only mapped numeric inputs may vary within a reviewed effect contract."""
    definitions = [copy.deepcopy(effects[key]) for key in record["effectIds"]]
    for effect in definitions:
        for i, mod in enumerate(effect["modifiers"]):
            if [effect["id"], i] in scalar_paths:
                mod["scalableFloatValue"] = "#"
                mod["magnitude"] = re.sub(r"(ScalableFloatMagnitude=\(Value=)[-\d.]+", r"\1#", mod["magnitude"])
    template = record["descriptionTemplate"]
    if record["id"] in {"propagationdrive", "duplicator", "repairmechanism", "synchronizer", "vulnbreaker"}:
        template = re.sub(r"<bold>[\d.]+", "<bold>#", template)
    supplement = record.get("supplementalDescription")
    rate = energy_note(supplement)
    return digest([record["eventTags"], record["effectBindings"], definitions, template, rate[2] if rate else supplement])


def magnitude(binding, point, effects):
    if "scalar" in binding:
        key, i = binding["scalar"]
        return effects[key]["modifiers"][i]["scalableFloatValue"]
    if "constant" in binding:
        return binding["constant"]
    return point * binding.get("scale", 1) + binding.get("offset", 0)


def rules_for(spec, point, effects):
    return [dict(stat=r["stat"], op=r["op"], driver=r["driver"],
                 value=None if r.get("rank") else magnitude(r, point, effects)) for r in spec]


def numbers(pattern, text):
    match = re.search(pattern, text)
    if not match:
        raise ValueError("Unrecognized source description: " + text)
    return [float(x) for x in match.groups()]


def normalize(raw, contracts):
    if raw["metadata"]["schemaVersion"] != 1:
        raise ValueError("Unrecognized runtime schema version")
    effects, talents, trees = (keyed(raw[k]) for k in ("effects", "talents", "talentTrees"))
    rates = {}
    for talent in talents.values():
        rate = energy_note(talent.get("supplementalDescription"))
        if rate and rates.setdefault(rate[0], rate[1]) != rate[1]:
            raise ValueError("Conflicting base energy rates for " + rate[0])
    warnings, tanks, components, ammo = [], [], [], []
    for c in raw["components"]:
        spec = contracts["components"].get(c["id"], {})
        if not spec:
            for reviewed in contracts["components"].values():
                paths = [r["scalar"] for r in reviewed["rules"] if "scalar" in r]
                if signature(c, effects, paths) == reviewed["signature"]:
                    spec = reviewed
                    break
        paths = [r["scalar"] for r in spec.get("rules", []) if "scalar" in r]
        if signature(c, effects, paths) != spec.get("signature"):
            warnings.append("Component " + c["id"])
            continue
        p, = c["pointValues"]
        values = {"LevelValue": p, "LevelValueAbs": abs(p), "LevelValuePercent": p*100,
                  "LevelValuePercentMultiplyIncrease": (p-1)*100, "LevelValuePercentMultiplyDecrease": (1-p)*100}
        desc = re.sub(r"\{(\w+)\}", lambda m: f"{values[m[1]]:.5g}" + ("%" if "Percent" in m[1] else ""), c["descriptionTemplate"])
        components.append(dict(id=c["id"], gameTag=c["key"], name=c["name"].title(), description=re.sub("<[^>]+>", "", desc),
                               category=c["category"], native=c["nativeVehicles"], rules=rules_for(spec["rules"], p, effects)))
    for v in raw["vehicles"]:
        if not v["selectable"]:
            continue
        tree = []
        for node in trees[v["loadout"]["talentTreeId"]]["nodes"]:
            n = talents[node["talentId"]]
            sig = signature(n, effects)
            spec = contracts["talents"].get(sig)
            if spec is None:
                warnings.append("Talent " + n["id"])
                continue
            cap = node["maxPoints"]
            ranks = n["pointValues"][:cap]
            if not ranks and all(not r.get("rank") for r in spec):
                ranks = [0] * cap
            if len(ranks) != cap or not ranks:
                raise ValueError("Invalid rank data: " + n["id"])
            tree.append(dict(id=n["id"], gameTag=n["key"], name=n["name"], description=n["descriptionTemplate"], ranks=ranks,
                             tier=node["tier"], row=node["row"], keystone=node["isKeystone"],
                             requires=node["prerequisiteIds"], rules=rules_for(spec, None, effects)))
        ability = v["ability"]
        mechanics = {}
        if v["id"] == "canopener":
            bonus, = numbers(r"increases damage and penetration by ([\d.]+)%", ability["description"])
            mechanics["siegeFactor"] = 1 + bonus/100
        if v["id"] == "healer":
            heal, self_heal = numbers(r"for ([\d.]+)% .*?for ([\d.]+)%", ability["description"])
            mechanics.update(healFactor=heal/100, selfHealFactor=self_heal/100)
        tanks.append(dict(id=v["id"], gameTag=v["key"], treeVersion=trees[v["loadout"]["talentTreeId"]]["version"],
                          name=v["name"], group=v["classLabel"], stats=v["stats"], tree=tree,
                          image=v["id"], ability=ability["name"], about=ability["description"], mechanics=mechanics))
    for a in raw["ammo"]:
        if not a["selectable"]:
            continue
        desc, mod = a["description"], dict(a["modifiers"])
        if not set(mod) <= {"damage","penetration","reload","dispersion","detection","velocity","maxSpeed","reverseSpeed","strafeSpeed"} or contracts["ammo"].get(a["id"]) != re.sub(r"[\d.]+(?=\d|\b)", "#", desc):
            warnings.append("Ammunition " + a["id"])
        if a["id"] == "momentum":
            mod["fixedVelocity"], = numbers(r"fixed ([\d.]+) m/s", desc)
            mod["rangeThreshold"], = numbers(r"after traveling ([\d.]+) meters", desc)
        if a["id"] == "highexplosive":
            mod["fixedPenetration"], = numbers(r"fixed ([\d.]+)mm", desc)
        ammo.append(dict(id=a["id"], gameTag=a["key"], name=a["displayName"], description=desc, secondary=a["canLoadSecondary"], mod=mod))
    if warnings:
        raise ValueError("Mechanics need review: " + ", ".join(sorted(set(warnings))))
    catalog = dict(tanks=tanks, components=components, ammo=ammo, cl=raw["metadata"]["sourceChangelist"], energyRates=rates)
    validate(catalog)
    return catalog


def validate(catalog):
    def game_tags(records, prefix):
        tags = [record["gameTag"].lower() for record in records]
        pattern = re.escape(prefix.lower()) + r"(?:[a-z0-9_]+\.)*[a-z0-9_]+"
        if len(set(tags)) != len(tags) or any(not re.fullmatch(pattern, tag) for tag in tags):
            raise ValueError("Invalid or duplicate game tag under " + prefix)

    if set(catalog.get("energyRates", {})) != set(ENERGY_NOTES) or not all(math.isfinite(r) and 0 <= r <= 1 for r in catalog["energyRates"].values()):
        raise ValueError("Missing or invalid base energy conversions in the game data")
    for group in ("tanks","components","ammo"):
        if not keyed(catalog[group]):
            raise ValueError("Empty " + group)
    game_tags(catalog["tanks"], "Gameplay.Vehicle.")
    game_tags(catalog["components"], "Gameplay.Components.")
    game_tags(catalog["ammo"], "Gameplay.Ammunition.Type.")
    if "standard" not in keyed(catalog["ammo"]):
        raise ValueError("Missing standard ammunition")
    for t in catalog["tanks"]:
        stats = t["stats"]
        for key in ("ClipSize","MaxHealth","ShellDamage","ReloadTime","IntraClipReloadTime","ShellPenetration","MaxSpeed","MaxReverseSpeed","AccelerationTime","CamoPercentage"):
            if not math.isfinite(stats[key]) or stats[key] < 0:
                raise ValueError(f"Invalid {t['id']} {key}")
        if int(stats["ClipSize"]) != stats["ClipSize"] or not 1 <= stats["ClipSize"] <= 100 or stats["ReloadTime"] <= 0 or stats["MaxHealth"] <= 0:
            raise ValueError("Invalid firing cycle for " + t["id"])
        nodes = keyed(t["tree"])
        game_tags(t["tree"], "Gameplay.TalentTree.")
        if type(t["treeVersion"]) is not int or not 0 <= t["treeVersion"] <= 2**31 - 1:
            raise ValueError("Invalid talent tree version for " + t["id"])
        for n in nodes.values():
            if not all(math.isfinite(x) for x in n["ranks"]) or any(p not in nodes for p in n["requires"]):
                raise ValueError("Invalid prerequisites or ranks for " + n["id"])
        def visit(key, path):
            if key in path:
                raise ValueError("Circular talent prerequisite: " + key)
            for dep in nodes[key]["requires"]:
                visit(dep, path | {key})
        for key in nodes:
            visit(key, set())


def changes(previous, current):
    def records(db):
        return {**{k:keyed(db.get(k, [])) for k in ("tanks","components","ammo")},
                "talents":keyed([n for t in db.get("tanks",[]) for n in t["tree"]]),
                "energyRates":{k:{"name":k,"rate":v} for k,v in db.get("energyRates",{}).items()}}
    old, new = records(previous), records(current)
    return {k: {action: sorted(ids) for action, ids in [
        ("added", b.keys()-a.keys()), ("removed", a.keys()-b.keys()),
        ("renamed", [i for i in a.keys() & b.keys() if a[i]["name"] != b[i]["name"]]),
        ("modified", [i for i in a.keys() & b.keys() if a[i] != b[i]])]} for k,b in new.items() for a in [old[k]]}


def update(upstream, out):
    raw = read(upstream/"generated/runtime.json")
    manifest = read(upstream/"generated/asset-manifest.json")
    if manifest["sourceChangelist"] != raw["metadata"]["sourceChangelist"]:
        raise ValueError("Runtime and artwork manifest versions differ")
    if (upstream/"LICENSE").read_text(encoding="utf8") != (DATA/"LICENSE").read_text(encoding="utf8"):
        raise ValueError("Upstream license changed and needs review")
    revision = subprocess.check_output(["git","-C",str(upstream),"rev-parse","HEAD"],text=True).strip()
    old_status = read(DATA/"status.json") if (DATA/"status.json").exists() else {}
    old = read(DATA/"catalog.json") if (DATA/"catalog.json").exists() else {}
    catalog = normalize(raw, read(DATA/"mechanics.json"))
    if old and catalog["cl"] < old["cl"]:
        raise ValueError("Upstream changelist moved backwards")
    out.mkdir(parents=True,exist_ok=True)
    write(out/"catalog.json", catalog)
    pictures = read(DATA/"pictures.json")
    for collection, folder, manifest_key, suffix in (("tanks","vehicles","vehicleImageIds",""),
                                                     ("components","components","componentIconIds","-c")):
        for item in catalog[collection]:
            key = item["id"]
            if key + suffix in pictures or key not in manifest[manifest_key]:
                continue
            relative = f"assets/images/{folder}/{key}.png"
            local = upstream/relative
            image = local.read_bytes() if local.is_file() else b""
            if not image.startswith(b"\x89PNG\r\n\x1a\n"):
                url = f"https://media.githubusercontent.com/media/StokeGames/GameData/{revision}/{relative}"
                with urllib.request.urlopen(url,timeout=45) as response:
                    image = response.read()
            if not image.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError("Missing PNG in the official snapshot: " + relative)
            pictures[key+suffix] = "data:image/png;base64," + base64.b64encode(image).decode("ascii")
    (out/"pictures.json").write_text(json.dumps(pictures,separators=(",",":")),encoding="utf8")
    if revision == old_status.get("revision") and catalog == old:
        write(out/"status.json",dict(old_status,warning=None))
    else:
        write(out/"status.json",dict(revision=revision,cl=catalog["cl"],snapshot=raw["metadata"]["generatedAt"],
              updated=datetime.now(timezone.utc).isoformat(),warning=None,changes=changes(old,catalog)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("upstream", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    update(args.upstream,args.out)

