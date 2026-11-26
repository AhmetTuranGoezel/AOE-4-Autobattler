"""Import the pinned standard/level-I weapon roster and property-level evidence."""
import argparse
import re
import copy
import json
from build_data import APP, CACHE, SOURCES, DATA, COMMIT, read, write, primary


def source_path(reference):
    ref = reference.get('ObjectPath', '') if isinstance(reference, dict) else reference
    return 'Content/' + ref[6:].rsplit('.', 1)[0] + '.json' if ref.startswith('/Game/') else None


def resolve(path, seen=None):
    seen = set() if seen is None else seen
    if not path or path in seen or not (SOURCES / path).exists():
        return {}, {}, [path]
    seen.add(path)
    records = read(SOURCES / path)
    record = next((r for r in records if r.get('Name', '').startswith('Default__')), records[0] if records else {})
    generated = next((r for r in records if r.get('Type') == 'BlueprintGeneratedClass'), {})
    template = record.get('Template') or generated.get('Super') or generated.get('SuperStruct') or {}
    parent = source_path(template)
    props, evidence, missing = resolve(parent, seen) if parent else ({}, {}, [template.get('ObjectPath', '')+' / '+template.get('ObjectName', '')] if template else [])
    for key, value in record.get('Properties', {}).items():
        props[key] = value
        evidence[key] = primary(path, record['Name'] + '.Properties.' + key)
    return props, evidence, missing


