"""Normalize exported game evidence and audit it against the inspection model.

Unknown inheritance/precedence is retained as unknown. Inspector-derived geometry
layers and recovered script formulas are explicitly secondary, never primary HP.
"""
import argparse
from collections import defaultdict
import copy
import hashlib
import json
from pathlib import Path
import re
from arc_registry import ARCS, WITHOUT_MODELS

APP = Path(__file__).resolve().parents[1]
CACHE = APP / ".cache/upstream"
SOURCES = CACHE / "Stats/Sources/PioneerGame"
DATA = APP / "data"
COMMIT = "21d92d55cba888658b4751547029cc4947f60733"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=True) + "\n", encoding="utf-8", newline="\n")


def query_matches(query, tags):
    """Decode UE FGameplayTagQuery token streams, including nested ANY/ALL/NONE."""
    stream = query.get("QueryTokenStream", [])
    if not stream:
        return None
    dictionary = [x["TagName"].casefold() for x in query["TagDictionary"]]
    tags = [t.casefold() for t in tags]
    index = 2

    def expression():
        nonlocal index
        op, count = stream[index:index + 2]
        index += 2
        if op in (1, 2, 3):
            names = [dictionary[i] for i in stream[index:index + count]]
            index += count
            values = [any(t == name or t.startswith(name + ".") for t in tags) for name in names]
        elif op in (4, 5, 6):
            values = [expression() for _ in range(count)]
        else:
            raise ValueError(f"Unknown gameplay query opcode {op}")
        return any(values) if op in (1, 4) else all(values) if op in (2, 5) else not any(values)

    result = expression()
    if index != len(stream):
        raise ValueError("Unconsumed gameplay query tokens")
    return result


def primary(path, prop, status="extracted"):
    return {"file": "Stats/Sources/PioneerGame/" + path, "property": prop,
            "commit": COMMIT, "gameVersion": "2.4.0 Steam / CL1438640 (archive label)", "status": status}


def retain_evidence():
    paths = {"README.md", "Stats/README.md", "Stats/ARC/Damage_Model.md"}
    paths.update(entry["documentation"] for entry in WITHOUT_MODELS)
    for arc in ARCS:
        path = DATA / f"{arc.lower()}.json"
        if path.exists():
            paths.add(f"Stats/ARC/{arc}.md")
    def visit(value):
        if isinstance(value, dict):
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
        elif isinstance(value, str):
            candidate = "Stats/Sources/PioneerGame/" + value if value.startswith("Content/Pioneer/") else value
            if candidate.startswith(("Stats/Sources/", "Stats/Weapons/")) and candidate.endswith((".json", ".md")):
                paths.add(candidate)
    for path in [*DATA.glob("*.json")]:
        if path.name not in ("upstream-lock.json", "catalog.json"):
            visit(read(path))
    lock = {entry["path"]: entry for entry in read(DATA / "upstream-lock.json")["files"]}
    retained, missing = [], []
    for path in sorted(paths):
        source = CACHE / path
        if path not in lock or not source.exists():
            missing.append(path)
            continue
        raw = source.read_bytes()
        digest = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
        if digest != lock[path]["gitBlob"]:
            raise ValueError(f"Pinned source changed locally: {path}")
        target = DATA / "evidence" / path
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(raw)
        retained.append({"path": path, "gitBlob": digest, "bytes": len(raw)})
    write(DATA / "evidence/index.json", {"commit": COMMIT, "retained": retained, "unpublishedReferences": missing})


