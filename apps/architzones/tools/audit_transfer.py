"""Audit source-level health/transfer evidence and missing inheritance, without inventing native consumers."""
from build_data import DATA, SOURCES, read, write, primary
from weapon_catalog import source_path


def refs(value):
    if isinstance(value, dict):
        if 'ObjectPath' in value:
            yield value
        for child in value.values():
            yield from refs(child)
    elif isinstance(value, list):
        for child in value:
            yield from refs(child)


def audit():
    report = {'nativeConsumers': ['UPioneerDamageCalculation::ConsumeDamageWithPerPartResistance',
        'HealthGroupService runtime recipient resolution', 'PioneerGame/Script/PrecompiledScript.Cache (not published)'], 'arcs': {}}
    for entry in read(DATA / 'catalog.json')['arcs']:
        arc = read(DATA / f'{entry["id"]}.json')
        paths = set()
        for part in arc['parts']:
            for source in [part.get('tagSource'), part.get('resistanceSource')]:
                if source and source.get('file', '').startswith('Stats/Sources/PioneerGame/'):
                    paths.add(source['file'].removeprefix('Stats/Sources/PioneerGame/'))
        for component in arc['components']:
            paths.add(component['source']['file'].removeprefix('Stats/Sources/PioneerGame/'))
        gaps = set()
        inheritance = []
        for path in sorted(paths):
            if not (SOURCES/path).exists():
                continue
            for record in read(SOURCES/path):
                for key in ['Template', 'Super', 'SuperStruct']:
                    ref = record.get(key)
                    if ref:
                        target = source_path(ref)
                        available = bool(target and (SOURCES/target).exists())
                        inheritance.append({'source': primary(path, record['Name']+'.'+key), 'reference': ref, 'available': available})
                        if not available:
                            gaps.add(ref['ObjectPath'] + ' / ' + ref.get('ObjectName', ''))
        health = [c for c in arc['components'] if any(t in c['type'].lower() for t in ['health', 'damage', 'destruct', 'stun'])]
        report['arcs'][entry['id']] = {'sourcesInspected': sorted(paths), 'inheritance': inheritance,
            'missingInheritance': sorted(gaps), 'healthComponents': health, 'healthGroups': arc['healthGroups'],
            'resolvedVisualPools': [p['id'] for p in arc['parts'] if p['healthPool']['kind'] == 'shared-frame'],
            'conclusion': 'Health assignments, group queries and explicit destruction/stun destinations are available. No complete numeric main-health transfer consumer is published; armor propagation alone does not establish that transfer.'}
        reason = 'Transfer consumer unavailable: UPioneerDamageCalculation::ConsumeDamageWithPerPartResistance / unpublished PrecompiledScript.Cache. Missing base/template references and recovered health-group rules are recorded in data/transfer-audit.json.'
        for part in arc['parts']:
            part['frameTransfer'] = {'factor': None, 'status': 'unresolved after source/inheritance audit',
                'reason': reason, 'audit': 'data/transfer-audit.json#'+entry['id'],
                'sources': [c['source'] for c in health],
                'armorPropagationIsNotTransferFactor': True}
        write(DATA/f'{entry["id"]}.json', arc)
    write(DATA/'transfer-audit.json', report)
    return report


if __name__ == '__main__':
    result = audit()
    print('Audited', len(result['arcs']), 'ARC source bundles; native numeric transfer remains unresolved.')
