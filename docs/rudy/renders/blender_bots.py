"""LOOK-3 (2026-12-07): RUDY bots on the one shared rig (docs/rudy/studio-bot.glb).
Every bot = the studio bot + a black screen-face visor with glowing pixel eyes + costume pieces.
Costumes come from the sketch sheets: concepts/model-bots-lineup.jpg, local-bots-anime.jpg, crew-anime.jpg
(including the redo notes: security guard, quartermaster and engineer get bigger, readable costumes).
Run headless:  blender -b --factory-startup --python docs/rudy/renders/blender_bots.py [-- models local crew]
Writes renders/bots-models.jpg, bots-local.jpg, bots-crew.jpg and one glb of costume pieces per bot in
frontend/public/rudy/models/costumes/<id>.glb (A3: pieces sit on the rig's origin, rig height 2, faces -Y).
"""
import bpy, bmesh, math, os, sys, json
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
BOT = os.path.join(REPO, "docs", "rudy", "studio-bot.glb")
COSTUMES = os.path.join(REPO, "frontend", "public", "rudy", "models", "costumes")
os.makedirs(COSTUMES, exist_ok=True)
sc = bpy.context.scene
for o in list(sc.collection.all_objects):
    bpy.data.objects.remove(o, do_unlink=True)
col = sc.collection
_mats = {}


def mat(rgb, emit=0.0, rough=0.5, metal=0.0, alpha=1.0):
    key = (tuple(rgb), emit, rough, metal, alpha)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new("B_%02x%02x%02x" % tuple(int(c * 255) for c in rgb)); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*rgb, 1); b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        try:
            m.surface_render_method = "BLENDED"
        except (AttributeError, TypeError):
            pass
    _mats[key] = m
    return m


def hexc(h):
    h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def mk(name, bm, m, parent, loc, rot, smooth):
    for f in bm.faces:
        f.smooth = smooth
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o); o.data.materials.append(m)
    o.parent = parent; o.location = loc; o.rotation_euler = [math.radians(a) for a in rot]
    return o


def part(name, spec, parent):
    """spec: (kind, loc, size, colour, emit=0, rot=(0,0,0)) kind = box | cyl | cone | ball | dome | star"""
    kind, loc, size, colour = spec[:4]
    emit = spec[4] if len(spec) > 4 else 0
    rot = spec[5] if len(spec) > 5 else (0, 0, 0)
    m = mat(hexc(colour), emit, 0.15 if colour == "#111111" else 0.5, alpha=0.3 if colour == "glass" else 1.0) if colour != "glass" \
        else mat((0.75, 0.9, 1.0), 0, 0.05, alpha=0.25)
    bm = bmesh.new()
    if kind == "box":
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
        o = mk(name, bm, m, parent, loc, rot, False)
        bv = o.modifiers.new("bevel", "BEVEL"); bv.width = min(size) * 0.2; bv.segments = 2
        return o
    if kind in ("cyl", "cone", "star"):
        r, h = size[0], size[1]
        r2 = size[2] if len(size) > 2 else (0.0 if kind == "cone" else r)
        bmesh.ops.create_cone(bm, cap_ends=True, segments=5 if kind == "star" else 32, radius1=r, radius2=r2, depth=h)
        return mk(name, bm, m, parent, loc, rot, kind != "star")
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=size[0])
    if kind == "dome":
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.01], context="VERTS")
    if len(size) == 3:
        for v in bm.verts:
            v.co.x *= size[1]; v.co.z *= size[2]
    return mk(name, bm, m, parent, loc, rot, True)


# ---- the shared rig, imported once, reused as collection instances ----
proto = bpy.data.collections.new("BotRig")
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=BOT)
for o in set(bpy.data.objects) - before:
    for c in list(o.users_collection):
        c.objects.unlink(o)
    proto.objects.link(o)

# ---- shared costume vocabulary (rig: height 2, origin at its centre, head z 0..1, body z -1..0, faces -Y) ----
HAND = (0.62, -0.3, -0.35)


def visor(eye):
    return [("box", (0, -0.6, 0.2), (0.8, 0.08, 0.46), "#111111"),
            ("cyl", (-0.17, -0.645, 0.24), (0.075, 0.03), eye, 2.5, (90, 0, 0)),
            ("cyl", (0.17, -0.645, 0.24), (0.075, 0.03), eye, 2.5, (90, 0, 0))]