def part_name(arc, ident):
    if arc == "Bastion" and ident == "Weakpoint_02":
        return "Rear canister"
    if ident == "Core":
        return "Core"
    common = {"Body_01": "Main frame", "Frame_01": "Main frame", "Core_01": "Core", "Head_01": "Head structure",
              "HeadPivot": "Head pivot", "Weapon_Pivot_01": "Turret pivot", "Weapon_01_Barrel_01": "Gun barrel",
              "Insides_02": "Canister holder", "LaserOrigin": "Laser origin (proxy)", "ScannerRoot": "Scanner root"}
    if ident in common:
        return common[ident]
    if arc == "Bastion":
        match = re.fullmatch(r"(UpperLeg|LowerLeg|Weakpoint|Foot)_(?:01_)?(?:Armor_01_)?([LR])_0([123])", ident)
        if match:
            limb, side, position = match.groups()
            location = f"{['Front', 'Middle', 'Rear'][int(position)-1]} {'left' if side == 'L' else 'right'}"
            label = {"UpperLeg": "upper leg", "LowerLeg": "lower leg", "Weakpoint": "knee joint", "Foot": "foot"}[limb]
            return f"{location} {label}{' armor' if 'Armor' in ident else ''}"
    if arc == "Wasp":
        match = re.fullmatch(r"Thruster_([LR])_0([12])", ident)
        if match:
            return f"{'Front' if match[2] == '1' else 'Rear'} {'left' if match[1] == 'L' else 'right'} thruster"
        if ident in ("Weapon_LightRifle_L_01", "Weapon_LightRifle_R_01"):
            return "Left rifle" if "_L_" in ident else "Right rifle"
    name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", ident).replace("Weakpoint", "Weak point")
    name = name.replace("Insides", "Inner structure").replace("Props", "Propeller")
    name = name.replace("_", " ").replace(" L ", " left ").replace(" R ", " right ").replace(" C ", " center ")
    name = re.sub(r"\b0+(\d)\b", r"\1", name)
    return name[0].upper() + name[1:]


