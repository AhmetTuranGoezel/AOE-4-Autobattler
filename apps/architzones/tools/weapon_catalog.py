"""Import the pinned standard/level-I weapon roster and property-level evidence."""
import argparse
import re
from build_data import APP, CACHE, SOURCES, DATA, read, write, primary


def source_path(reference):
    ref = reference.get('ObjectPath', '') if isinstance(reference, dict) else reference
    return 'Content/' + ref[6:].rsplit('.', 1)[0] + '.json' if ref.startswith('/Game/') else None


def resolve(path, seen=None):
    seen = set() if seen is None else seen
    if not path or path in seen or not (SOURCES / path).exists():
        return {}, {}, [path]
    seen.add(path)
    record = next((r for r in read(SOURCES / path) if r.get('Name', '').startswith('Default__')), {})
    template = record.get('Template', {})
    parent = source_path(template)
    props, evidence, missing = resolve(parent, seen) if parent else ({}, {}, [template['ObjectPath']] if template else [])
    for key, value in record.get('Properties', {}).items():
        props[key] = value
        evidence[key] = primary(path, record['Name'] + '.Properties.' + key)
    return props, evidence, missing


def documented_weapons():
    for doc in sorted((CACHE / 'Stats/Weapons').glob('*.md')):
        text = doc.read_text(encoding='utf-8')
        match = re.search(r'\*\*Game ID:\*\* `([^`]+)`', text)
        if match:
            yield doc.stem, match[1], text


def doc_stat(text, label):
    section = re.split(r'### (?:Level II|Amplified|Direct physical|Firing,)', text)[0]
    match = re.search(r'\| ' + re.escape(label) + r' \| ([0-9.]+)', section)
    return float(match[1]) if match else None


def display_info(ident, name):
    path = next(SOURCES.rglob(f'DA_UIMetaData_{ident}.json'), None)
    if not path:
        return {'ammoType': None, 'arcPenetration': None, 'displayEvidence': {}}
    records = [r for r in read(path) if r.get('Properties', {}).get('ItemName', {}).get('SourceString') == name]
    record = next((r for r in records if r['Properties'].get('UpgradeLevel') == 1), None)
    record = record or next((r for r in records if r['Properties'].get('UpgradeLevel', 0) == 0), records[0] if records else {})
    props = record.get('Properties', {})
    icon = props.get('TinyIcon', {}).get('AssetPathName', '')
    ammo = re.search(r'T_UI_Ammo_([A-Za-z]+)', icon)
    i = next((i for i, t in enumerate(props.get('Traits', [])) if t.get('HeaderText', {}).get('Key') == 'ID_ITEMSTATS_STATIC_ARCARMOREFFICIENCY'), None)
    trait = props['Traits'][i] if i is not None else {}
    prefix = record.get('Name', '') + '.Properties.'
    relative = path.relative_to(SOURCES).as_posix()
    return {'ammoType': ammo.group(1) if ammo else None, 'arcPenetration': trait.get('DescriptionText', {}).get('SourceString'),
        'displayRecord': record.get('Name'), 'displayLevel': props.get('UpgradeLevel'),
        'displayEvidence': {'ammoType': primary(relative, prefix+'TinyIcon.AssetPathName') if ammo else None,
            'arcPenetration': primary(relative, prefix+f'Traits[{i}].DescriptionText.SourceString') if trait else None}}