# helmet shell recoloured per character (covers the rig's red army helmet); crew keep the red helmet
HEAD = {"chatgpt": "#1f2f5c", "deepseek": "#1d5fa8", "grok": "#141414", "gemini": "#8a63e0", "qwen": "#6e46c8",
        "gemma": "#d8f6ff", "kimi": "#1d2340", "qwen3-14b": "#6e46c8", "qwen35-9b": "#8f6ae0", "coder-32b": "#4b2a8f",
        "coder-14b": "#f2f2f2", "qwen25-7b": "#2a2140", "deepseek-r1": "#6b4a2b", "gemma3": "#d8f6ff"}


def hood(c): return [("dome", (0, 0.03, 0.42), (0.7,), c)]
def cape(c): return [("box", (0, 0.58, -0.3), (1.05, 0.06, 1.3), c, 0, (8, 0, 0))]
def robe(c): return [("cyl", (0, 0, -0.55), (0.46, 0.9, 0.34), c)]
def coat(c): return [("cyl", (0, 0, -0.5), (0.4, 0.62, 0.35), c)]
def cap(c, badge="#e6b422"): return [("cyl", (0, 0, 1.0), (0.5, 0.16), c), ("box", (0, -0.45, 0.95), (0.7, 0.3, 0.05), c), ("box", (0, -0.5, 1.02), (0.14, 0.02, 0.14), badge, 2)]
def hardhat(c): return [("dome", (0, 0, 0.62), (0.64,), c), ("cyl", (0, 0, 0.63), (0.74, 0.05), c)]
def beret(c): return [("cyl", (0.12, 0, 1.0), (0.5, 0.14, 0.42), c, 0, (0, 12, 0))]
def tophat(c): return [("cyl", (0, 0, 1.28), (0.36, 0.62), c), ("cyl", (0, 0, 0.98), (0.6, 0.05), c)]
def held(kind, size, c, emit=0, rot=(0, 0, 0)): return [(kind, HAND, size, c, emit, rot)]
def armband(c): return [("cyl", (-0.55, 0, -0.3), (0.16, 0.14), c, 0, (0, 90, 0))]