def resolve_component(reference, seen=None):
    seen = set() if seen is None else seen
    path = source_path(reference)
    key = reference.get('ObjectPath', '')
    if not path or not (SOURCES/path).exists() or key in seen:
        return {'properties': {}, 'missing': [reference]}
    seen.add(key)
    records = read(SOURCES/path)
    index = int(key.rsplit('.', 1)[1])
    record = records[index] if index < len(records) else {}
    inherited = resolve_component(record['Template'], seen) if record.get('Template') else {'properties': {}, 'missing': []}
    return {'properties': {**inherited['properties'], **record.get('Properties', {})},
        'missing': inherited['missing'], 'source': primary(path, record.get('Name', '')+'.Properties / Template')}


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
    quality_fields = {'rpm': ('Fire Rate Modifier Set', 'add'), 'magazine': ('Clip Size Modifier Set', 'add'),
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
        levelled = '### Level I' in doc
        level_rules = {}
        for field, aliases in fields.items():
            key = next((k for k in aliases if k in props), None)
            value = props.get(key) if key else None
            ev = sources.get(key)
            raw_value = value
            if field in quality_fields and quality and levelled:
                modifier_name, operation = quality_fields[field]
                if modifier_name not in qprops and field == 'reloadTimeStat':
                    modifier_name = 'Reload Speed Modifier Set'
                if field == 'rpm' and name in ['Il Toro', 'Vulcano', 'Hullcracker']:
                    operation = 'fraction'
                modifiers = qprops.get(modifier_name)
                if modifiers and value is not None:
                    delta = modifiers[0]
                    value = value * (1 + delta) if operation == 'fraction' else value + delta
                    ev = {'status': 'calculated level-I', 'base': ev, 'quality': qevidence.get(modifier_name),
                        'rule': f'Level I uses array index 0; {operation} modifier; operation interpreted from ModifyAttributes metadata and maintainer tables (bytecode absent)', 'delta': delta}
                    level_rules[field] = {'base': raw_value, 'modifiers': modifiers, 'operation': operation, 'source': ev}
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
        weapon['weaponId'] = ident
        weapon['configId'] = 'standard-I' if levelled else 'standard'
        weapon['configuration'] = 'Level I' if levelled else 'Standard'
        weapon['qualityRules'] = level_rules
        weapon['rawProperties'] = props
        weapon['penetration'] = {'perHitMultiplier': props.get('DamageMultiplierPerPenetratedHit'),
            'eligibility': None, 'reason': 'Native penetration hit eligibility / collision recipient resolution is not published.',
            'source': sources.get('DamageMultiplierPerPenetratedHit')}
        if name == 'Jupiter' and weapon['penetration']['perHitMultiplier'] is None:
            weapon['penetration'].update(perHitMultiplier=0.75, source={'status': 'maintainer-recovered script value', 'file': 'Stats/Weapons/Jupiter.md', 'property': 'Firing, reload and impact details / Damage multiplier per penetrated hit'})
        weapon['effects'] = projectile.get('ImpactEffects', [])
        if channel == 'explosive':
            weapon['blast'] = {'radiusMeters': 1, 'status': 'maintainer-reported native targeting default',
                'source': {'file': f'Stats/Weapons/{name}.md', 'property': 'Explosive effect / 1 m'},
                'targeting': [e.get('TargetType') for e in weapon['effects']], 'curve': weapon.get('radialCurve', [])}
        for i in range(1, 4) if levelled else []:
            upgraded = copy.deepcopy(weapon)
            upgraded.update(id=f'{ident}:level-{i+1}', configId=f'level-{i+1}', configuration=f'Level {["I", "II", "III", "IV"][i]}', levelLabel=['I', 'II', 'III', 'IV'][i])
            for field, rule in level_rules.items():
                delta = rule['modifiers'][i]
                val = rule['base'] * (1 + delta) if rule['operation'] == 'fraction' else rule['base'] + delta
                (upgraded['performance'] if field in performance else upgraded)[field] = val
                destination_evidence = upgraded['performance']['evidence'] if field in performance else upgraded['evidence']
                destination_evidence[field] = {**rule['source'], 'delta': delta, 'qualityIndex': i, 'status': 'calculated quality level', 'rule': f'Quality array index {i}; {rule["operation"]} operation, maintainer-recovered interpretation'}
            output.append(upgraded)
        # Only referenced, exported configurations are imported, not synthetic upgrade combinations.
        for config_path in sorted(path.parent.glob('Ascended/**/BP_Item_*.json')):
            config_props, config_evidence, config_missing = resolve(config_path.relative_to(SOURCES).as_posix())
            if not config_props.get('AppliedItemUpgrades'):
                continue
            upgraded = copy.deepcopy(weapon)
            # The level-IV baseline is independent of the preceding permutation.
            if levelled:
                upgraded = copy.deepcopy(next(w for w in output if w['id'] == f'{ident}:level-4'))
            labels_config, upgrades = [], []
            for ref in config_props['AppliedItemUpgrades']:
                upath = source_path(ref)
                up, _, _ = resolve(upath)
                modpath = source_path(up.get('WeaponMod', {}))
                mod, _, _ = resolve(modpath) if modpath else ({}, {}, [])
                upgrades.append({'source': primary(upath, 'Properties'), 'modifierSource': primary(modpath, 'Properties.ModData') if modpath else None, 'properties': up, 'modifier': mod})
                label = up.get('DisplayName', {}).get('SourceString')
                if label and 'Ascended' not in ref.get('ObjectName', ''):
                    labels_config.append(label)
            suffix = config_path.stem.removeprefix('BP_Item_' + ident + '_')
            upgraded.update(id=ident+':'+suffix, configId=suffix, configuration='Amplified' + (' / ' + ' + '.join(labels_config) if labels_config else ''), upgrades=upgrades,
                blueprintSource=primary(config_path.relative_to(SOURCES).as_posix(), 'Default properties; inherited level-IV quality'), rawProperties=config_props, missingInheritance=config_missing)
            upgraded['projectiles'] = sum(p['Projectiles'] for p in config_props['MultiShot']) if config_props.get('MultiShot') else 1
            upgraded['projectilesEvidence'] = config_evidence.get('MultiShot') or weapon['projectilesEvidence']
            for field, aliases in fields.items():
                key = next((k for k in aliases if k in config_props and config_props[k] != props.get(k)), None)
                if key:
                    (upgraded['performance'] if field in performance else upgraded)[field] = config_props[key]
                    upgraded['evidence'][field] = config_evidence[key]
            baked_alias = {'PhysicalDamage': 'baseDamage', 'ClipSize': 'magazine', 'FireRate': 'rpm', 'ReloadTime': 'reloadTimeStat', 'AiArmorDamageMultiplier': 'armorMultiplier', 'AIWeakSpotDamageMultiplier': 'weakpointMultiplier'}
            for upgrade in upgrades:
                mod = upgrade['modifier'].get('ModData', {})
                for key, delta in mod.get('BakedModifiersDelta', {}).items():
                    field = baked_alias.get(key)
                    if not field or not isinstance(delta, dict):
                        continue
                    # Serialized permutation overrides take precedence; do not double-apply generated values.
                    if any(config_props.get(k) != props.get(k) for k in fields[field] if k in config_props):
                        continue
                    destination = upgraded['performance'] if field in performance else upgraded
                    if not mod.get('bHasGeneratedBakedModifiers', False):
                        # Cached deltas are not active unless the flag is enabled.
                        # Graph temporaries are metadata, not recovered executable bytecode.
                        upgrade.setdefault('ignoredInactiveBakedFields', []).append(key)
                        continue
                    if delta.get('Add', 0) and (delta.get('AddMultiply', 1) != 1 or delta.get('Multiply', 1) != 1):
                        destination[field] = None
                        upgraded['evidence'][field] = {'status': 'unresolved mixed modifier operation order', 'source': upgrade['modifierSource'], 'delta': delta}
                        continue
                    if destination.get(field) is not None:
                        destination[field] = (destination[field] + delta.get('Add', 0)) * delta.get('AddMultiply', 1) * delta.get('Multiply', 1)
                    upgraded['evidence'][field] = {'status': 'calculated baked modifier; applied once', 'source': upgrade['modifierSource'], 'delta': delta, 'nativeConsumerUnavailable': True}
            projectile_config_path = source_path(config_props.get('ProjectileOverride', {}))
            if projectile_config_path:
                projectile_config, _, _ = resolve(projectile_config_path)
                upgraded['effects'] = projectile_config.get('ImpactEffects', [])
                upgraded['projectileSource'] = primary(projectile_config_path, 'Default properties / inherited templates')
                if channel == 'explosive':
                    magnitudes = [m['Magnitude'] for e in upgraded['effects'] for m in e.get('DamageEffect', {}).get('Modifiers', []) if m.get('SetByCaller', {}).get('TagName') == 'Attribute.Damage.Explosive']
                    upgraded['baseDamage'] = magnitudes[0] if len(magnitudes) == 1 else None
                    upgraded['evidence']['baseDamage'] = primary(projectile_config_path, 'Default.Properties.ImpactEffects.DamageEffect.Modifiers[Attribute.Damage.Explosive].Magnitude')
                if projectile_config.get('ImpactWorldItem'):
                    fire_path = source_path(projectile_config['ImpactWorldItem'])
                    fire, fire_sources, fire_missing = resolve(fire_path)
                    effect_path = source_path(fire.get('GameplayEffect', {}))
                    effect, effect_sources, effect_missing = resolve(effect_path)
                    if effect.get('Damage'):
                        upgraded['burn'] = {'lifetime': fire.get('Lifetime'), 'applicationInterval': fire.get('ApplyGameplayEffectTickRate'),
                            'damagePerTick': effect['Damage'][0]['Value'], 'tickInterval': effect.get('Period', {}).get('Value'),
                            'duration': effect.get('DurationMagnitude', {}).get('ScalableFloatMagnitude', {}).get('Value'),
                            'immediateTick': effect.get('bExecutePeriodicEffectOnApplication'), 'stackLimit': effect.get('StackLimitCount'),
                            'stackingType': effect.get('StackingType'), 'periodReset': effect.get('StackPeriodResetPolicy'),
                            'refreshPolicy': effect.get('StackDurationRefreshPolicy'), 'targetIdentity': None,
                            'ignoreHitMultipliers': effect.get('bIgnoreHitDamageMultipliers'),
                            'fireEvidence': fire_sources, 'effectEvidence': effect_sources, 'missing': fire_missing + effect_missing,
                            'reason': 'PhysicsSpreadEffectWorldItem and PioneerNoAttributeDamageEffect native implementations absent; target identity, overlap and omitted duration-refresh policy unresolved.'}
                for hit_effect in upgraded['effects'] if channel != 'explosive' else []:
                    status_path = source_path(hit_effect.get('DamageEffect', {}).get('GameplayEffect', {}))
                    status, status_sources, status_missing = resolve(status_path) if status_path else ({}, {}, [])
                    if status.get('Damage'):
                        upgraded['burn'] = {'lifetime': None, 'applicationInterval': None,
                            'damagePerTick': status['Damage'][0]['Value'], 'tickInterval': status.get('Period', {}).get('Value'),
                            'duration': status.get('DurationMagnitude', {}).get('ScalableFloatMagnitude', {}).get('Value'),
                            'immediateTick': status.get('bExecutePeriodicEffectOnApplication'), 'stackLimit': status.get('StackLimitCount'),
                            'stackingType': status.get('StackingType'), 'periodReset': status.get('StackPeriodResetPolicy'),
                            'refreshPolicy': status.get('StackDurationRefreshPolicy'), 'targetIdentity': None,
                            'ignoreHitMultipliers': hit_effect.get('bIgnoreHitDamageMultipliers'),
                            'effectEvidence': status_sources, 'missing': status_missing,
                            'reason': 'Hit-result targeting; no ground-fire lifetime. One status application per shot to the recipient; native duration-refresh default / recipient identity unresolved.'}
            doc_rows = [line for line in doc.splitlines() if line.startswith('| ') and f'/{config_path.stem}.json)' in line]
            if not doc_rows:
                doc_rows = [line for label in labels_config for line in doc.splitlines() if line.startswith('| '+label+' |')]
            reported_fields = {'baseDamage': 'Body damage / projectile', 'magazine': 'Magazine', 'rpm': 'Fire rate (RPM)',
                'reloadTimeStat': 'Reload stat (s)', 'armorMultiplier': 'ARC armor multiplier',
                'weakpointMultiplier': 'ARC weak-point multiplier', 'armorPropagationMultiplier': 'ARC armor propagation multiplier'}
            baseline = next(w for w in output if w['id'] == f'{ident}:level-4') if levelled else weapon
            for line in doc_rows:
                stats = line.split('|')[2].replace('\u2212', '-')
                ambiguity = re.search(r'Fire rate ([0-9.]+) or ([0-9.]+) RPM \(operation order unverified\)', stats)
                if ambiguity:
                    upgraded['performance']['rpm'] = None
                    upgraded['performance']['evidence']['rpm'] = {'status': 'unresolved mixed modifier operation order',
                        'file': f'Stats/Weapons/{name}.md', 'property': line.split('|')[1].strip()+' / Fire rate',
                        'candidates': [float(ambiguity[1]), float(ambiguity[2])], 'commit': COMMIT}
                for field, label in reported_fields.items():
                    match = re.search(re.escape(label)+r' \*\*([+-][0-9.]+)', stats)
                    if not match or any(config_props.get(k) != props.get(k) for k in fields[field] if k in config_props):
                        continue
                    destination = upgraded['performance'] if field in performance else upgraded
                    base = (baseline['performance'] if field in performance else baseline).get(field)
                    destination[field] = base + float(match[1]) if base is not None else None
                    upgraded['evidence'][field] = {'status': 'calculated from maintainer-recovered modifier graph; not serialized baked data',
                        'file': f'Stats/Weapons/{name}.md', 'property': line.split('|')[1].strip()+' / '+label,
                        'commit': COMMIT, 'delta': float(match[1]), 'baseline': base,
                        'reason': 'Inactive cached delta ignored; ModifyWeaponAttributes bytecode is absent. Maintainer interpretation is secondary.'}
            timing = upgraded['performance']
            timing['burstSize'] = config_props.get('BurstSize', timing['burstSize'])
            timing['charge'] = {k: v for k, v in config_props.items() if re.search(r'FirstChargeDelay|ChargeTimerDuration|Windup', k)}
            timing['reloadConfig'] = {k: v for k, v in config_props.items() if re.search(r'Reload|OneAmmo', k)}
            timing['firingStatus'] = 'configured-cadence' if (timing.get('rpm') or 0) > 0 and timing['burstSize'] == 1 and not timing['charge'] and not (timing.get('cooldown') or 0) and (timing.get('magazine') or 0) > 1 else 'native-cycle-unresolved'
            if config_props.get('HitsForFullDamage'):
                upgraded['damagePath'] = 'hit-normalized-unresolved'
            output.append(upgraded)
        coverage.append({'name': name, 'status': 'imported', 'damagePath': damage_path, 'timing': timing_status, 'reload': 'unavailable', 'conflicts': conflicts})
    for weapon in output:
        weapon['sourceSnapshot'] = {'commit': COMMIT, 'gameVersion': '2.4.0 Steam / CL1438640 (archive label)'}
        weapon['componentTemplates'] = {k: resolve_component(v) for k, v in weapon['rawProperties'].items() if isinstance(v, dict) and v.get('ObjectPath') and any(t in k for t in ['ProjectileMovement', 'Mesh', 'RootComponent'])}
        psource = weapon.get('projectileSource')
        if psource:
            ppath = psource['file'].removeprefix('Stats/Sources/PioneerGame/')
            projectile, pevidence, pmissing = resolve(ppath)
            weapon['projectileMechanics'] = {'properties': projectile, 'evidence': pevidence, 'missing': pmissing,
                'components': {k: resolve_component(v) for k,v in projectile.items() if isinstance(v,dict) and v.get('ObjectPath') and k in ['ProjectileMovement','Mesh']}}
        weapon['targetingDefinitions'] = []
        for effect in weapon.get('effects', []):
            target = effect.get('TargetType', {})
            tpath = source_path(target)
            tprops, tsources, tmissing = resolve(tpath) if tpath else ({}, {}, [target])
            weapon['targetingDefinitions'].append({'reference': target, 'properties': tprops,
                'source': primary(tpath, 'Default properties / native sphere defaults omitted') if tpath else None, 'evidence': tsources, 'missing': tmissing})
        # Config overrides may have changed firing/reload behavior; retain its actual inputs.
        if any(weapon['evidence'].get(field, {}).get('status', '').startswith('unresolved') for field in ['rpm', 'magazine', 'baseDamage'] if weapon['evidence'].get(field)):
            weapon['performance']['firingStatus'] = 'modifier-graph-unresolved'
    technical_fields = ['rawProperties', 'componentTemplates', 'projectileMechanics', 'targetingDefinitions', 'upgrades', 'qualityRules']
    write(DATA / 'weapon-evidence.json', {'commit': COMMIT, 'profiles': {w['id']: {key: w[key] for key in technical_fields if key in w} for w in output}})
    runtime = [{**{k:v for k,v in w.items() if k not in technical_fields}, 'technicalEvidence': 'data/weapon-evidence.json#'+w['id']} for w in output]
    (DATA / 'weapons.json').write_text(json.dumps(runtime, separators=(',', ':'), ensure_ascii=True)+'\n', encoding='utf-8', newline='\n')
    write(DATA / 'weapon-coverage.json', {'configurationCount': len(output),
        'configurationEvidence': [{'id': w['id'], 'configuration': w['configuration'], 'sources': w['blueprintSource'],
            'unresolvedModifiers': [u['modifierSource'] for u in w.get('upgrades', []) if u.get('ignoredInactiveBakedFields')],
            'firingStatus': w['performance']['firingStatus'], 'reloadStatus': w['performance']['sustainedStatus']} for w in output],
        'scope': '26 documented weapons; quality levels and exported Amplified permutations. Unpublished modifier bytecode and native timing consumers remain unresolved.', 'weapons': coverage})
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