def normalize_arc(arc):
    bundle = read(APP / f".cache/export/{arc}/ARC_STATS_DATA.json")
    build = read(APP / f".cache/export/{arc}/BUILD_REPORT.json")
    mapping = read(APP / f"assets/models/{arc.lower()}.mapping.json")
    helper = bundle["arc"]
    helper_records = {record["part"]: record for record in helper["parts"]}
    source_paths = {p["source_path"] for p in helper["parts"]}
    config_paths = sorted(path for path in source_paths if path.endswith(".json") and (SOURCES / path).is_file())
    missing_configs = sorted(source_paths - set(config_paths))
    tags, resistance, origins, proxies, static_parts = defaultdict(set), {}, {}, {}, {}
    game_ids = set()
    conflicts = []
    for path in config_paths:
        for export in read(SOURCES / path):
            props = export.get("Properties", {})
            if export["Type"] == "StaticMeshStyleComponent":
                ident = export["Name"].removesuffix("_GEN_VARIABLE")
                game_ids.add(ident)
                tags[ident].update(props.get("PartTags", []))
                static_parts[ident] = {"definition": props, "source": primary(path, export["Name"] + ".Properties")}
                origins[ident] = primary(path, export["Name"] + ".Properties.PartTags")
                if "PartResistanceGroup" in props:
                    resistance[ident] = props["PartResistanceGroup"].split("::")[-1]
            for key in ("BoneNameToPartTagsMap", "MergedBoneNameToPartTagsMap", "BoneNameToExtraPartTagsMap"):
                for record in props.get(key, []):
                    ident = record["Key"]
                    game_ids.add(ident)
                    tags[ident].update(record["Value"])
                    origins[ident] = primary(path, f"{export['Name']}.Properties.{key}[Key={ident}]")
            for record in props.get("BoneNameToPartResistanceGroup", []):
                ident = record["Key"]
                group = record["Value"].split("::")[-1]
                if ident in resistance and resistance[ident] != group:
                    conflicts.append({"part": ident, "field": "resistanceGroup", "values": [resistance[ident], group]})
                    resistance[ident] = None
                else:
                    resistance[ident] = group
                game_ids.add(ident)
    balancing_path = helper["source_paths"]["health_rules"]
    balancing = read(SOURCES / balancing_path)[0]["Properties"]
    rules = balancing.get("AttributeData", [])
    class_path = next((p["source_path"] for p in helper.get("health_and_destruction_settings", [])), None)
    components = []
    if class_path:
        components = read(SOURCES / class_path)
    # The style assembly declares proxies separately from skeletal bones.
    style_paths = set()
    for component in components:
        ref = component.get("Properties", {}).get("StyleAssembly", {}).get("ObjectPath", "")
        if ref.startswith("/Game/"):
            style_paths.add("Content/" + ref[6:].rsplit(".", 1)[0] + ".json")
    for path in sorted(style_paths):
        if not (SOURCES / path).exists():
            continue
        for record in read(SOURCES / path):
            for proxy in record.get("Properties", {}).get("ProxyPartList", []):
                ident = proxy["PartName"]
                proxies[ident] = proxy
                tags[ident].update(proxy.get("PartTags", []))
                game_ids.add(ident)
                origins[ident] = primary(path, f"{record['Name']}.Properties.ProxyPartList[PartName={ident}]")
    bones = {b["id"]: b for b in mapping["bones"]}
    surfaces = {p["id"]: p for p in mapping["parts"]}
    ids = game_ids | set(bones) | set(surfaces) | set(helper_records)
    helper_parts = bundle["parts"]
    visual_bindings = {}
    for record in helper["parts"]:
        if record.get("part_type") == "shared_frame_visual":
            target = record["source_part"]
            if target not in static_parts:
                raise ValueError(f"Unverified shared-frame binding: {arc}/{record['part']} -> {target}")
            ident = record["part"]
            visual_bindings[ident] = {"combatPart": target, "basis": record.get("mapping_basis"),
                "status": "inspector geometry binding; primary static Frame definition verified", "source": static_parts[target]["source"]}
            tags[ident].update(tags[target])
            if target in resistance:
                resistance[ident] = resistance[target]
            origins[ident] = origins[target]
    parts, discrepancies = [], []

    def matches(query):
        return [ident for ident in sorted(game_ids) if query_matches(query, tags[ident]) is True]

    chain_rules, stun_rules, health_groups = [], [], []
    for component in components:
        props = component.get("Properties", {})
        if component["Type"] == "HealthGroupService":
            for i, group in enumerate(props.get("SubGroups", [])):
                health_groups.append({"id": f"subgroup-{i}", "members": matches(group.get("RequiredTags", {})),
                    "requiredTags": group.get("RequiredTags"), "parentGroupQuery": group.get("ParentGroupTag"),
                    "parentMembers": matches(group["ParentGroupTag"]) if group.get("ParentGroupTag", {}).get("QueryTokenStream") else None,
                    "destructionDamage": group.get("DestructionDamage"), "destructionMaxLevel": group.get("DestructionMaxLevel"),
                    "radialForce": group.get("RadialForce"), "radialForceRadius": group.get("RadialForceRadius"),
                    "additionalEffects": group.get("AdditionalGameplayEffects"),
                    "condition": "Configured health GROUP destruction, not each hit or necessarily each member's destruction. Parent resolution and runtime propagation remain unresolved.",
                    "sharedPool": None, "raw": group,
                    "source": primary(class_path, f"{component['Name']}.Properties.SubGroups[{i}]")})
        if component["Type"] == "HealthService":
            for i, event in enumerate(props.get("ChainDestructionEventDefinitions", [])):
                trigger = event["TriggerEvent"]
                chain_rules.append({"sources": matches(trigger["AffectedPartQuery"]),
                    "destinations": matches(event["PartsToDestroyQuery"]), "trigger": trigger,
                    "source": primary(class_path, f"{component['Name']}.Properties.ChainDestructionEventDefinitions[{i}]")})
            for i, rule in enumerate(props.get("StunsDefinition", {}).get("CustomStunPropagations", [])):
                stun_rules.append({"sources": matches(rule["Source"]), "destinations": matches(rule["Destination"]),
                                   "source": primary(class_path, f"{component['Name']}.Properties.StunsDefinition.CustomStunPropagations[{i}]")})

    for ident in sorted(ids):
        assigned = [{"index": i, "hp": rule["Health"], "query": rule["IdentifierQuery"],
                     "source": primary(balancing_path, f"Properties.AttributeData[{i}].Health")}
                    for i, rule in enumerate(rules) if "Health" in rule and query_matches(rule["IdentifierQuery"], tags[ident]) is True]
        values = {r["hp"] for r in assigned}
        hp = next(iter(values)) if len(values) == 1 else None
        pool_hp = hp if ident in visual_bindings else None
        if ident in visual_bindings:
            hp = None
        if len(values) > 1:
            conflicts.append({"part": ident, "field": "partHp", "rules": assigned, "reason": "Runtime assignment precedence not available"})
        group = resistance.get(ident)
        helper_part = helper_parts.get(ident, {})
        if helper_part.get("health") is not None and helper_part["health"] != (pool_hp if ident in visual_bindings else hp):
            discrepancies.append({"part": ident, "field": "HP", "primary": hp, "inspector": helper_part["health"]})
        if helper_part.get("resistance_group") is not None and helper_part["resistance_group"] != group:
            discrepancies.append({"part": ident, "field": "resistanceGroup", "primary": group, "inspector": helper_part["resistance_group"]})
        health_tags = sorted(t for t in tags[ident] if ".HealthGroup." in t)
        combat_id = visual_bindings.get(ident, {}).get("combatPart", ident)
        events = [r for r in chain_rules if combat_id in r["sources"]]
        group_events = [group for group in health_groups if combat_id in group["members"]]
        parts.append({"id": ident, "name": part_name(arc, ident), "nameStatus": "readable label; internal identifier retained",
            "kind": "shared frame visual region" if ident in visual_bindings else "static game part" if ident in static_parts else "proxy/socket" if ident in proxies else "game part" if ident in game_ids else "model structure (game assignment unavailable)",
            "visualBinding": visual_bindings.get(ident), "staticDefinition": static_parts.get(ident),
            "combatDefinitionStatus": "not-recovered" if helper_records.get(ident, {}).get("part_type") == "visual_bone_without_recovered_combat_definition" or ident not in game_ids and ident not in visual_bindings else "shared-frame" if ident in visual_bindings else "exported assignment where available",
            "geometry": surfaces.get(ident), "parent": bones.get(ident, {}).get("parent"), "proxyDefinition": proxies.get(ident),
            "partHp": hp, "hpRules": assigned, "resistanceGroup": group, "tags": sorted(tags[ident]),
            "resistanceSource": primary(next((p["source_path"] for p in helper["parts"] if p["part"] == ident), config_paths[0]),
                f"Properties.BoneNameToPartResistanceGroup[Key={ident}]") if group is not None else None,
            "tagSource": origins.get(ident), "healthGroupTags": health_tags,
            "healthPool": {"kind": "shared-frame" if ident in visual_bindings else "frame" if "Part.Decorator.ID.Frame" in tags[ident] else "unknown",
                "configuredHp": pool_hp, "combatPart": combat_id if ident in visual_bindings else None,
                "visualMembers": [key for key, binding in visual_bindings.items() if binding["combatPart"] == combat_id] if ident in visual_bindings else [],
                "groups": [group["id"] for group in group_events],
                "reason": "Visible regions are bound to one verified static Frame; they do not have independent local limb HP." if ident in visual_bindings else "Independent vs shared pool identity is not fully resolved from exported HealthGroupService defaults; group tags alone do not establish sharing."},
            "damageable": None,
            "breakable": None, "targetable": None,
            "indestructibleTag": any(t.lower().endswith(".indestructible") for t in tags[ident]),
            "breakDamage": None, "breakDamageStatus": "unknown: no recovered numeric break-bonus rule",
            "frameTransfer": {"factor": None,
                "reason": "Downstream transfer, pool membership and runtime state are not fully recovered. Even an ID.Frame tag alone does not prove that direct part damage equals machine-health damage."},
            "chainDestruction": events, "destroyedBy": [r for r in chain_rules if ident in r["destinations"]],
            "stunPropagation": [r for r in stun_rules if ident in r["sources"]],
            "dismemberment": {"status": "maintainer interpretation; referenced dismemberment asset absent from published exports",
                               "data": helper_part.get("dismemberment")},
            "otherConsequences": {"status": "extracted conditional health-group destruction configuration", "events": group_events},
            "obstructedBy": None, "exposes": None,
            "obstructionStatus": "Exact obstruction/collision relationships not exported; use cutaway or hide geometry to inspect visual overlap.",
            "layoutLayer": bundle.get("static_assembly", {}).get("parts", {}).get(ident),
            "layoutStatus": "maintainer visualization heuristic, not a collision or destruction rule",
            "unknowns": (["The inspector references rendered geometry, but no exact source mesh/bone identifier matches this record; unmatched surfaces are kept separately without guessing aliases."] if helper_part.get("rendered") and ident not in surfaces else ["No visible geometry: socket, proxy, or bone without weighted faces."] if ident not in surfaces else []) +
                        (["No independent local part HP: this visible region uses the shared Frame configuration."] if ident in visual_bindings else ["No matching serialized health rule; inherited/default part HP unavailable."] if hp is None else []) +
                        (["No serialized resistance assignment; cannot compute damage."] if group is None else []),
            "evidence": "shared-frame model binding" if ident in visual_bindings else "extracted" if ident in game_ids else "model-only"})
    frames = [p["partHp"] for p in parts if "Part.Decorator.ID.Frame" in p["tags"] and p["partHp"] is not None]
    frame_hp = frames[0] if len(set(frames)) == 1 else None
    warnings = helper.get("source_decoding_warnings", [])
    coverage = {"arc": arc, "gameParts": len(game_ids), "records": len(parts), "partsWithGeometry": len(surfaces),
        "nonvisualRecords": [p["id"] for p in parts if not p["geometry"]],
        "unmappedGameParts": sorted(game_ids - {p["id"] for p in parts}),
        "unmappedSurfaces": sorted(set(surfaces) - {p["id"] for p in parts}),
        "sourceFaces": mapping["sourceFaces"], "exportFaces": mapping["exportFaces"],
        "partHpKnown": sum(p["partHp"] is not None for p in parts),
        "resistanceKnown": sum(p["resistanceGroup"] is not None for p in parts),
        "conflicts": conflicts, "inspectorDiscrepancies": discrepancies, "warnings": warnings,
        "modelOnlyReferences": missing_configs, "sharedFrameVisuals": list(visual_bindings),
        "inspectorRenderedWithoutGeometry": [ident for ident, record in helper_parts.items() if record.get("rendered") and ident not in surfaces],
        "excludedObjects": mapping["excludedObjects"], "glbBytes": mapping["glbBytes"],
        "modelSnapshot": build.get("source_snapshot"), "geometryCoverageComplete": mapping["sourceFaces"] == mapping["exportFaces"]}
    result = {"schemaVersion": 1, "id": arc.lower(), "name": arc, "frameHp": frame_hp,
        "model": f"assets/models/{arc.lower()}.glb", "mapping": f"assets/models/{arc.lower()}.mapping.json",
        "version": {"commit": COMMIT, "stats": "2.4.0 Steam / CL1438640 (archive label)",
                    "model": build.get("source_snapshot"), "modelSha256": mapping["glbSha256"],
                    "embeddedInspector": bundle.get("snapshot"), "caveat": "Inspection model and current stats are different snapshots; identifiers and primary assignments are audited independently."},
        "parts": parts, "coverage": coverage, "healthRules": rules,
        "healthGroups": health_groups,
        "components": [{"type": c["Type"], "name": c["Name"], "properties": c.get("Properties", {}),
                        "source": primary(class_path, c["Name"] + ".Properties")}
                       for c in components if any(word in c["Type"] for word in ("Health", "Target", "Collision", "Thruster", "Flight", "Locomotion", "Capability", "Stun"))],
        "damageModel": {"status": "maintainer recovered script interpretation; underlying cache not published in this repository",
                        "data": bundle["damage_model"], "source": f"Stats/ARC/Models/{arc}.blend#ARC_STATS_DATA.json"},
        "sources": {"health": balancing_path, "style": config_paths, "class": class_path},
        "gaps": ["Exact collision hitboxes have not been recovered or matched. Rendered surfaces show model geometry.",
                 "Frame transfer and independent/shared pools remain unknown. A frame tag alone does not establish 1:1 damage transfer.",
                 "Break bonus damage is unknown in primary exports; observations are retained separately.",
                 "Cover/exposure relationships are visual overlaps, not established gameplay obstruction rules.",
                 "Dismemberment defaults reference unpublished assets; reported probabilities remain secondary.",
                 "Live explosive squish setting is unknown. Both reported formula branches are available."]}
    write(DATA / f"{arc.lower()}.json", result)
    write(DATA / f"coverage/{arc.lower()}.json", coverage)
    print(f"{arc}: {len(game_ids)} game records, {len(surfaces)} visible parts, {mapping['exportFaces']}/{mapping['sourceFaces']} faces; {len(discrepancies)} inspector differences", flush=True)
    return result


