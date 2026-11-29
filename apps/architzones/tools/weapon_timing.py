"""Resolve timing attributes separately from damage and from animation playback.

timing-evidence.json projects only timing fields from Teralix42's decoded
wiki_modifier_rules and UWeaponItem defaults. Refuse cross-version graph drift.
"""
from functools import lru_cache
from hashlib import sha1
from math import ceil, prod
from pathlib import Path
import json

from build_data import CACHE

EVIDENCE = json.loads(Path(__file__).with_name('timing-evidence.json').read_text())


@lru_cache(None)
def graph(file):
    rule = EVIDENCE['rules'][Path(file).stem]
    data = (CACHE / file).read_bytes().replace(b'\r\n', b'\n')
    if sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest() != rule['blob']:
        raise ValueError(f'Timing graph no longer matches {file}; review before importing')
    return rule['levels']


def attribute(base, operations):
    if base is None:
        return None
    additions = sum(d.get('Add', 0) for d in operations)
    factors = [v for d in operations for v in (d.get('AddMultiply', 1), d.get('Multiply', 1)) if v != 1]
    if (additions and factors) or len(factors) > 1:
        return None  # Operation stacking/order not recovered.
    return (base + additions) * prod(factors)


def import_timing(w):
    p, raw = w['performance'], w['rawProperties']
    props = {**EVIDENCE['modifiableItemDefaults'], **EVIDENCE['defaults'], **raw}
    index = {'I': 0, 'II': 1, 'III': 2, 'IV': 3, 'Standard': 0}[w['levelLabel']]
    ops = []
    sources = []
    if w.get('qualitySource'):
        file = w['qualitySource']['file']
        levels = graph(file)
        ops.append(levels[index if len(levels) > 1 else 0])
        sources.append([file, 'ModifyAttributes', index])
    for u in w.get('upgrades', []):
        if not u['modifierSource']:
            continue
        file = u['modifierSource']['file']
        mod = u['modifier'].get('ModData', {})
        if mod.get('bHasGeneratedBakedModifiers'):
            ops.append({k.lower(): v for k, v in mod.get('BakedModifiersDelta', {}).items() if isinstance(v, dict)})
            sources.append([file, 'enabled BakedModifiersDelta'])
        else:
            ops.append(graph(file)[-1])
            sources.append([file, 'ModifyWeaponAttributes'])

    native = ' '.join(w['missingInheritance'])
    default_mode = 'Auto' if 'BeamFirearm' in native else 'Burst' if 'ChargedBurstWeapon' in native else 'Single'
    mode = props.get('FiringMode', default_mode).split('::')[-1].lower()
    for op in ops:
        override = op.get('firingmodeoverride', {})
        if override.get('bOverridden'):
            mode = override.get('CurrentFiringMode', 'Single').split('::')[-1].lower()
    attrs = [('rpm', 'BaseFireRate', 'firerate'), ('magazine', 'BaseClipSize', 'clipsize'),
             ('cooldown', 'BaseCooldownTime', 'cooldowntime'), ('reloadTimeStat', 'BaseReloadTime', 'reloadtime'),
             ('burstSize', 'BurstSize', 'burstsize'), ('roundsPerLoop', 'LoopingReloadBaseAmount', 'loopingreloadamount')]
    for field, prop, key in attrs:
        base = props.get(prop, p.get(field))
        p[field] = attribute(base, [op[key] for op in ops if key in op])
        if field in p['evidence'] and p[field] is not None:
            origin = (w['evidence'].get(field) or p['evidence'].get(field)) if prop in raw else {
                'nativeClass': 'UModifiableItemBase' if prop in EVIDENCE['modifiableItemDefaults'] else 'UWeaponItem',
                'commit': EVIDENCE['commit']}
            p['evidence'][field] = {'status': 'calculated' if any(key in op for op in ops) else 'extracted',
                                    'property': prop, 'base': base, 'origin': origin, 'rules': 'technicalEvidence.timingSources'}
        elif field in p['evidence'] and base is not None and not (p['evidence'][field] or {}).get('candidates'):
            p['evidence'][field] = {'status': 'unresolved mixed modifier operation order', 'base': base,
                                    'property': prop, 'rules': 'technicalEvidence.timingSources'}
        if field in w['evidence'] and field in p['evidence']:
            del w['evidence'][field]  # Supersedes the older Markdown fallback for timing only.
    w['timingSources'] = {'rules': sources, 'decodedCommit': EVIDENCE['commit'],
                          'blueprint': w['blueprintSource']['file'], 'nativeDefaults': ['UModifiableItemBase', 'UWeaponItem']}
    mag = p['magazine']
    if mag is None or mag < 1 or int(mag) != mag:
        raise ValueError(f'Invalid magazine in {w["id"]}')
    p['magazine'] = int(mag)
    if props['bLoopingReloads']:
        entry, loop, exit_time = (props['LoopingReload' + stage + 'Time'] for stage in ('Entry', 'Loop', 'Exit'))
        amount = p['roundsPerLoop']
        p['reloadModel'] = {'style': 'loop', 'entry': entry, 'loop': loop, 'exit': exit_time, 'rounds': amount}
        full = entry + ceil(mag / amount) * loop + exit_time if amount and amount > 0 else None
    else:
        full = p['reloadTimeStat']
        p['reloadModel'] = {'style': 'staged magazine' if props['bPartialReload'] else 'magazine'}
    p['reloadCycleSeconds'] = full
    p['reloadStyle'] = p['reloadModel']['style']
    p['sustainedStatus'] = ('Unknown: final RPM depends on modifier order.' if p['rpm'] is None else
                            'Unknown: damage changes with beam charge.' if raw.get('ChargeToDamageMultiplier') else
                            'Estimated cycle; also requires resolved damage for this target.')
    p['autoReloadDelay'] = props['AutoReloadDelay']
    # Bind timers to the consuming native class, not to coincidental properties.
    kind = ('charged burst' if 'ChargedBurstWeapon' in native else 'beam' if 'BeamFirearm' in native else
            'railgun' if 'RailgunItem' in native else 'double action' if 'DoubleActionFirearm' in native else
            'burst' if mode == 'burst' else 'bolt' if mode == 'boltaction' else 'ordinary')
    p['sequence'] = {'kind': kind, 'mode': mode, 'startup': raw.get('FirstChargeDelaySec', raw.get('FirstChargeDelay', 0)),
                     'extraCharge': raw.get('ChargeTimePerExtraShot', 0), 'minBurst': raw.get('MinBurstSize', 1),
                     'triggerADS': raw.get('TriggerDelayADS', 0), 'settleADS': raw.get('PostFireSettleDelayADS', 0),
                     'variableDamage': bool(raw.get('ChargeToDamageMultiplier'))}
    p['firingStatus'] = 'modifier-order-unresolved' if p['rpm'] is None else kind