def build_catalog():
    output, coverage = [], []
    fields = {'baseDamage': ('BasePhysicalDamage',), 'armorMultiplier': ('AiArmorDamageMultiplier',),
        'weakpointMultiplier': ('AIWeakSpotDamageMultiplier', 'AiWeakpointDamageMultiplier'),
        'armorPropagationMultiplier': ('AiArmorPropagationMultiplier',), 'rpm': ('BaseFireRate',),
        'magazine': ('BaseClipSize',), 'reloadTimeStat': ('BaseReloadTime',), 'cooldown': ('BaseCooldownTime',)}
    labels = {'baseDamage': 'Body damage / projectile', 'armorMultiplier': 'ARC armor multiplier',
        'weakpointMultiplier': 'ARC weak-point multiplier', 'armorPropagationMultiplier': 'ARC armor propagation multiplier',
        'rpm': 'Fire rate (RPM)', 'magazine': 'Magazine', 'reloadTimeStat': 'Reload stat (s)', 'cooldown': 'Cooldown (s)'}
    quality_fields = {'rpm': ('Fire Rate Modifier Set', 'fraction'), 'magazine': ('Clip Size Modifier Set', 'add'),
        'reloadTimeStat': ('Reload Time Modifier Set', 'add'), 'cooldown': ('Cooldown Modifier Set', 'add')}
    for name, ident, doc in documented_weapons():
        path = next(SOURCES.rglob(f'BP_Item_{ident}.json'), None)
        if not path:
            coverage.append({'name': name, 'status': 'unavailable', 'reason': 'No weapon blueprint in pinned archive'})
            continue
        props, sources, missing = resolve(path.relative_to(SOURCES).as_posix())
        quality = next((source_path(v) for k, v in props.items() if k.startswith('FixedWeaponQu') and source_path(v)), None)
        qprops, qevidence, _ = resolve(quality) if quality else ({}, {}, [])
        assumptions, evidence, values, conflicts = [], {}, {}, []
        for field, aliases in fields.items():
            key = next((k for k in aliases if k in props), None)
            value = props.get(key) if key else None
            ev = sources.get(key)
            if field in quality_fields and quality:
                modifier_name, operation = quality_fields[field]
                modifiers = qprops.get(modifier_name)
                if modifiers and value is not None:
                    delta = modifiers[0]
                    value = value * (1 + delta) if operation == 'fraction' else value + delta
                    ev = {'status': 'calculated level-I', 'base': ev, 'quality': qevidence.get(modifier_name),
                        'rule': f'Level I uses array index 0; {operation} modifier', 'delta': delta}
            reported = doc_stat(doc, labels[field])
            if value is None and reported is not None:
                value = reported
                assumptions.append({'field': field, 'value': value, 'status': 'maintainer-reported inherited script default',
                    'file': f'Stats/Weapons/{name}.md', 'reason': 'Published native defaults/operation code are incomplete.'})
            elif value is not None and reported is not None and abs(value - reported) > 1e-5:
                conflicts.append({'field': field, 'primaryLevelI': value, 'maintainerLevelI': reported, 'status': 'unresolved; excluded from performance'})
            values[field] = value
            evidence[field] = ev
        count = sum(p['Projectiles'] for p in props['MultiShot']) if props.get('MultiShot') else 1
        curve_path = source_path(props.get('DamageFalloff', {}))
        curve = read(SOURCES / curve_path)[0]['Properties']['FloatCurve']['Keys'] if curve_path and (SOURCES/curve_path).exists() else []
        channel, damage_path = 'physical', 'projectile'
        projectile_path = source_path(props.get('ProjectileOverride', {}))
        projectile, projectile_evidence, _ = resolve(projectile_path) if projectile_path else ({}, {}, [])
        if ident.startswith('Launcher_'):
            channel, damage_path = 'explosive', 'full-exposure-scenario'
            magnitudes = []
            for effect in projectile.get('ImpactEffects', []):
                for mod in effect.get('DamageEffect', {}).get('Modifiers', []):
                    if mod.get('SetByCaller', {}).get('TagName') == 'Attribute.Damage.Explosive':
                        magnitudes.append(mod.get('Magnitude'))
            values['baseDamage'] = magnitudes[0] if len(magnitudes) == 1 else None
            evidence['baseDamage'] = primary(projectile_path, 'Properties.ImpactEffects.DamageEffect.Modifiers[Attribute.Damage.Explosive].Magnitude') if values['baseDamage'] is not None else None
        if props.get('HitsForFullDamage'):
            damage_path = 'hit-normalized-unresolved'
        burst = props.get('BurstSize')
        if burst is None:
            burst = int(doc_stat(doc, 'Shots per burst') or 1)
        charge = {k: v for k, v in props.items() if re.search(r'FirstChargeDelay|ChargeTimerDuration|Windup', k)}
        timing_status = 'configured-cadence'
        if burst > 1:
            timing_status = 'burst-cycle-unresolved'
        elif charge or values['cooldown'] is not None and values['cooldown'] > 0:
            timing_status = 'charge-or-cooldown-cycle-unresolved'
        elif values['magazine'] is not None and values['magazine'] <= 1:
            timing_status = 'single-round-reload-cycle-unresolved'
        if any(c['field'] in ['rpm', 'magazine'] for c in conflicts):
            timing_status = 'level-I-conflict'
        reload_style = 'loop' if props.get('bLoopingReloads') else 'partial/animation' if props.get('bPartialReload') else 'native defaults unresolved'
        reload_config = {k: v for k, v in props.items() if re.search(r'LoopingReload|PartialReload|bPartialReload|bLoopingReloads|BaseReloadTime|OneAmmoReloads', k)}
        performance = {'rpm': values.pop('rpm'), 'magazine': values.pop('magazine'), 'reloadTimeStat': values.pop('reloadTimeStat'),
            'cooldown': values.pop('cooldown'), 'burstSize': burst, 'charge': charge, 'firingStatus': timing_status,
            'reloadStyle': reload_style, 'reloadConfig': reload_config, 'reloadCycleSeconds': None,
            'sustainedStatus': 'Exact end-to-end reload cycle is not established; BaseReloadTime is not a verified cycle.',
            'evidence': {k: evidence.pop(k) for k in ['rpm', 'magazine', 'reloadTimeStat', 'cooldown']}}
        weapon = {'id': ident, 'name': name, 'configuration': 'Standard level I; no attachments or skills',
            'levelLabel': 'I' if '### Level I' in doc else 'Standard', **values, **display_info(ident, name),
            'projectiles': count, 'projectilesEvidence': sources.get('MultiShot') or {'status': 'maintainer-reported native default', 'value': 1},
            'channel': channel, 'damagePath': damage_path, 'performance': performance,
            'curve': curve, 'curveSource': primary(curve_path, 'Properties.FloatCurve.Keys') if curve else None,
            'evidence': evidence, 'assumptions': assumptions, 'missingInheritance': missing, 'conflicts': conflicts,
            'documentation': f'Stats/Weapons/{name}.md', 'configurations': ['standard-I'],
            'blueprintSource': primary(path.relative_to(SOURCES).as_posix(), 'Default properties and inherited templates'),
            'qualitySource': primary(quality, 'Level-I modifier arrays / ModifyAttributes metadata') if quality else None,
            'projectileSource': primary(projectile_path, 'Default properties') if projectile_path else None}
        if channel == 'explosive':
            radial = next(SOURCES.rglob(f'Curve_RadialDamageFalloff_{ident}.json'), None)
            weapon['radialCurve'] = read(radial)[0]['Properties']['FloatCurve']['Keys'] if radial else []
            weapon['radialNote'] = 'Full exposure scenario only; blast targeting, radial exposure and live explosive setting remain unresolved.'
        output.append(weapon)
        coverage.append({'name': name, 'status': 'imported', 'damagePath': damage_path, 'timing': timing_status, 'reload': 'unavailable', 'conflicts': conflicts})
    write(DATA / 'weapons.json', output)
    write(DATA / 'weapon-coverage.json', {'configuration': 'Level I where levelled; standard unlevelled otherwise',
        'scope': 'All 26 standard profiles in pinned Stats/Weapons; no Amplified or attachments', 'weapons': coverage})
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--audit', action='store_true')
    args = parser.parse_args()
    if args.audit:
        for name, ident, _ in documented_weapons():
            path = next(SOURCES.rglob(f'BP_Item_{ident}.json'))
            props, _, _ = resolve(path.relative_to(SOURCES).as_posix())
            fields = {k: v for k, v in props.items() if re.search(r'BasePhysical|BaseFireRate|BaseReloadTime|BaseClipSize|FiringMode|BurstSize|Cooldown|Charge|Windup|LoopingReload|bPartial|PartialReloadAnimation|HitsForFull|AiArmor|AIWeak', k)}
            print(name, fields)
    else:
        result = build_catalog()
        print(f'Imported {len(result)} standard/level-I weapons')
        for weapon in result:
            print(weapon['name'], weapon['baseDamage'], weapon['projectiles'], weapon['performance']['rpm'], weapon['performance']['magazine'], weapon['conflicts'])


if __name__ == '__main__':
    main()