BOTS = {
    "models": [
        ("claude", "Claude", "#ff9b6a", robe("#d9765a") + hood("#d9765a") + held("box", (0.4, 0.12, 0.5), "#6b3b1f", 0, (0, 0, 20)) + [("cyl", (0.75, -0.42, -0.1), (0.03, 0.5), "#e6b422", 0, (25, 0, 0))]),
        ("codex", "Codex", "#38e0ff", coat("#2b2f36") + hood("#2b2f36") + [("box", (0, -0.85, -0.35), (1.0, 0.35, 0.03), "#38e0ff", 4, (20, 0, 0))]),
        ("chatgpt", "ChatGPT", "#7dffb0", coat("#1f2f5c") + [("box", (0, -0.52, -0.3), (0.12, 0.03, 0.5), "#c0392b")] + held("box", (0.36, 0.05, 0.48), "#f2ead3")),
        ("deepseek", "DeepSeek", "#5aa9ff", coat("#1d5fa8") + [("ball", (0, 0, 0.45), (0.78,), "glass"), ("cyl", (0, 0, -0.05), (0.66, 0.12), "#b08d3c", 0)] + held("cyl", (0.14, 0.28), "#ffd36b", 4)),
        ("grok", "Grok", "#ff4fd8", coat("#141414") + [("cone", (0, -0.1 + i * 0.22, 1.05), (0.09, 0.4), "#ff4fd8") for i in range(4)] + held("cone", (0.2, 0.5, 0.06), "#e8e8e8", 0, (0, 90, 0))),
        ("gemini", "Gemini", "#c9a8ff", cape("#6a3fc4") + [("cyl", (0.62, -0.3, 0.0), (0.03, 0.8), "#e6b422"), ("star", (0.62, -0.32, 0.45), (0.16, 0.04), "#ffe066", 5, (90, 0, 0))]),
        ("qwen", "Qwen", "#b48cff", coat("#6e46c8") + [("box", (0, -0.5, -0.25), (0.4, 0.04, 0.2), "#e8e8e8")] + held("box", (0.12, 0.12, 0.9), "#e6b422")),
        ("gemma", "Gemma", "#7ff3ff", [("ball", (s * 0.6, 0, -0.05), (0.24, 1.2, 1.0), "#7ff3ff", 1.5) for s in (-1, 1)] + held("box", (0.07, 0.03, 1.1), "#bdf6ff", 3)),
        ("kimi", "Kimi", "#ffd36b", coat("#1d2340") + [("box", (0, -0.62, 0.48), (0.84, 0.05, 0.12), "#1d2340")] + held("cyl", (0.16, 0.3), "#ff9a3c", 4)),
    ],
    "local": [
        ("qwen3-14b", "Squad captain", "#b48cff", coat("#6e46c8") + beret("#4b2a8f") + [("star", (0, -0.5, 1.0), (0.1, 0.03), "#ffe066", 3, (90, 0, 0))]),
        ("qwen35-9b", "Speedster", "#b48cff", coat("#8f6ae0") + [("cyl", (s * 0.28, -0.05, -1.02), (0.2, 0.18), "#ff7a1a", 0, (90, 0, 0)) for s in (-1, 1)] + [("cone", (s * 0.28, 0.25, -1.02), (0.12, 0.35), "#ffb02e", 6, (-90, 0, 0)) for s in (-1, 1)]),
        ("coder-32b", "Mecha pilot", "#b48cff", coat("#4b2a8f") + [("box", (s * 0.66, 0, -0.08), (0.38, 0.6, 0.3), "#8f6ae0") for s in (-1, 1)]),
        ("coder-14b", "Code medic", "#b48cff", coat("#f2f2f2") + [("box", (0.15, -0.53, -0.25), (0.22, 0.03, 0.22), "#8a4fff", 2)]),
        ("qwen25-7b", "Courier ninja", "#b48cff", coat("#2a2140") + [("box", (0, -0.62, 0.48), (0.84, 0.05, 0.12), "#8a4fff")] + held("box", (0.36, 0.3, 0.3), "#c9a36b")),
        ("deepseek-r1", "Steampunk detective", "#5aa9ff", coat("#6b4a2b") + tophat("#2a1c12") + held("cyl", (0.17, 0.03), "#bdf6ff", 1, (90, 0, 0))),
        ("gemma3", "Crystal paladin", "#7ff3ff", [("ball", (s * 0.6, 0, -0.05), (0.24, 1.2, 1.0), "#7ff3ff", 1.5) for s in (-1, 1)] + held("box", (0.5, 0.06, 0.6), "#bdf6ff", 2)),
        ("rudy-builder", "Engineer hero", "#ffe066", hardhat("#f2b30d") + coat("#ff7a1a") + held("box", (0.1, 0.1, 0.7), "#9aa3a8")),
        ("free-helpers", "Sentai trio (free)", "#ffffff", hardhat("#d63a2f") + [("box", (0, -0.55, -0.15), (0.9, 0.04, 0.12), "#2f6fd6"), ("box", (0, -0.55, -0.35), (0.9, 0.04, 0.12), "#f2c40d")]),
    ],
    "crew": [
        ("general", "General", "#7dffb0", cape("#4a5a2a") + cap("#3d4a21") + [("box", (s * 0.6, 0, -0.08), (0.36, 0.5, 0.08), "#e6b422", 1) for s in (-1, 1)] + [("box", (0, -0.6, -0.05), (0.7, 0.06, 0.14), "#c0392b")]),
        ("intel", "Intel analyst", "#38e0ff", coat("#b08d5a") + [("cyl", (0, 0, 1.02), (0.45, 0.22, 0.4), "#7a6040"), ("cyl", (0, 0, 0.92), (0.65, 0.04), "#7a6040")] + held("cyl", (0.16, 0.03), "#38e0ff", 3, (90, 0, 0))),
        ("scout", "Scout", "#7dffb0", hood("#3e7a35") + robe("#3e7a35") + [("cyl", (s * 0.12, -0.75, 0.25), (0.09, 0.28), "#222222", 0, (90, 0, 0)) for s in (-1, 1)]),
        ("redteam", "Red team", "#ff5a4f", cape("#b3181d") + coat("#1a1a1a") + [("box", (0, -0.66, 0.26), (0.84, 0.03, 0.16), "#b3181d")]),
        ("blueteam", "Blue team", "#7fd4ff", coat("#2f6fd6") + [("box", (-0.72, -0.35, -0.25), (0.1, 0.8, 0.95), "#5ab8ff", 2.5)] + [("box", (0.6, 0, -0.08), (0.36, 0.55, 0.3), "#e8eef5")]),
        ("quartermaster", "Quartermaster", "#ffe066", coat("#4a5a2a") + [("box", (0, 0.65, -0.35 + i * 0.42), (0.75, 0.45, 0.36), "#a0743f") for i in range(3)] + [("box", (0, 0.42, -0.6), (0.12, 0.12, 1.4), "#555555")]
                                                          + [("box", (-0.62, -0.2, -0.55), (0.08, 0.08, 0.6), "#d63a2f", 0, (0, 0, 20)), ("box", (0.62, -0.2, -0.55), (0.1, 0.1, 0.55), "#f2c40d")] + held("box", (0.38, 0.04, 0.5), "#f2ead3")),
        ("mechanic", "Mechanic", "#ffe066", coat("#ff7a1a") + [("box", (0, -0.6, 0.72), (0.85, 0.05, 0.14), "#d63a2f")] + held("box", (0.12, 0.12, 0.9), "#9aa3a8", 0, (0, 30, 0))),
        ("swarm", "Swarm scientist", "#38e0ff", robe("#f2f2f2") + [("box", (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.9), (0.2, 0.2, 0.05), "#38e0ff", 3) for a in (0.5, 2.0, 3.6, 5.0)]),
        ("artist3d", "3D artist", "#ff9ad5", robe("#e8dcc8") + beret("#c0392b") + held("cyl", (0.04, 0.8), "#ff9ad5", 4, (20, 0, 0))),
        ("ceo", "CEO", "#7dffb0", cape("#c0392b") + coat("#1f2f5c") + [("star", (0, -0.53, -0.25), (0.15, 0.04), "#ffe066", 3, (90, 0, 0))]),
        ("designer", "Designer", "#ff9ad5", coat("#ff9ad5") + [("box", (0, -0.6, -0.05), (0.75, 0.06, 0.16), "#f2c40d")] + [("box", (0.62 + i * 0.04, -0.3, -0.2), (0.1, 0.02, 0.45), c, 0, (0, -30 + i * 20, 0)) for i, c in enumerate(("#d63a2f", "#f2c40d", "#2f6fd6", "#3e7a35"))]),
        ("engineer", "Engineer", "#38e0ff", hardhat("#f2c40d") + coat("#ff7a1a") + [("cyl", (0, -0.62, 0.9), (0.08, 0.06), "#fff6c0", 6, (90, 0, 0)), ("box", (-0.2, 0.55, -0.2), (0.12, 0.12, 0.8), "#9aa3a8", 0, (-30, 0, 0))]
                                                     + [("box", (0, -0.95, -0.2), (0.9, 0.02, 0.6), "#38e0ff", 3, (-60, 0, 0))]),
        ("qa", "QA tester", "#7dffb0", hardhat("#f2f2f2") + coat("#d9f20d") + held("box", (0.4, 0.04, 0.52), "#f2ead3") + [("box", (0.62, -0.33, -0.3), (0.16, 0.02, 0.16), "#2ecc40", 3)]),
        ("security", "Security guard", "#2ee6c8", coat("#16191c") + cap("#16191c", "#2ee6c8") + [("box", (0, -0.62, 0.26), (0.82, 0.03, 0.16), "#2ee6c8", 2)]
                                                         + [("cyl", (-0.72, -0.3, -0.3), (0.5, 0.06), "#2ee6c8", 2.5, (0, 90, 0))]
                                                         + [("box", (s * 0.62, 0, -0.06), (0.36, 0.55, 0.28), "#2b3036") for s in (-1, 1)]),
        ("release", "Release pilot", "#ffe066", coat("#ff7a1a") + [("cyl", (s * 0.22, 0.62, -0.35), (0.16, 0.7), "#9aa3a8") for s in (-1, 1)] + [("cone", (s * 0.22, 0.62, -0.85), (0.12, 0.3), "#ffb02e", 6, (180, 0, 0)) for s in (-1, 1)]),
        ("librarian", "Librarian", "#ffd36b", robe("#6b4ea0") + [("box", (math.cos(a) * 0.8, math.sin(a) * 0.8, 0.95), (0.3, 0.06, 0.38), c, 1.5) for a, c in ((0.7, "#ffd36b"), (2.4, "#7fd4ff"), (4.2, "#ff9ad5"))]),
        ("support", "Support", "#ff9ad5", coat("#ffc2e0") + [("cyl", (0, 0, 0.98), (0.6, 0.05), "#333333", 0, (90, 0, 0)), ("box", (0.42, -0.5, 0.15), (0.05, 0.3, 0.05), "#333333"), ("ball", (0.62, -0.3, 0.9), (0.16,), "#ff4f7d", 3)]),
    ],
}