def migrate_observations():
    path = APP / "arc_hitzones.json"
    archive = DATA / "observations/original-arc_hitzones.json"
    if not archive.exists():
        archive.parent.mkdir(parents=True, exist_ok=True)
        archive.write_bytes(path.read_bytes())
    original = read(archive)
    migrated = copy.deepcopy(original)
    review = []
    for arc, data in migrated["arcs"].items():
        for row_i, row in enumerate(data["hitzones"]):
            row["breakDamage"] = row.pop("breakHp")
            row["status"] = "observed-unverified"
            for weapon_i, cell in enumerate(row["weapons"]):
                reasons = []
                if cell["damage"] is not None and cell["damage"] < 0:
                    reasons.append("Negative observed damage: measurement method/sign convention unavailable; not evidence of healing or negative resistance.")
                if cell["damage"] is None and cell["multiplier"] == 0:
                    reasons.append("Missing damage with zero multiplier: ambiguous placeholder vs measured zero; immunity not established.")
                if cell["damage"] is not None and cell["multiplier"] == 0 and cell["damage"] != 0:
                    reasons.append("Nonzero damage with zero multiplier requires measurement review.")
                if reasons:
                    review.append({"arc": arc, "hitzone": row["name"], "rowIndex": row_i, "weaponIndex": weapon_i,
                        "weapon": migrated["weapons"][weapon_i], "original": copy.deepcopy(cell), "status": "unverified", "reasons": reasons})
    migrated["schemaVersion"] = 2
    migrated["evidence"] = {"status": "observed-unverified", "gameVersion": None, "date": None,
        "originalFile": "data/observations/original-arc_hitzones.json", "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "migration": "breakHp renamed to breakDamage without changing values. It denotes additional break-triggered damage, not part HP.",
        "comparisonCaveat": "Observed tier buckets, game version, distance, damage channel and exact struck part are not established. No observation overrides extracted configuration."}
    write(path, migrated)
    write(DATA / "observations/review.json", review)
    return review


