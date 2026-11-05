"""Read-only inventory of the Blender inspection model (run with blender --background --python)."""
import json
from pathlib import Path
import sys
import bpy

APP = Path(__file__).resolve().parents[1]
arc = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.open_mainfile(filepath=str(APP / f".cache/upstream/Stats/ARC/Models/{arc}.blend"), load_ui=False, use_scripts=False)


def plain(value):
    if hasattr(value, "to_dict"):
        return {key: plain(val) for key, val in value.to_dict().items()}
    if hasattr(value, "to_list"):
        return [plain(val) for val in value.to_list()]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


objects = []
for obj in bpy.data.objects:
    objects.append({"name": obj.name, "type": obj.type, "parent": obj.parent.name if obj.parent else None,
                    "hidden": obj.hide_get(), "hideRender": obj.hide_render,
                    "vertices": len(obj.data.vertices) if obj.type == "MESH" else None,
                    "faces": len(obj.data.polygons) if obj.type == "MESH" else None,
                    "materials": [m.name for m in obj.data.materials if m] if obj.type == "MESH" else [],
                    "groups": [g.name for g in obj.vertex_groups] if obj.type == "MESH" else [],
                    "properties": {key: plain(obj[key]) for key in obj.keys()}})
output = APP / ".cache/inventory"
output.mkdir(exist_ok=True, parents=True)
(output / f"{arc}.json").write_text(json.dumps({"objects": objects,
    "sceneProperties": {key: plain(bpy.context.scene[key]) for key in bpy.context.scene.keys()},
    "texts": {text.name: text.as_string() for text in bpy.data.texts},
    "materials": [{"name": m.name, "nodes": [{"name": n.name, "type": n.type,
       "image": n.image.name if n.type == "TEX_IMAGE" and n.image else None,
       "inputs": {i.name: str(i.default_value) for i in n.inputs if hasattr(i, "default_value") and not i.is_linked}}
       for n in m.node_tree.nodes], "links": [(l.from_node.name, l.from_socket.name, l.to_node.name, l.to_socket.name)
       for l in m.node_tree.links]} for m in bpy.data.materials if m.node_tree and not m.name.startswith("Stats")],
    "images": [{"name": i.name, "size": list(i.size), "packed": bool(i.packed_file)} for i in bpy.data.images]}, indent=2))
print(json.dumps({"arc": arc, "objects": len(objects), "meshObjects": len([o for o in objects if o["type"] == "MESH"]),
                  "texts": [t.name for t in bpy.data.texts], "inventory": str(output / f"{arc}.json")}))