def build(group):
    chars = []
    for i, (bid, title, eye, parts) in enumerate(BOTS[group]):
        root = bpy.data.objects.new(f"{group}_{bid}", None); col.objects.link(root)
        inst = bpy.data.objects.new(f"{bid}_rig", None); col.objects.link(inst)
        inst.instance_type = "COLLECTION"; inst.instance_collection = proto; inst.parent = root
        head = [("dome", (0, 0.02, 0.38), (0.7,), HEAD[bid])] if bid in HEAD else []
        objs = [part(f"{bid}_{k}", spec, root) for k, spec in enumerate(head + visor(eye) + parts)]
        if bid == "free-helpers":  # three small helpers instead of one
            for s, colr in ((-1, "#2f6fd6"), (1, "#f2c40d")):
                e = bpy.data.objects.new(f"{bid}_rig{s}", None); col.objects.link(e)
                e.instance_type = "COLLECTION"; e.instance_collection = proto; e.parent = root
                e.location = (s * 0.95, 0.5, -0.25); e.scale = (0.75, 0.75, 0.75)
                objs.append(part(f"{bid}_hat{s}", ("dome", (s * 0.95, 0.5, 0.2), (0.48,), colr), root))
        chars.append((root, bid, title, objs))
    return chars


def export_costume(root, bid, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    keep = root.location.copy(); root.location = (0, 0, 0); bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(filepath=os.path.join(COSTUMES, bid + ".glb"), export_format="GLB",
                              use_selection=True, export_apply=True, export_lights=False, export_cameras=False)
    root.location = keep


def stage():
    desk = part("Desk", ("box", (0, 2, -1.25), (60, 30, 0.5), "#5c331a"), None)
    w = bpy.data.worlds.new("bw"); sc.world = w
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.04, 0.055, 0.1, 1)
    for name, kind, loc, energy, colr, size in (("Key", "AREA", (3, -9, 9), 2200, (1, 0.86, 0.7), 8),
                                                ("Fill", "AREA", (-10, -8, 5), 700, (0.7, 0.78, 1), 8),
                                                ("Rim", "AREA", (0, 8, 6), 900, (1, 0.8, 0.6), 10)):
        li = bpy.data.objects.new(name, bpy.data.lights.new(name, kind)); col.objects.link(li)
        li.location = loc; li.data.energy = energy; li.data.color = colr; li.data.size = size
        li.data.specular_factor = 0.4
        li.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); col.objects.link(cam); sc.camera = cam
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        try:
            sc.render.engine = eng; break
        except TypeError:
            pass
    sc.view_settings.view_transform = "AgX"
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 88
    return cam


