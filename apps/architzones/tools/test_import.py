"""Focused independent checks of primary health/tag interpretation and observation migration."""
import copy
import hashlib
import json
import re
from pathlib import Path
import unittest
from build_data import APP, query_matches, read

SOURCES = APP / "data/evidence/Stats/Sources/PioneerGame"


class TagQueryTests(unittest.TestCase):
    def query(self, op, tags, operands):
        return {"TagDictionary": [{"TagName": t} for t in tags], "QueryTokenStream": [0, 1, op, len(operands), *operands]}

    def test_hierarchical_tags_and_case(self):
        q = self.query(2, ["Part.Decorator.ID.Armor"], [0])
        self.assertTrue(query_matches(q, ["part.decorator.id.armor.Heavy"]))
        self.assertFalse(query_matches(q, ["Part.Decorator.ID.ArmorPlate"]))

    def test_any_all_none_and_nested_expressions(self):
        for op, expected in [(1, True), (2, False), (3, False)]:
            self.assertEqual(query_matches(self.query(op, ["A", "B"], [0, 1]), ["A"]), expected)
        for op, expected in [(4, True), (5, False), (6, False)]:
            q = self.query(op, ["A", "B"], [0, 1])
            q["QueryTokenStream"] = [0, 1, op, 2, 2, 1, 0, 2, 1, 1]
            self.assertEqual(query_matches(q, ["A"]), expected)
        q = {"TagDictionary": [{"TagName": "Heavy"}, {"TagName": "SubParts.01"}],
             "QueryTokenStream": [0, 1, 5, 2, 2, 1, 0, 3, 1, 1]}
        self.assertTrue(query_matches(q, ["Heavy"]))
        self.assertFalse(query_matches(q, ["Heavy", "SubParts.01"]))

    def test_empty_is_unresolved_not_zero(self):
        self.assertIsNone(query_matches({"QueryTokenStream": []}, []))
        with self.assertRaises(ValueError):
            query_matches(self.query(99, [], []), [])


