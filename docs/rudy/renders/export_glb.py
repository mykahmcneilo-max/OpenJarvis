"""B4 (2026-12-07): export the RUDY building shell and every hero prop as glb for the app.
Builds the scene from blender_endstate.py (no renders), then writes to
frontend/public/rudy/models/buildings/:
  shell.glb            shared cream open-front shell (plate, back wall, left wall, trim caps, sign plate)
  shell-glass-tall.glb Exec tower variant (glass walls, 9 high)
  <key>.glb            hero prop for each building, origin = room centre on the desk (floor top at y=0.3)
  modelhq.glb          the whole Model HQ dome (plate, dome, cots, clocks, booths, bracket)
  index.json           file list + shell size for the B2 shell component
Bots, sign text and lights are left out: the app draws labels and places bots itself.
Units: Blender metres, glTF Y-up (Blender Z becomes glTF Y). Shell footprint 9 x 7, walls 5.5 high.
Run: blender -b --factory-startup --python docs/rudy/renders/export_glb.py
"""
import bpy, json, os

os.environ["RUDY_NO_RENDER"] = "1"
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(REPO, "frontend", "public", "rudy", "models", "buildings")
os.makedirs(OUT, exist_ok=True)
g = {"__name__": "rudy_endstate"}
exec(open(os.path.join(HERE, "blender_endstate.py"), encoding="utf-8").read(), g)
ROOMS = g["ROOMS"]
SHELL = ("_plate", "_back", "_left", "_capb", "_capl", "_sign")


def meshes(root):
    return [o for o in root.children_recursive if o.type == "MESH"]


def export(objs, name, root):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    keep = root.location.copy(); root.location = (0, 0, 0); bpy.context.view_layer.update()
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_lights=False, export_cameras=False)
    root.location = keep
    return {"file": name + ".glb", "objects": len(objs), "kb": round(os.path.getsize(path) / 1024)}


index = {"units": "metres, glTF Y-up", "shell": {"footprint": [9, 7], "wallHeight": 5.5, "floorTop": 0.3,
         "openSides": "front (-Z in glTF) and right (+X)"}, "files": {}}
cmd = ROOMS["command"]
index["files"]["shell"] = export([o for o in meshes(cmd) if o.name.endswith(SHELL)], "shell", cmd)
ex = ROOMS["exec"]
index["files"]["shell-glass-tall"] = export([o for o in meshes(ex) if o.name.endswith(SHELL)], "shell-glass-tall", ex)
for key, root in ROOMS.items():
    objs = meshes(root) if key == "modelhq" else [o for o in meshes(root) if not o.name.endswith(SHELL)]
    index["files"][key] = export(objs, key, root)
with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
    json.dump(index, f, indent=1)
print("EXPORTED", len(index["files"]), "glb to", OUT)
