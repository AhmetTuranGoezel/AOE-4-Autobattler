"""Official December 2, 2026 Champions rules, applied after upstream merges.

Only the announced changes are overlaid. This is not a roster or usage refresh.
Moves already in the snapshot keep their IDs, and learnset additions never
promote an otherwise unverified movepool.
"""
from collections import Counter
from copy import deepcopy

PATCH = {
    "date": "2026-12-02",
    "source": "https://champions-news.pokemon-home.com/en/page/877.html",
}

MOVE_OVERRIDES = {
    "Screech": {"accuracy": 100},
    "Rock Slide": {
        "accuracy": 95,
        "secondaries": [[20, "flinch"]],
        "effect": "Has a 20% chance to make each target flinch.",
    },
    "Steel Wing": {"accuracy": 100},
    "Metal Sound": {"accuracy": 100},
    "Frost Breath": {"accuracy": 100},
}

LEARNSET_ADDITIONS = {
    "Psych Up": (
        "alakazam", "starmie", "mr-mime", "mawile", "altaria", "castform", "absol", "roserade",
        "weavile", "rotom", "rotom-heat", "rotom-wash", "rotom-frost", "rotom-fan", "rotom-mow",
        "liepard", "musharna", "audino", "cofagrigus", "slurpuff", "drampa", "annihilape",
    ),
    "Slack Off": ("emboar",),
    "Roost": ("beedrill", "hydreigon"),
    "Tailwind": ("emolga",),
    "Wonder Room": ("umbreon",),
    "Play Rough": ("vaporeon", "jolteon", "flareon", "espeon", "umbreon", "leafeon", "glaceon"),
}

# These are in-battle transformations of the listed Pokémon, retaining the
# trained moves. Extend only the announced additions, not the entire learnset.
# In particular, do not propagate to regional forms or evolutions by Dex number.
BATTLE_FORM_BASES = {
    "alakazam-mega": "alakazam", "starmie-mega": "starmie", "mawile-mega": "mawile",
    "altaria-mega": "altaria", "absol-mega": "absol", "absol-mega-z": "absol",
    "audino-mega": "audino", "drampa-mega": "drampa", "emboar-mega": "emboar",
    "beedrill-mega": "beedrill", "castform-rainy": "castform",
    "castform-snowy": "castform", "castform-sunny": "castform",
}

ABILITY_OVERRIDES = {
    "flash-fire": {
        "desc": "Blocks incoming Fire-type moves and grants Fire Boost instead. Fire Boost powers up Fire attacks and persists through Mega Evolution.",
        "modelNote": "Damage models the Fire immunity, but not Fire Boost activation or carryover through Mega Evolution.",
    },
    "stalwart": {
        "desc": "Ignores moves and Abilities that would redirect its moves. Its moves also bypass the target's Substitute.",
        "modelNote": "Team recommendations account for redirection interactions. Damage does not simulate Substitute.",
    },
}


def added_moves(mon):
    if mon.get("available") is False or mon["learnset"]["status"] != "verified":
        return []
    slug = BATTLE_FORM_BASES.get(mon["slug"], mon["slug"])
    return [move for move, learners in LEARNSET_ADDITIONS.items() if slug in learners]


def offensive_profile(moves):
    profile = {"phys": 0, "spec": 0, "physTop": 0, "specTop": 0}
    for move in moves:
        key = {"physical": "phys", "special": "spec"}.get(move["class"])
        if key:
            profile[key] += 1
            top = key + "Top"
            profile[top] = max(profile[top], move["power"] or 0)
    return profile


def apply_balance_patch(data, report):
    """Apply to generated static data in place, returning new form/move pairs."""
    moves = {int(key): move for key, move in data["moves"].items()}
    name_to_id = {move["name"]: key for key, move in moves.items()}
    entries = {entry["slug"]: entry for entry in report.get("entries", [])}
    provenance = {**PATCH, "scope": "Pokémon Champions (all regulations)"}

    for name, fields in MOVE_OVERRIDES.items():
        if name in name_to_id:
            moves[name_to_id[name]].update(deepcopy(fields), provenance=dict(provenance))
    for slug, fields in ABILITY_OVERRIDES.items():
        if slug in data["abilities"]:
            data["abilities"][slug].update(fields, provenance=dict(provenance))

    added, touched = 0, set()
    for mon in data["pokemon"]:
        names = added_moves(mon)
        if not names:
            continue
        missing = set(names) - name_to_id.keys()
        if missing:
            raise ValueError(f"Missing balance-patch move metadata for {mon['slug']}: {', '.join(sorted(missing))}")
        entry = entries.get(mon["slug"])
        if entry is None:
            raise ValueError(f"Missing learnset report entry for {mon['slug']}")
        ids = {name_to_id[name] for name in names}
        new = ids - set(mon["moves"])
        added += len(new)
        touched.update(ids)
        if new:
            mon["moves"] = sorted(set(mon["moves"]) | ids)
            mon["off"] = offensive_profile(moves[move_id] for move_id in mon["moves"])
        evidence = {**PATCH, "moves": names}
        mon["learnset"]["balancePatch"] = evidence
        entry.update(moveCount=len(mon["moves"]), balancePatch=evidence)
        slugs = {name.lower().replace(" ", "-") for name in names}
        for field in ("withheldCandidates", "usageMovesNotConfirmed"):
            if field in entry:
                entry[field] = [move for move in entry[field] if move not in slugs]

    counts = Counter(move_id for mon in data["pokemon"] for move_id in mon["moves"] if move_id in touched)
    for move_id in touched:
        moves[move_id]["count"] = counts[move_id]
    data["meta"]["balancePatch"] = dict(PATCH)
    report["balancePatch"] = dict(PATCH)
    return added