class EvidenceTests(unittest.TestCase):
    def test_timing_against_published_weapon_level_tables(self):
        from weapon_catalog import documented_weapons, doc_stat
        profiles = {w['id']: w['performance'] for w in read(APP / 'data/weapons.json')}
        labels = {'rpm': 'Fire rate (RPM)', 'magazine': 'Magazine',
                  'reloadTimeStat': 'Reload stat (s)', 'cooldown': 'Cooldown (s)'}
        docs = list(documented_weapons())
        if not docs:
            self.skipTest('Upstream weapon Markdown cache is not installed')
        for name, ident, doc in docs:
            base = {f: doc_stat(doc, label) for f, label in labels.items()}
            rows = [line.strip('|').strip().split(' | ') for line in doc.splitlines() if line.startswith('| ')]
            header = next((r for r in rows if r[0] == 'Level'), [])
            for tier, roman in enumerate(('I', 'II', 'III', 'IV'), start=1):
                key = ident if tier == 1 else f'{ident}:level-{tier}'
                if key not in profiles:
                    continue
                changes = dict(zip(header, next((r for r in rows if r[0] == roman), [])))
                for field, expected in base.items():
                    if expected is None:
                        continue
                    delta = changes.get(labels[field], '0').replace('\u2212', '-')
                    delta = float(delta) if re.fullmatch(r'[+-]?[0-9.]+', delta) else 0
                    with self.subTest(weapon=name, level=roman, field=field):
                        self.assertAlmostEqual(profiles[key][field], expected + delta, places=4)

    def test_weapon_ammo_and_penetration_labels_against_level_one_ui_exports(self):
        for weapon in read(APP / 'data/weapons.json'):
            evidence = weapon['displayEvidence']
            if not evidence.get('arcPenetration'):
                self.assertIsNone(weapon['arcPenetration'])
                continue
            source = APP / 'data/evidence' / evidence['arcPenetration']['file']
            record = next(r for r in read(source) if r['Name'] == weapon['displayRecord'])
            props = record['Properties']
            self.assertEqual(props['ItemName']['SourceString'], weapon['name'])
            trait = next(t for t in props['Traits'] if t['HeaderText']['Key'] == 'ID_ITEMSTATS_STATIC_ARCARMOREFFICIENCY')
            self.assertEqual(trait['DescriptionText']['SourceString'], weapon['arcPenetration'])
            self.assertIn('T_UI_Ammo_' + weapon['ammoType'] + '.', props['TinyIcon']['AssetPathName'])
            self.assertEqual(evidence['arcPenetration']['status'], 'extracted')

    def test_retained_evidence_matches_pinned_git_blobs(self):
        evidence = read(APP / "data/evidence/index.json")
        locked = {e["path"]: e for e in read(APP / "data/upstream-lock.json")["files"]}
        for entry in evidence["retained"]:
            raw = (APP / "data/evidence" / entry["path"]).read_bytes()
            digest = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
            self.assertEqual(digest, locked[entry["path"]]["gitBlob"])
        original = (APP / "data/observations/original-arc_hitzones.json").read_bytes()
        self.assertEqual(hashlib.sha256(original).hexdigest(), read(APP / "arc_hitzones.json")["evidence"]["sha256"])

    def test_health_assignments_against_raw_rules(self):
        catalog = read(APP / "data/catalog.json")
        for entry in catalog["arcs"]:
            arc = read(APP / entry["data"])
            source = read(SOURCES / arc["sources"]["health"])[0]["Properties"]["AttributeData"]
            for part in arc["parts"]:
                matching = [r["Health"] for r in source if "Health" in r and query_matches(r["IdentifierQuery"], part["tags"]) is True]
                unique = set(matching)
                expected = next(iter(unique)) if len(unique) == 1 else None
                if part["healthPool"]["kind"] == "shared-frame":
                    self.assertIsNone(part["partHp"])
                    self.assertEqual(part["healthPool"]["configuredHp"], expected)
                else:
                    self.assertEqual(part["partHp"], expected, (arc["name"], part["id"]))
                if not matching:
                    self.assertIsNone(part["partHp"])
                self.assertIsNone(part["breakDamage"])
                self.assertIsNone(part["frameTransfer"]["factor"], "A frame tag alone must not imply 1:1 damage transfer")
                if part["partHp"] is not None and part["partHp"] >= arc["frameHp"] and not part["indestructibleTag"]:
                    self.assertIsNone(part["breakable"])

    def test_all_game_style_records_and_surfaces_accounted_for(self):
        for entry in read(APP / "data/catalog.json")["arcs"]:
            arc = read(APP / entry["data"])
            ids = {p["id"] for p in arc["parts"]}
            for path in arc["sources"]["style"]:
                props = read(SOURCES / path)[0]["Properties"]
                for key in ("BoneNameToPartTagsMap", "MergedBoneNameToPartTagsMap", "BoneNameToPartResistanceGroup"):
                    self.assertFalse({p["Key"] for p in props.get(key, [])} - ids)
            mapping = read(APP / arc["mapping"])
            self.assertEqual(mapping["sourceFaces"], mapping["exportFaces"])
            self.assertEqual(sum(p["faces"] for p in mapping["parts"]), mapping["sourceFaces"])
            self.assertFalse({p["id"] for p in mapping["parts"]} - ids)
            self.assertEqual(len(ids), len(arc["parts"]))

    def test_no_secondary_observation_overrides_primary(self):
        arc = read(APP / "data/bastion.json")
        rear = next(p for p in arc["parts"] if p["id"] == "Weakpoint_02")
        self.assertEqual(rear["partHp"], 450)
        self.assertIsNone(rear["breakDamage"])
        joint = next(p for p in arc["parts"] if p["id"] == "Weakpoint_01_L_01")
        self.assertEqual(joint["partHp"], 180)
        self.assertEqual(joint["chainDestruction"][0]["destinations"], ["LowerLeg_01_L_01"])
        self.assertEqual(joint["chainDestruction"][0]["trigger"]["HealthThreshold"], 0.01)

    def test_lossless_migration_and_individual_issue_review(self):
        original = read(APP / "data/observations/original-arc_hitzones.json")
        migrated = read(APP / "arc_hitzones.json")
        reviews = read(APP / "data/observations/review.json")
        issues = {(r["arc"], r["rowIndex"], r["weaponIndex"]): r for r in reviews}
        for name, arc in original["arcs"].items():
            for i, row in enumerate(arc["hitzones"]):
                new = migrated["arcs"][name]["hitzones"][i]
                self.assertEqual(new["breakDamage"], row["breakHp"])
                self.assertNotIn("breakHp", new)
                self.assertEqual(new["weapons"], row["weapons"])
                self.assertEqual(new["name"], row["name"])
                for wi, cell in enumerate(row["weapons"]):
                    if cell["damage"] is None and cell["multiplier"] == 0 or cell["damage"] is not None and cell["damage"] < 0:
                        issue = issues[(name, i, wi)]
                        self.assertEqual(issue["original"], cell)
                        self.assertEqual(issue["status"], "unverified")

    def test_model_identifiers_and_damage_examples_match_primary_exports(self):
        weapons = read(APP / "data/weapons.json")
        self.assertEqual(next(w for w in weapons if w["name"] == "Kettle")["baseDamage"], 8.5)
        self.assertEqual(next(w for w in weapons if w["name"] == "Il Toro")["projectiles"], 9)
        for weapon in weapons:
            def check_sources(value):
                if isinstance(value, dict):
                    if value.get('file'):
                        self.assertTrue((APP / 'data/evidence' / value['file']).exists(), value)
                    for child in value.values():
                        check_sources(child)
                elif isinstance(value, list):
                    for child in value:
                        check_sources(child)
            check_sources(weapon['evidence'])

    def test_conditional_group_events_preserve_confirmed_zero(self):
        wasp = read(APP / "data/wasp.json")
        self.assertEqual(len(wasp["healthGroups"]), 5)
        self.assertTrue(all(group["destructionDamage"] == 0 for group in wasp["healthGroups"]))
        leaper = read(APP / "data/leaper.json")
        core = next(p for p in leaper["parts"] if p["id"] == "Core")
        self.assertEqual(core["partHp"], 2000)
        event = core["otherConsequences"]["events"][0]
        self.assertEqual(event["destructionDamage"], 1000)
        self.assertEqual(event["members"], ["Core"])
        self.assertIsNone(event["sharedPool"])
        self.assertIsNone(event["parentMembers"])
        self.assertIsNone(core["breakDamage"])

    def test_tick_visual_regions_do_not_invent_independent_limb_health(self):
        tick = read(APP / "data/tick.json")
        frame = next(p for p in tick["parts"] if p["id"] == "Frame")
        self.assertEqual(frame["partHp"], 10)
        visuals = [p for p in tick["parts"] if p["geometry"]]
        self.assertEqual(len(visuals), 19)
        for part in visuals:
            self.assertEqual(part["healthPool"]["kind"], "shared-frame")
            self.assertEqual(part["healthPool"]["combatPart"], "Frame")
            self.assertEqual(part["healthPool"]["configuredHp"], 10)
            self.assertIsNone(part["partHp"])
            self.assertIsNone(part["resistanceGroup"])

    def test_model_only_hydra_surfaces_and_static_weapon_records_remain_explicit(self):
        hydra = read(APP / "data/hydra.json")
        missing = [p for p in hydra["parts"] if p["combatDefinitionStatus"] == "not-recovered" and p["geometry"]]
        self.assertEqual(len(missing), 3)
        for part in missing:
            self.assertIsNone(part["partHp"])
            self.assertIsNone(part["resistanceGroup"])
        queen = read(APP / "data/queen.json")
        blast = next(p for p in queen["parts"] if p["id"] == "ID_Weapon_Blast")
        self.assertEqual(blast["kind"], "static game part")
        self.assertEqual(blast["partHp"], 0)
        self.assertIsNone(blast["resistanceGroup"])

    def test_catalog_contains_every_published_model_and_records_the_missing_one(self):
        catalog = read(APP / "data/catalog.json")
        locked = read(APP / "data/upstream-lock.json")
        published = {Path(e["path"]).stem for e in locked["files"] if e["path"].startswith("Stats/ARC/Models/")}
        self.assertEqual({arc["name"] for arc in catalog["arcs"]}, published)
        self.assertEqual(len(published), 25)
        self.assertEqual(catalog["withoutModels"][0]["name"], "Frigate Cannon")

    def test_every_default_assembly_component_is_included_in_export(self):
        audit = {entry['arc']:entry for entry in read(APP / 'data/model-inventory.json')}
        for entry in read(APP / 'data/catalog.json')['arcs']:
            mapping = read(APP / f"assets/models/{entry['id']}.mapping.json")
            components = audit[entry['name']]['meshes']
            self.assertEqual(mapping['sourceFaces'],sum(component['faces'] for component in components))
            included = {component['object'] for component in mapping.get('sourceComponents',[])} or {mapping['sourceObject']}
            self.assertEqual(included,{component['name'] for component in components})
        self.assertEqual(len(audit['Hydra']['meshes']),2)


if __name__ == "__main__":
    unittest.main()
