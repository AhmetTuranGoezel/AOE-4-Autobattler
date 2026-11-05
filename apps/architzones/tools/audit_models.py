"""Inventory all original-material geometry components without running embedded scripts."""
import json
from pathlib import Path
import sys
import bpy

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
from arc_registry import ARCS


def default_view(obj):
    while obj:
        value = obj.get('stats_view', obj.get('stats_component_view'))
        if value is not None:
            return value == 'Default'
        obj = obj.parent
    return False


result = []
for arc in ARCS:
    bpy.ops.wm.open_mainfile(filepath=str(TOOLS.parent / f'.cache/upstream/Stats/ARC/Models/{arc}.blend'), use_scripts=False, load_ui=False)
    meshes = [obj for obj in bpy.data.objects if obj.type == 'MESH' and default_view(obj)]
    result.append({'arc':arc, 'meshes':[{'name':obj.name, 'parent':obj.parent.name if obj.parent else None,
        'vertices':len(obj.data.vertices), 'faces':len(obj.data.polygons), 'groups':[g.name for g in obj.vertex_groups],
        'properties':{k:str(obj[k]) for k in obj.keys()}} for obj in meshes]})
output = TOOLS.parent / '.cache/inventory/catalog.json'
output.parent.mkdir(parents=True, exist_ok=True)
output.write_text(json.dumps(result,indent=2)+'\n')
(TOOLS.parent / 'data/model-inventory.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps([{'arc':r['arc'], 'components':len(r['meshes']), 'faces':sum(m['faces'] for m in r['meshes'])} for r in result]),flush=True)
