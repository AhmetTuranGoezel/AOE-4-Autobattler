"""Export every original-material assembly component as rigid selectable GLB parts."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import sys
import bpy
from mathutils import Matrix

APP = Path(__file__).resolve().parents[1]
arc = sys.argv[sys.argv.index('--') + 1]
source = APP / f'.cache/upstream/Stats/ARC/Models/{arc}.blend'
bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=False, use_scripts=False)


def original_view(obj):
    while obj:
        view = obj.get('stats_view', obj.get('stats_component_view'))
        if view is not None:
            return view == 'Default'
        obj = obj.parent
    return False


meshes = sorted([obj for obj in bpy.data.objects if obj.type == 'MESH' and original_view(obj)], key=lambda obj: obj.name)
if not meshes:
    raise ValueError(f'No original-material assembly geometry found for {arc}')
rig = next(obj.parent for obj in meshes if obj.parent and obj.parent.get('stats_view') == 'Default')
rigs = {obj.parent for obj in meshes}
if any(obj is None or obj.type != 'ARMATURE' for obj in rigs):
    raise ValueError('Assembly component without rigid skeleton needs an explicit mapping')
bone_records = {}
for skeleton in sorted(rigs, key=lambda obj: obj.name):
    for bone in skeleton.data.bones:
        if bone.name in bone_records:
            raise ValueError(f'Ambiguous cross-component bone identifier: {bone.name}')
        bone_records[bone.name] = {'id':bone.name, 'parent':bone.parent.name if bone.parent else None,
                                  'sourceRig':skeleton.name, 'properties':{k:str(bone[k]) for k in bone.keys()}}
included = set(meshes) | rigs
inventory = {'sourceObject':meshes[0].name, 'sourceRig':rig.name,
    'sourceComponents':[{'object':obj.name, 'rig':obj.parent.name, 'modelSource':obj.get('arc_source_mesh'),
                         'vertices':len(obj.data.vertices), 'faces':len(obj.data.polygons)} for obj in meshes],
    'vertices':sum(len(obj.data.vertices) for obj in meshes),
    'sourceFaces':sum(len(obj.data.polygons) for obj in meshes), 'bones':list(bone_records.values()),
    'excludedObjects':[{'name':obj.name, 'type':obj.type, 'reason':'Duplicate inspection view, legend, camera, light, or staging object'}
                       for obj in bpy.data.objects if obj not in included], 'parts':[]}
cache = APP / f'.cache/export/{arc}'
cache.mkdir(exist_ok=True, parents=True)
for name in ('ARC_STATS_DATA.json', 'BUILD_REPORT.json', 'STATIC_ASSEMBLY.json'):
    (cache / name).write_text(bpy.data.texts[name].as_string())
for image in bpy.data.images:
    if image.size[0] and image.size[1] and max(image.size) > 1024 and image.type == 'IMAGE':
        ratio = 1024 / max(image.size)
        image.scale(max(1,round(image.size[0]*ratio)),max(1,round(image.size[1]*ratio)))

bpy.ops.object.select_all(action='DESELECT')
exported = []
seen = set()
# All components use one reference transform, preserving their assembled placement.
unit = sum(rig.matrix_world.to_scale()) / 3
reference = Matrix.Diagonal((unit,unit,unit,1)) @ rig.matrix_world.inverted()
for mesh in meshes:
    owners = []
    for vertex in mesh.data.vertices:
        weights = [group for group in vertex.groups if group.weight > .00001]
        if len(weights) != 1 or abs(weights[0].weight-1) > .00001:
            raise ValueError(f'Ambiguous rigid owner: {mesh.name} vertex {vertex.index}')
        owners.append(mesh.vertex_groups[weights[0].group].name)
    faces = defaultdict(list)
    for face in mesh.data.polygons:
        owner = owners[face.vertices[0]]
        if any(owners[index] != owner for index in face.vertices):
            raise ValueError(f'Face spans logical parts: {mesh.name}/{face.index}')
        faces[owner].append(face)
    evaluated = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    posed = evaluated.to_mesh(preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
    assert len(posed.vertices) == len(mesh.data.vertices), 'Topology-changing modifier needs explicit handling'
    transform = reference @ mesh.matrix_world
    positions = [transform @ vertex.co for vertex in posed.vertices]
    materials = [slot.material for slot in mesh.material_slots]
    for part, polys in sorted(faces.items()):
        if part in seen:
            raise ValueError(f'Ambiguous cross-component surface identifier: {part}')
        seen.add(part)
        ids = sorted({index for poly in polys for index in poly.vertices})
        remap = {old:new for new,old in enumerate(ids)}
        data = bpy.data.meshes.new(f'{arc}:{part}')
        data.from_pydata([positions[index] for index in ids],[],[[remap[index] for index in poly.vertices] for poly in polys])
        for material in materials:
            data.materials.append(material)
        for old,new in zip(polys,data.polygons):
            new.material_index = old.material_index
            new.use_smooth = old.use_smooth
        for original_uv in mesh.data.uv_layers:
            uv = data.uv_layers.new(name=original_uv.name)
            for old,new in zip(polys,data.polygons):
                for old_loop,new_loop in zip(old.loop_indices,new.loop_indices):
                    uv.data[new_loop].uv = original_uv.data[old_loop].uv
        obj = bpy.data.objects.new(part,data)
        bpy.context.scene.collection.objects.link(obj)
        obj['partId'] = part
        obj['arcId'] = arc.lower()
        obj['mappingMethod'] = 'Rigid vertex group; all face vertices agree; original geometry, UVs and assembly placement preserved'
        obj['sourceObject'] = mesh.name
        obj.select_set(True)
        exported.append(obj)
        inventory['parts'].append({'id':part,'node':part,'sourceVertexGroup':part,'sourceObject':mesh.name,
            'sourceRig':mesh.parent.name,'vertices':len(ids),'faces':len(polys),
            'materialPrimitives':len({poly.material_index for poly in polys}),
            'sourceMaterialIndices':sorted({poly.material_index for poly in polys})})
    evaluated.to_mesh_clear()

output = APP / 'assets/models'
output.mkdir(exist_ok=True,parents=True)
target = output / f'{arc.lower()}.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,
    export_extras=True,export_animations=False,export_skins=False,export_morph=False,
    export_yup=True,export_image_format='WEBP',export_image_quality=80)
inventory['exportFaces'] = sum(part['faces'] for part in inventory['parts'])
assert inventory['exportFaces'] == inventory['sourceFaces']
inventory['glbBytes'] = target.stat().st_size
inventory['glbSha256'] = hashlib.sha256(target.read_bytes()).hexdigest()
(output / f'{arc.lower()}.mapping.json').write_text(json.dumps(inventory,indent=2)+'\n')
print(json.dumps({'arc':arc,'components':len(meshes),'mappedSurfaces':inventory['sourceFaces'],
                  'partsWithGeometry':len(exported),'glbBytes':inventory['glbBytes']}),flush=True)
