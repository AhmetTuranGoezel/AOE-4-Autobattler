"""Run with Blender --background --python tools/audit_spatial.py to audit original units."""
import json
from pathlib import Path
import bpy

APP = Path(__file__).resolve().parents[1]
results = {}
for name in ['Bastion', 'Rocketeer', 'Leaper']:
    bpy.ops.wm.open_mainfile(filepath=str(APP / f'.cache/upstream/Stats/ARC/Models/{name}.blend'), load_ui=False, use_scripts=False)
    rigs = [o for o in bpy.data.objects if o.type == 'ARMATURE' and o.get('stats_view') == 'Default']
    results[name.lower()] = {'source': {'file': f'Stats/ARC/Models/{name}.blend',
        'commit': json.loads((APP/'data/upstream-lock.json').read_text())['commit'], 'modelVersion': 'Unpack_2.2.0'},
        'sceneUnitSystem': bpy.context.scene.unit_settings.system,
        'sceneScaleLength': bpy.context.scene.unit_settings.scale_length,
        'rigs': [{'name': o.name, 'scale': list(o.matrix_world.to_scale())} for o in rigs],
        'modelUnitsPerMeter': None, 'status': 'unresolved',
        'reason': 'Export reference preserves rig scale, but the published Blender assembly has no authoritative Unreal-to-world calibration. User calibration is an explicit estimate, not a verified meter conversion.'}
(APP / 'data/spatial-calibration.json').write_text(json.dumps(results, indent=2)+'\n')
print(json.dumps(results))
