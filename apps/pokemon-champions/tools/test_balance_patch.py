"""Regression checks for the December 2 balance overlay and its generator paths."""
from copy import deepcopy
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import generate_data as gen
from balance_patch import PATCH, apply_balance_patch


class BalancePatchTests(unittest.TestCase):
    def test_published_move_and_ability_values(self):
        data = json.loads(Path(gen.OUT).read_text(encoding="utf-8"))
        report = json.loads(Path(gen.REPORT_PATH).read_text(encoding="utf-8"))
        moves = {m["name"]: m for m in data["moves"].values()}
        self.assertEqual(data["meta"]["balancePatch"], report["balancePatch"])
        self.assertEqual(data["meta"]["balancePatch"], {
            "date": "2026-12-02", "source": "https://champions-news.pokemon-home.com/en/page/877.html",
        })
        for name, accuracy in (("Rock Slide", 95), ("Screech", 100), ("Steel Wing", 100),
                               ("Metal Sound", 100), ("Frost Breath", 100)):
            with self.subTest(move=name):
                self.assertEqual(moves[name]["accuracy"], accuracy)
                self.assertEqual(moves[name]["provenance"]["source"], PATCH["source"])
        self.assertEqual(moves["Rock Slide"]["secondaries"], [[20, "flinch"]])
        self.assertIn("20%", moves["Rock Slide"]["effect"])
        self.assertNotIn("30%", moves["Rock Slide"]["effect"])
        self.assertEqual(moves["Rock Slide"]["power"], 75)
        self.assertEqual(moves["Rock Slide"]["target"], "all-opponents")
        self.assertEqual(moves["Steel Wing"]["statChanges"]["secondary"][0]["self"], {"def": 1})
        self.assertEqual(moves["Screech"]["statChanges"]["target"], {"def": -2})
        self.assertEqual(moves["Metal Sound"]["statChanges"]["target"], {"spd": -2})
        for slug, desc in (("flash-fire", "persists through Mega Evolution"),
                           ("stalwart", "bypass the target's Substitute")):
            self.assertIn(desc, data["abilities"][slug]["desc"])
            self.assertEqual(data["abilities"][slug]["provenance"]["source"], PATCH["source"])
            self.assertTrue(data["abilities"][slug]["modelNote"])
        snapshot, source_report = deepcopy(data), deepcopy(report)
        self.assertEqual(apply_balance_patch(data, report), 0)
        self.assertEqual(data, snapshot)
        self.assertEqual(report, source_report)

    def test_report_and_exact_form_additions(self):
        data = json.loads(Path(gen.OUT).read_text(encoding="utf-8"))
        report = json.loads(Path(gen.REPORT_PATH).read_text(encoding="utf-8"))
        ids = {move["name"]: int(i) for i, move in data["moves"].items()}
        expected = {
            "Psych Up": "alakazam alakazam-mega starmie starmie-mega mr-mime mawile mawile-mega altaria altaria-mega "
                        "castform castform-rainy castform-sunny castform-snowy absol absol-mega absol-mega-z "
                        "roserade weavile rotom rotom-heat rotom-wash rotom-frost rotom-fan rotom-mow "
                        "liepard musharna audino audino-mega cofagrigus slurpuff drampa drampa-mega annihilape",
            "Slack Off": "emboar emboar-mega",
            "Roost": "beedrill beedrill-mega hydreigon",
            "Tailwind": "emolga",
            "Wonder Room": "umbreon",
            "Play Rough": "vaporeon jolteon flareon espeon umbreon leafeon glaceon",
        }
        self.assertEqual(sum(len(forms.split()) for forms in expected.values()), 47)
        by_slug = {m["slug"]: m for m in data["pokemon"]}
        report_by_slug = {entry["slug"]: entry for entry in report["entries"]}
        for name, forms in expected.items():
            move_id = ids[name]
            annotated = {m["slug"] for m in data["pokemon"]
                         if name in m["learnset"].get("balancePatch", {}).get("moves", [])}
            self.assertEqual(annotated, set(forms.split()), name)
            for slug in annotated:
                with self.subTest(move=name, form=slug):
                    self.assertIn(move_id, by_slug[slug]["moves"])
                    entry = report_by_slug[slug]
                    self.assertEqual(entry["balancePatch"], by_slug[slug]["learnset"]["balancePatch"])
                    self.assertEqual(entry["moveCount"], len(by_slug[slug]["moves"]))
                    for field in ("withheldCandidates", "usageMovesNotConfirmed"):
                        self.assertNotIn(gen.slugify(name), entry[field])
        # Sylveon already had Play Rough; it was not an announced addition.
        self.assertIn(ids["Play Rough"], by_slug["sylveon"]["moves"])
        self.assertNotIn("balancePatch", by_slug["sylveon"]["learnset"])
        self.assertNotIn(ids["Overheat"], by_slug["rotom-wash"]["moves"])
        self.assertIn(ids["Hydro Pump"], by_slug["rotom-wash"]["moves"])
        for slug in expected["Play Rough"].split():
            mon = by_slug[slug]
            physical = [data["moves"][str(i)] for i in mon["moves"] if data["moves"][str(i)]["class"] == "physical"]
            self.assertEqual(mon["off"]["phys"], len(physical))
            self.assertEqual(mon["off"]["physTop"], max(m["power"] or 0 for m in physical))

    def test_regeneration_from_stale_upstream_and_offline_application(self):
        mon = {"slug": "emboar", "species": "Emboar", "pid": 500, "dex": 500, "formLabel": "",
               "isMega": False, "category": "base", "available": True, "gen": 5, "types": ["fire", "fighting"],
               "stats": dict.fromkeys(("hp", "atk", "def", "spa", "spd", "spe"), 80), "bst": 480,
               "weight": 150, "sprite": "", "artwork": "", "_moves": ["rock-slide", "slack-off"],
               "_movesrc": "pokeapi-mainline", "_abilsrc": "pokebase", "usage": {"moves": [["Slack Off", 1]]},
               "abilities": [{"slug": "blaze", "hidden": False, "_name": "Blaze", "_desc": "Blaze"}]}
        stale = {"name": "Rock Slide", "type": "rock", "class": "physical", "power": 75,
                 "accuracy": 90, "effect": "Has a 30% chance to make the target flinch."}
        heal = {"name": "Slack Off", "type": "normal", "class": "status", "power": None, "effect": "Heals HP."}
        showdown = {"rockslide": {"secondary": {"chance": 30, "volatileStatus": "flinch"}}, "slackoff": {}}

        def repo(path):
            if path == "learnsets/learnsets.json":
                return {"Emboar": {"dexNumber": 500, "source": "serebii-champions",
                                   "championsVerified": True, "moves": [{"name": "Rock Slide"}]}}
            return [stale | {"description": stale["effect"]}] if path == "moves/moves.json" else []

        with tempfile.TemporaryDirectory(dir=gen.APP) as folder:
            out, report_path = (Path(folder) / file for file in ("data.json", "report.json"))
            ids_path = Path(folder) / "move_ids.json"
            gen.write_json(str(ids_path), {"Rock Slide": 362, "Slack Off": 398})
            with (
                patch.object(gen, "HERE", folder),
                patch.object(gen, "OUT", str(out)),
                patch.object(gen, "REPORT_PATH", str(report_path)),
                patch.object(gen, "fetch_roster", return_value=[{"slug": "emboar"}]),
                patch.object(gen, "fetch_roster_mon", return_value=mon),
                patch.object(gen, "fetch_move", side_effect=lambda slug: deepcopy({"rock-slide": stale, "slack-off": heal}[slug])),
                patch.object(gen, "fetch_pokebase_move", side_effect=lambda slug: stale if slug == "rock-slide" else None),
                patch.object(gen, "fetch_champ_repo", side_effect=repo),
                patch.object(gen, "fetch_type_chart", return_value={}),
                patch.object(gen, "http_json", return_value=showdown),
                patch("sys.stdout", new=io.StringIO()),
            ):
                gen.main([])
            # The move doesn't exist in the verified upstream set at all.
            final = json.loads(out.read_text(encoding="utf-8"))
            final_report = json.loads(report_path.read_text(encoding="utf-8"))
            self.assertEqual(final["pokemon"][0]["moves"], [362, 398])
            self.assertEqual(final["moves"]["398"]["count"], 1)
            self.assertEqual(final["moves"]["362"]["accuracy"], 95)
            self.assertEqual(final["moves"]["362"]["secondaries"], [[20, "flinch"]])
            self.assertIn("20%", final["moves"]["362"]["effect"])
            self.assertEqual(final_report["entries"][0]["withheldCandidates"], [])
            self.assertEqual(final_report["entries"][0]["usageMovesNotConfirmed"], [])
            self.assertEqual(json.loads(ids_path.read_text(encoding="utf-8")), {"Rock Slide": 362, "Slack Off": 398})

            # Re-applying the offline command must be byte-for-byte idempotent
            # and must not require a populated HTTP cache.
            before = (out.read_bytes(), report_path.read_bytes(), ids_path.read_bytes())
            with (
                patch.object(gen, "OUT", str(out)),
                patch.object(gen, "REPORT_PATH", str(report_path)),
                patch.object(gen, "http_json", side_effect=AssertionError("offline mode must not fetch")),
                patch.object(gen, "fetch_roster", side_effect=AssertionError("offline mode must not refresh")),
                patch("sys.stdout", new=io.StringIO()),
            ):
                gen.main(["--apply-balance-patch"])
            self.assertEqual((out.read_bytes(), report_path.read_bytes(), ids_path.read_bytes()), before)


if __name__ == "__main__":
    unittest.main()