def lineup(chars, cam, out, cols):
    rows = math.ceil(len(chars) / cols)
    for i, (root, bid, title, objs) in enumerate(chars):
        r, c = divmod(i, cols)
        n = min(cols, len(chars) - r * cols)
        root.location = ((c - (n - 1) / 2) * 1.75, r * 2.1, root.location.z)
        root.rotation_euler = (0, 0, math.radians(-12))
    width = cols * 1.75
    target = Vector((0, (rows - 1) * 1.05, 0.0))
    cam.location = target + Vector((0, -width * 0.95 - 2, width * 0.32 + 1.5))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 40
    sc.render.resolution_x, sc.render.resolution_y = 1920, 820 if rows == 1 else 1080
    sc.render.filepath = os.path.join(HERE, out)
    bpy.ops.render.render(write_still=True)


cam = stage()
groups = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["models", "local", "crew"]
manifest = {}
for gname in groups:
    chars = build(gname)
    for root, bid, title, objs in chars:
        export_costume(root, bid, objs)
        manifest[bid] = {"group": gname, "title": title, "file": f"costumes/{bid}.glb"}
    if gname == "crew":  # two rows overlap, so army crew and company crew get one picture each
        for part_name, chunk in (("army", chars[:9]), ("company", chars[9:])):
            for root, *_ in chars:
                root.location.z = -100
            for root, *_ in chunk:
                root.location.z = 0
            lineup(chunk, cam, f"bots-crew-{part_name}.jpg", 9)
            for root, *_ in chunk:
                root.location.z = 0
    else:
        lineup(chars, cam, f"bots-{gname}.jpg", 9)
    for root, *_ in chars:  # clear before the next lineup
        for o in [root, *root.children_recursive]:
            bpy.data.objects.remove(o, do_unlink=True)
with open(os.path.join(COSTUMES, "index.json"), "w", encoding="utf-8") as f:
    json.dump({"rig": "docs/rudy/studio-bot.glb (copy into the app's models when A3 lands)", "note": "Each glb holds the visor and costume pieces only; place it on the rig's origin.", "bots": manifest}, f, indent=1)
print("BOTS_DONE", groups)