def weapons_legacy():
    # Resolved inheritance is inspected per property. Script defaults unavailable
    # in the published exports are recorded as maintainer-reported assumptions.
    names = {"Anvil": "HandCannon_SingleAction_01", "Ferro": "BattleRifle_BreachAction_01",
             "Kettle": "AssaultRifle_Pneumatic_01", "Rattler": "AssaultRifle_LowTier_01", "Il Toro": "Shotgun_PumpAction_01"}
    output = []

    def resolve(path, seen=None):
        seen = set() if seen is None else seen
        if path in seen or not (SOURCES / path).exists():
            return {}, {}, [path]
        seen.add(path)
        records = read(SOURCES / path)
        default = next((x for x in records if x["Name"].startswith("Default__")), {})
        template = default.get("Template", {}).get("ObjectPath", "")
        inherited, evidence, missing = {}, {}, []
        if template.startswith("/Game/"):
            inherited, evidence, missing = resolve("Content/" + template[6:].rsplit(".", 1)[0] + ".json", seen)
        elif template:
            missing.append(template)
        for key, value in default.get("Properties", {}).items():
            inherited[key] = value
            evidence[key] = primary(path, default["Name"] + ".Properties." + key)
        return inherited, evidence, missing

    def display_info(ident):
        path = next(SOURCES.rglob(f"DA_UIMetaData_{ident}.json"), None)
        if not path:
            return {"ammoType": None, "arcPenetration": None, "displayEvidence": {}}
        record = next((r for r in read(path) if r.get("Properties", {}).get("UpgradeLevel") == 1), {})
        props = record.get("Properties", {})
        icon = props.get("TinyIcon", {}).get("AssetPathName", "")
        ammo = re.search(r"T_UI_Ammo_([A-Za-z]+)", icon)
        trait_index = next((i for i, t in enumerate(props.get("Traits", []))
                            if t.get("HeaderText", {}).get("Key") == "ID_ITEMSTATS_STATIC_ARCARMOREFFICIENCY"), None)
        trait = props["Traits"][trait_index] if trait_index is not None else {}
        source = path.relative_to(SOURCES).as_posix()
        prefix = record.get("Name", "") + ".Properties."
        return {"ammoType": ammo.group(1) if ammo else None,
                "arcPenetration": trait.get("DescriptionText", {}).get("SourceString"),
                "displayEvidence": {"ammoType": primary(source, prefix + "TinyIcon.AssetPathName") if ammo else None,
                    "arcPenetration": primary(source, prefix + f"Traits[{trait_index}].DescriptionText.SourceString") if trait else None}}

    for name, ident in names.items():
        path = next(SOURCES.rglob(f"BP_Item_{ident}.json"))
        props, evidence, missing = resolve(path.relative_to(SOURCES).as_posix())
        curve = props.get("DamageFalloff", {}).get("ObjectPath", "")
        curve_path = "Content/" + curve[6:].rsplit(".", 1)[0] + ".json" if curve else None
        keys = read(SOURCES / curve_path)[0]["Properties"]["FloatCurve"]["Keys"] if curve_path else []
        count = sum(row["Projectiles"] for row in props["MultiShot"]) if props.get("MultiShot") else 1
        fields = {"baseDamage": "BasePhysicalDamage", "armorMultiplier": "AiArmorDamageMultiplier",
                  "weakpointMultiplier": "AiWeakpointDamageMultiplier", "armorPropagationMultiplier": "AiArmorPropagationMultiplier"}
        values = {key: props.get(prop) for key, prop in fields.items()}
        assumptions = []
        for key, prop in fields.items():
            if values[key] is None and key != "baseDamage":
                doc = (CACHE / f"Stats/Weapons/{name}.md").read_text(encoding="utf-8")
                label = {"armorMultiplier": "ARC armor multiplier", "weakpointMultiplier": "ARC weak-point multiplier",
                         "armorPropagationMultiplier": "ARC armor propagation multiplier"}[key]
                match = re.search(r"\| " + re.escape(label) + r" \| ([0-9.]+)", doc)
                if match:
                    values[key] = float(match[1])
                    assumptions.append({"field": key, "value": values[key], "status": "maintainer-reported inherited script default",
                                        "file": f"Stats/Weapons/{name}.md", "reason": "Native class defaults are absent from the published JSON exports."})
        output.append({"id": ident, "name": name, "configuration": "Standard level I; no attachments or skills", **values, **display_info(ident),
            "projectiles": count, "projectilesEvidence": evidence.get("MultiShot") or {"status": "maintainer-reported default", "value": 1},
            "channel": "physical", "curve": keys, "curveSource": primary(curve_path, "Properties.FloatCurve.Keys") if curve_path else None,
            "evidence": {key: evidence.get(prop) for key, prop in fields.items()}, "assumptions": assumptions,
            "missingInheritance": missing, "documentation": f"Stats/Weapons/{name}.md", "configurations": ["standard-I"]})
    projectile_path = next(SOURCES.rglob("BP_Projectile_Launcher_AntiArc_Medium_01.json"))
    projectile = next(x for x in read(projectile_path) if x["Name"].startswith("Default__"))
    explosive = next(mod["Magnitude"] for effect in projectile["Properties"]["ImpactEffects"] for mod in effect["DamageEffect"]["Modifiers"]
                     if mod["SetByCaller"]["TagName"] == "Attribute.Damage.Explosive")
    radial = next(SOURCES.rglob("Curve_RadialDamageFalloff_Launcher_AntiArc_Medium_01.json"))
    output.append({"id": "Launcher_AntiArc_Medium_01", "name": "Hullcracker", "configuration": "Standard level I; full blast exposure reference",
        **display_info("Launcher_AntiArc_Medium_01"),
        "channel": "explosive", "baseDamage": explosive, "projectiles": 1, "armorMultiplier": None,
        "weakpointMultiplier": None, "armorPropagationMultiplier": 0, "curve": [],
        "radialCurve": read(radial)[0]["Properties"]["FloatCurve"]["Keys"],
        "radialNote": "Radius/exposure evaluation inherits unpublished native targeting defaults. Shooter distance is not blast distance. Only explicitly labeled full-exposure scenarios are calculated.",
        "evidence": {"baseDamage": primary(projectile_path.relative_to(SOURCES).as_posix(), "Properties.ImpactEffects[0].DamageEffect.Modifiers[Attribute.Damage.Explosive].Magnitude")},
        "assumptions": [], "documentation": "Stats/Weapons/Hullcracker.md", "configurations": ["standard-I"]})
    write(DATA / "weapons.json", output)


def weapons():
    from weapon_catalog import build_catalog
    return build_catalog()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arc", choices=ARCS, action="append")
    args = parser.parse_args()
    for arc in args.arc or ARCS:
        normalize_arc(arc)
    review = migrate_observations()
    weapons()
    catalog = []
    for arc in ARCS:
        path = DATA / f"{arc.lower()}.json"
        if path.exists():
            result = read(path)
            catalog.append({"id": result["id"], "name": arc, "data": f"data/{arc.lower()}.json",
                            "frameHp": result["frameHp"], "coverage": result["coverage"]})
    write(DATA / "catalog.json", {"schemaVersion": 1, "arcs": catalog, "withoutModels": WITHOUT_MODELS,
                                 "commit": COMMIT, "observationIssues": len(review)})
    from audit_transfer import audit
    audit()
    retain_evidence()


if __name__ == "__main__":
    main()
