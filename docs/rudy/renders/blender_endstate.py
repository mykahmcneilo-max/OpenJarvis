"""RUDY end state in Blender (2026-12-07): the whole finished base on one desk, in the Command-room
look (cream dollhouse shells, trim cap, warm lamp, wooden desk, toy-soldier crew).
Builds its own scene "RUDY End State" and leaves "RUDY Look" alone.
Run inside Blender:  g = {}; exec(open(r"C:/Users/Uoza/OpenJarvis-rudy/docs/rudy/renders/blender_endstate.py").read(), g)
Then render with g["shoot_all"]() or g["shoot"](name).
Layout follows visual-plan.json: Army zone left, Company zone right, Model HQ dome in the centre,
masking-tape roads between the rooms. Every building = one shared shell + one hero prop.
"""
import bpy, bmesh, math
from mathutils import Vector

BOT = r"C:/Users/Uoza/OpenJarvis-rudy/docs/rudy/studio-bot.glb"
OUT = r"C:/Users/Uoza/OpenJarvis-rudy/docs/rudy/renders"
SCENE = "RUDY End State"

if not bpy.app.background:  # live Blender: own scene, leave "RUDY Look" alone
    old = bpy.data.scenes.get(SCENE)
    if old:
        for o in list(old.collection.all_objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new(SCENE)
    bpy.context.window.scene = sc
else:  # headless (blender -b): reuse the startup scene
    sc = bpy.context.scene; sc.name = SCENE
    for o in list(sc.collection.all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
col = sc.collection


# ---------- materials ----------
def mat(name, color, rough=0.55, emit=0.0, metal=0.0, coat=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Emission Color"].default_value = (*color, 1)
    b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(m, attr, val)
            except (AttributeError, TypeError):
                pass
    return m


M = {k: mat("E_" + k, *v) for k, v in {
    "wood": ((0.36, 0.2, 0.1), 0.5, 0, 0, 0.1),
    "cream": ((0.86, 0.8, 0.68), 0.8),
    "trim": ((0.55, 0.42, 0.3), 0.6),
    "floor": ((0.7, 0.7, 0.68), 0.7),
    "steel": ((0.32, 0.36, 0.38), 0.35, 0, 0.6),
    "olive": ((0.24, 0.29, 0.13), 0.6),
    "holo": ((0.05, 0.75, 0.9), 0.3, 3.0),
    "screen": ((0.04, 0.45, 0.65), 0.3, 1.4),
    "red": ((0.75, 0.08, 0.05), 0.35, 0, 0, 0.6),
    "blue": ((0.08, 0.2, 0.7), 0.4, 0, 0, 0.4),
    "paper": ((0.95, 0.93, 0.86), 0.9),
    "pencil": ((0.95, 0.68, 0.1), 0.45),
    "pwood": ((0.9, 0.75, 0.55), 0.8),
    "mug": ((0.25, 0.32, 0.45), 0.3, 0, 0, 0.8),
    "lamp": ((0.55, 0.57, 0.58), 0.25, 0, 0.9),
    "bulb": ((1.0, 0.8, 0.5), 0.2, 25.0),
    "warm": ((1.0, 0.75, 0.45), 0.3, 4.0),
    "green": ((0.2, 0.9, 0.3), 0.3, 4.0),
    "redl": ((1.0, 0.1, 0.05), 0.3, 4.0),
    "amberl": ((1.0, 0.55, 0.1), 0.3, 4.0),
    "rubber": ((0.05, 0.05, 0.05), 0.8),
    "yellow": ((0.95, 0.7, 0.05), 0.4, 0, 0, 0.4),
    "turf": ((0.12, 0.42, 0.12), 0.9),
    "chalk": ((0.07, 0.2, 0.13), 0.85),
    "tape": ((0.82, 0.72, 0.52), 0.92),
    "glass": ((0.75, 0.9, 1.0), 0.05, 0, 0, 0, 0.18),
    "leaf": ((0.18, 0.4, 0.12), 0.8),
    "orange": ((0.95, 0.45, 0.1), 0.5),
    "pink": ((0.95, 0.45, 0.6), 0.6),
    "label": ((0.95, 0.9, 0.75), 0.5, 0.6),
}.items()}


# ---------- mesh helpers (bmesh, no operators, so the build is fast) ----------
def _obj(name, bm, m, parent, loc, rot=(0, 0, 0), smooth=False):
    me = bpy.data.meshes.new(name)
    if smooth:
        for f in bm.faces:
            f.smooth = len(f.verts) == 4
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    o.data.materials.append(m); o.parent = parent
    o.location = loc; o.rotation_euler = rot
    return o


def box(name, loc, size, m, bevel=0.03, parent=None, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
    o = _obj(name, bm, m, parent, loc, rot)
    if bevel:
        bv = o.modifiers.new("bevel", "BEVEL"); bv.width = bevel; bv.segments = 3
    return o


def cyl(name, loc, r, h, m, rot=(0, 0, 0), verts=32, parent=None, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=h)
    return _obj(name, bm, m, parent, loc, rot, smooth=True)


def ball(name, loc, r, m, parent=None, half=False):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=20, radius=r)
    if half:
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.01], context="VERTS")
    for f in bm.faces:
        f.smooth = True
    return _obj(name, bm, m, parent, loc)


def rod(name, a, b, r, m, parent=None):
    a, b = Vector(a), Vector(b); v = b - a
    return cyl(name, (a + b) / 2, r, v.length, m, rot=v.to_track_quat("Z", "Y").to_euler(), verts=12, parent=parent)


def label(text, loc, parent, size=0.55):
    cu = bpy.data.curves.new("T_" + text, "FONT"); cu.body = text.upper(); cu.size = size
    cu.align_x = "CENTER"; cu.align_y = "CENTER"; cu.extrude = 0.02
    o = bpy.data.objects.new("T_" + text, cu); col.objects.link(o)
    o.data.materials.append(M["label"]); o.parent = parent
    o.location = loc; o.rotation_euler = (math.pi / 2, 0, 0)
    return o


def lamp(name, loc, parent, power=220, color=(1.0, 0.78, 0.5)):
    li = bpy.data.objects.new(name, bpy.data.lights.new(name, "POINT")); col.objects.link(li)
    li.data.energy = power; li.data.color = color; li.data.shadow_soft_size = 0.6
    li.parent = parent; li.location = loc
    return li


# ---------- the shared bot (one import, reused as collection instances) ----------
proto = bpy.data.collections.get("E_BotProto") or bpy.data.collections.new("E_BotProto")
if not proto.objects:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=BOT)
    for o in set(bpy.data.objects) - before:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        proto.objects.link(o)


def bot(name, loc, parent, yaw=0, s=0.85, lie=False):
    e = bpy.data.objects.new(name, None); col.objects.link(e)
    e.instance_type = "COLLECTION"; e.instance_collection = proto
    e.parent = parent; e.location = loc; e.scale = (s, s, s)
    e.rotation_euler = (math.radians(-90), 0, math.radians(yaw)) if lie else (0, 0, math.radians(yaw))  # glb faces -Y, i.e. towards the camera
    return e


# ---------- the shared building shell ----------
W, D, H = 9, 7, 5.5
ROOMS = {}


def room(key, title, ox, oy, hero, walls="cream", h=H, crew=((-1.8, -1.6, 30), (2.6, -1.4, -35))):
    root = bpy.data.objects.new(key, None); col.objects.link(root); root.location = (ox, oy, 0)
    wm = M[walls]
    box(key + "_plate", (0, 0, 0.15), (W, D, 0.3), M["floor"], 0.06, root)
    box(key + "_back", (0, D / 2 - 0.15, h / 2 + 0.3), (W, 0.3, h), wm, 0.04, root)
    box(key + "_left", (-W / 2 + 0.15, 0, h / 2 + 0.3), (0.3, D, h), wm, 0.04, root)
    box(key + "_capb", (0, D / 2 - 0.15, h + 0.35), (W + 0.1, 0.42, 0.12), M["trim"], 0.03, root)
    box(key + "_capl", (-W / 2 + 0.15, 0, h + 0.35), (0.42, D + 0.1, 0.12), M["trim"], 0.03, root)
    box(key + "_sign", (0, -D / 2 - 0.08, 0.34), (5.2, 0.12, 0.62), M["olive"], 0.03, root)
    label(title, (0, -D / 2 - 0.16, 0.34), root, 0.42)
    lamp(key + "_glow", (0.5, 0.2, h - 0.6), root)
    hero(key, root)
    for i, (x, y, yaw) in enumerate(crew):
        bot(f"{key}_crew{i}", (x, y, 1.15), root, yaw)
    ROOMS[key] = root
    return root


# ---------- hero props, one per building ----------
def command(n, r):
    box(n + "_table", (0.5, 0.3, 0.85), (2.8, 1.7, 1.1), M["steel"], 0.05, r)
    box(n + "_map", (0.5, 0.3, 1.42), (2.5, 1.4, 0.04), M["holo"], 0, r)
    box(n + "_wallscreen", (0.6, 3.15, 3.6), (3.4, 0.08, 1.9), M["screen"], 0.02, r)
    for k in range(5):
        box(f"{n}_gx{k}", (-0.5 + k * 0.5, 0.3, 1.45), (0.03, 1.3, 0.02), M["bulb"], 0, r)
        box(f"{n}_wx{k}", (-0.8 + k * 0.7, 3.1, 3.6), (0.04, 0.02, 1.7), M["holo"], 0, r)
    box(n + "_cabinet", (3.6, 2.6, 1.0), (1.2, 1.0, 1.7), M["olive"], 0.04, r)
    box(n + "_phone", (-4.1, 1.6, 3.4), (0.15, 0.6, 0.5), M["red"], 0.04, r)
    box(n + "_cork", (-4.25, -1.0, 3.4), (0.06, 1.8, 1.3), M["trim"], 0.02, r)
    box(n + "_flag", (3.8, 3.0, 4.6), (1.2, 0.05, 0.8), M["red"], 0.01, r)


def intel(n, r):
    cyl(n + "_mast", (2.6, 1.6, 1.6), 0.12, 2.6, M["steel"], parent=r)
    cyl(n + "_dish", (2.6, 1.6, 3.0), 1.1, 0.12, M["steel"], rot=(math.radians(50), 0, math.radians(30)), parent=r)
    cyl(n + "_feed", (2.6, 1.6, 3.1), 0.08, 0.9, M["redl"], rot=(math.radians(50), 0, math.radians(30)), parent=r)
    for i in range(2):
        for c in range(4):
            box(f"{n}_clip{i}{c}", (-2.6 + c * 1.5, 3.15, 2.0 + i * 1.3), (1.3, 0.08, 1.1), M["screen"] if (i + c) % 3 else M["holo"], 0.02, r)
    box(n + "_desk", (-1.2, 1.4, 0.75), (3.0, 1.0, 0.9), M["olive"], 0.05, r)


def scout(n, r):
    cyl(n + "_trunk", (1.4, 1.0, 2.3), 0.35, 4.0, M["trim"], parent=r)
    cyl(n + "_deck1", (1.4, 1.0, 2.3), 1.3, 0.15, M["wood"], parent=r)
    cyl(n + "_deck2", (1.4, 1.0, 3.9), 1.0, 0.15, M["wood"], parent=r)
    ball(n + "_crown", (1.4, 1.0, 5.2), 1.3, M["leaf"], r)
    cyl(n + "_scope", (1.9, 0.5, 4.4), 0.14, 1.4, M["steel"], rot=(math.radians(60), 0, math.radians(35)), parent=r)
    box(n + "_map", (-1.8, 3.15, 3.2), (2.2, 0.06, 1.6), M["paper"], 0.01, r)
    for k, m in enumerate(("green", "redl", "green", "amberl")):
        box(f"{n}_pin{k}", (-2.5 + k * 0.45, 3.1, 3.0 + (k % 2) * 0.5), (0.14, 0.05, 0.14), M[m], 0, r)
    rod(n + "_zip", (1.4, 1.0, 3.95), (-4.1, -2.4, 5.4), 0.03, M["steel"], r)


def arena(n, r):
    box(n + "_turf", (0, 0, 0.32), (8.4, 6.4, 0.04), M["turf"], 0, r)
    box(n + "_redwall", (-4.15, 0, 2.9), (0.06, 6.6, 5.0), M["red"], 0.01, r)
    box(n + "_bluewall", (0, 3.15, 2.9), (8.6, 0.06, 5.0), M["blue"], 0.01, r)
    box(n + "_line", (0, 0, 0.35), (0.08, 6.0, 0.02), M["paper"], 0, r)
    box(n + "_redcover", (-1.6, -0.8, 0.85), (0.3, 2.6, 1.0), M["red"], 0.04, r)
    box(n + "_bluecover", (1.6, 1.0, 0.85), (0.3, 2.6, 1.0), M["blue"], 0.04, r)
    box(n + "_score", (2.4, 3.05, 4.6), (2.4, 0.15, 0.9), M["rubber"], 0.03, r)
    for k in range(2):
        box(f"{n}_sr{k}", (1.6 + k * 0.4, 2.95, 4.6), (0.28, 0.05, 0.4), M["redl"], 0, r)
        box(f"{n}_sb{k}", (2.9 + k * 0.4, 2.95, 4.6), (0.28, 0.05, 0.4), M["holo"], 0, r)


def armory(n, r):
    for i in range(3):
        x = -2.8 + i * 2.8
        box(f"{n}_rack{i}", (x, 3.0, 3.3), (2.4, 0.5, 1.6), M["steel"], 0.03, r)
        box(f"{n}_rackglow{i}", (x, 2.74, 3.3), (2.1, 0.02, 1.3), M["warm"], 0, r)
        for t in range(4):
            cyl(f"{n}_tool{i}{t}", (x - 0.75 + t * 0.5, 2.7, 3.3), 0.06, 1.0, M["yellow"] if t % 2 else M["red"], parent=r, verts=10)
    box(n + "_bench", (0, 1.4, 0.75), (4.0, 1.0, 0.9), M["olive"], 0.05, r)
    for k in range(3):
        box(f"{n}_crate{k}", (3.2, -1.8 + (k % 2) * 0.1, 0.65 + k * 0.7), (1.0, 1.0, 0.7), M["trim"], 0.04, r)


def motorpool(n, r):
    for x in (-2.2, 2.2):
        box(f"{n}_post{x}", (x, 0.6, 1.6), (0.35, 0.35, 2.8), M["yellow"], 0.03, r)
    box(n + "_lift", (0, 0.6, 1.25), (4.0, 2.0, 0.15), M["steel"], 0.02, r)
    box(n + "_jeep", (0, 0.6, 1.85), (3.0, 1.6, 0.9), M["olive"], 0.12, r)
    box(n + "_hood", (1.0, 0.6, 2.4), (1.0, 1.5, 0.3), M["olive"], 0.08, r)
    box(n + "_glass", (0.3, 0.6, 2.7), (0.08, 1.4, 0.6), M["screen"], 0.01, r)
    for x in (-1.0, 1.0):
        for y in (-0.25, 1.45):
            cyl(f"{n}_wheel{x}{y}", (x, y, 1.45), 0.42, 0.3, M["rubber"], rot=(math.pi / 2, 0, 0), parent=r)
    box(n + "_panel", (-4.25, -0.5, 2.6), (0.08, 2.4, 1.6), M["steel"], 0.02, r)
    for i in range(6):
        cyl(f"{n}_led{i}", (-4.2, -1.3 + (i % 3) * 0.8, 2.3 + (i // 3) * 0.6), 0.15, 0.08,
            M["redl"] if i == 4 else M["green"], rot=(0, math.pi / 2, 0), parent=r)


def swarm(n, r):
    box(n + "_base", (0.5, 1.8, 0.45), (5.2, 2.2, 0.3), M["steel"], 0.03, r)
    box(n + "_tank", (0.5, 1.8, 2.25), (5.0, 2.0, 3.3), M["glass"], 0.05, r)
    for k in range(12):
        x, y, z = -1.5 + (k % 6) * 0.8, 1.4 + (k // 6) * 0.8, 1.5 + ((k * 7) % 5) * 0.45
        box(f"{n}_drone{k}", (x, y, z), (0.35, 0.35, 0.08), M["steel"], 0.01, r)
        box(f"{n}_dlight{k}", (x, y, z - 0.06), (0.1, 0.1, 0.03), M["holo"], 0, r)
    box(n + "_console", (-3.0, -0.6, 0.9), (1.4, 1.0, 1.2), M["steel"], 0.04, r)
    box(n + "_cscreen", (-3.0, -1.1, 1.55), (1.1, 0.05, 0.6), M["screen"], 0, r, rot=(math.radians(20), 0, 0))


def studio3d(n, r):
    cyl(n + "_turntable", (0.8, 0.2, 0.5), 1.3, 0.3, M["steel"], parent=r)
    cyl(n + "_ring", (0.8, 0.2, 0.67), 1.32, 0.04, M["holo"], parent=r)
    bot(n + "_model", (0.8, 0.2, 1.55), r, 20, s=0.6)
    box(n + "_desk", (-1.6, 2.5, 0.75), (4.0, 1.1, 0.9), M["trim"], 0.04, r)
    for k in range(2):
        box(f"{n}_mon{k}", (-2.6 + k * 1.8, 2.75, 1.9), (1.4, 0.08, 1.0), M["screen"], 0.02, r)
    rod(n + "_stand", (3.4, -1.4, 0.3), (3.4, -1.4, 3.4), 0.05, M["steel"], r)
    box(n + "_softbox", (3.4, -1.4, 3.6), (1.0, 0.4, 0.8), M["warm"], 0.04, r, rot=(0, 0, math.radians(-40)))


def school(n, r):
    box(n + "_board", (-0.4, 3.15, 3.3), (5.2, 0.08, 2.2), M["chalk"], 0.02, r)
    box(n + "_frame", (-0.4, 3.18, 3.3), (5.5, 0.04, 2.5), M["trim"], 0.02, r)
    for k in range(7):
        box(f"{n}_tally{k}", (-2.4 + k * 0.32, 3.08, 3.4), (0.05, 0.02, 0.7), M["paper"], 0, r)
    for i in range(3):
        for j in range(2):
            box(f"{n}_desk{i}{j}", (-2.0 + i * 1.9, -0.2 - j * 1.6, 0.6), (1.0, 0.6, 0.6), M["trim"], 0.03, r)
    box(n + "_bell", (3.6, 3.0, 4.6), (0.5, 0.2, 0.5), M["yellow"], 0.05, r)


def exec_tower(n, r):
    box(n + "_mezz", (0, 1.8, 4.9), (8.4, 3.2, 0.2), M["cream"], 0.03, r)
    box(n + "_table", (0.4, 0.2, 0.85), (4.0, 1.6, 0.12), M["wood"], 0.04, r)
    box(n + "_tleg", (0.4, 0.2, 0.55), (0.4, 0.4, 0.5), M["steel"], 0.02, r)
    box(n + "_screen", (0.4, 3.05, 2.6), (4.2, 0.08, 2.0), M["screen"], 0.02, r)
    for k in range(5):
        box(f"{n}_city{k}", (-3.2 + k * 1.6, 3.2, 6.0 + (k % 3) * 0.6), (1.0, 0.3, 1.6 + (k % 3) * 1.2), M["steel"], 0.02, r)
    box(n + "_cape", (2.6, 3.05, 7.0), (1.3, 0.05, 2.0), M["red"], 0.01, r)
    cyl(n + "_star", (2.6, 2.98, 7.3), 0.3, 0.04, M["yellow"], rot=(math.pi / 2, 0, 0), verts=5, parent=r)
    bot(n + "_ceo", (-1.5, 2.2, 6.15), r, 0, s=0.8)


def design(n, r):
    box(n + "_cork", (-1.0, 3.15, 3.4), (4.6, 0.06, 2.6), M["trim"], 0.02, r)
    cols = ("yellow", "pink", "holo", "olive", "paper", "orange")
    for k in range(12):
        box(f"{n}_note{k}", (-2.7 + (k % 6) * 0.68, 3.1, 2.7 + (k // 6) * 1.1), (0.5, 0.03, 0.7), M[cols[k % 6]], 0, r)
    box(n + "_draft", (2.2, 0.8, 1.4), (2.2, 1.4, 0.08), M["paper"], 0.01, r, rot=(math.radians(-20), 0, 0))
    rod(n + "_dleg", (2.2, 0.9, 0.3), (2.2, 0.9, 1.3), 0.08, M["steel"], r)
    for k in range(3):
        box(f"{n}_sketch{k}", (-4.2, -1.8 + k * 1.2, 3.0), (0.04, 0.9, 1.2), M["paper"], 0, r)


def foundry(n, r):
    box(n + "_belt", (0, -0.6, 0.65), (7.4, 1.2, 0.25), M["rubber"], 0.03, r)
    for k in range(4):
        box(f"{n}_pkt{k}", (-2.8 + k * 1.8, -0.6, 0.95), (0.5, 0.5, 0.35), M["holo"] if k % 2 else M["paper"], 0.03, r)
    cyl(n + "_armbase", (-2.0, 1.0, 0.55), 0.5, 0.5, M["yellow"], parent=r)
    rod(n + "_arm1", (-2.0, 1.0, 0.8), (-1.6, 0.6, 2.6), 0.16, M["yellow"], r)
    rod(n + "_arm2", (-1.6, 0.6, 2.6), (-0.6, -0.4, 1.6), 0.13, M["yellow"], r)
    box(n + "_gantry", (0, 1.6, 4.8), (8.4, 0.4, 0.4), M["steel"], 0.03, r)
    for k in range(3):
        cyl(f"{n}_glamp{k}", (-2.5 + k * 2.5, 1.4, 4.45), 0.22, 0.3, M["amberl"], parent=r)
    box(n + "_screen", (1.8, 3.1, 3.0), (2.6, 0.08, 1.4), M["screen"], 0.02, r)


def qa(n, r):
    box(n + "_belt", (0, 0.3, 0.6), (7.0, 1.3, 0.25), M["rubber"], 0.03, r)
    for x in (-1.0, 1.0):
        box(f"{n}_gpost{x}", (x, 0.3, 1.8), (0.25, 0.25, 2.4), M["steel"], 0.03, r)
    box(n + "_gtop", (0, 0.3, 3.05), (2.4, 0.4, 0.35), M["steel"], 0.03, r)
    cyl(n + "_pass", (-0.5, 0.05, 3.05), 0.2, 0.1, M["green"], rot=(math.pi / 2, 0, 0), parent=r)
    cyl(n + "_fail", (0.5, 0.05, 3.05), 0.2, 0.1, M["redl"], rot=(math.pi / 2, 0, 0), parent=r)
    for k in range(3):
        box(f"{n}_crate{k}", (-2.6 + k * 2.6, 0.3, 0.95), (0.6, 0.6, 0.45), M["trim"] if k != 1 else M["paper"], 0.04, r)
    box(n + "_check", (-2.0, 3.15, 3.2), (1.6, 0.05, 2.0), M["paper"], 0.01, r)


def security(n, r):
    box(n + "_frame", (0, 3.0, 2.6), (4.2, 0.5, 4.4), M["steel"], 0.05, r)
    box(n + "_shield", (0, 2.72, 2.5), (3.2, 0.08, 3.8), M["holo"], 0.02, r)
    for k in range(5):
        box(f"{n}_bar{k}", (-1.2 + k * 0.6, 2.66, 2.5), (0.08, 0.04, 3.6), M["steel"], 0, r)
    for x in (-1.3, 1.3):
        box(f"{n}_scan{x}", (x, -0.6, 1.5), (0.3, 0.3, 2.4), M["steel"], 0.03, r)
    box(n + "_scantop", (0, -0.6, 2.8), (2.9, 0.3, 0.3), M["steel"], 0.03, r)
    cyl(n + "_alarm", (0, -0.6, 3.05), 0.18, 0.2, M["redl"], parent=r)
    for x in (-3.9, 3.9):
        box(f"{n}_cam{x}", (x, 2.9, 5.0), (0.5, 0.3, 0.25), M["paper"], 0.03, r)


def release(n, r):
    cyl(n + "_pad", (1.2, 0.4, 0.45), 1.7, 0.3, M["steel"], parent=r)
    cyl(n + "_body", (1.2, 0.4, 3.3), 0.6, 5.0, M["paper"], parent=r)
    cyl(n + "_band", (1.2, 0.4, 4.6), 0.62, 0.4, M["red"], parent=r)
    cyl(n + "_nose", (1.2, 0.4, 6.4), 0.6, 1.3, M["red"], r2=0.02, parent=r)
    cyl(n + "_window", (1.2, -0.17, 4.0), 0.22, 0.08, M["holo"], rot=(math.pi / 2, 0, 0), parent=r)
    for k in range(3):
        a = k * 2 * math.pi / 3
        box(f"{n}_fin{k}", (1.2 + math.cos(a) * 0.7, 0.4 + math.sin(a) * 0.7, 1.4), (0.7, 0.08, 1.2), M["red"], 0.02, r, rot=(0, 0, a))
    cyl(n + "_flame", (1.2, 0.4, 0.62), 0.5, 0.2, M["amberl"], parent=r)
    box(n + "_gantry", (-0.9, 0.4, 3.2), (0.6, 0.6, 6.0), M["yellow"], 0.03, r)
    box(n + "_count", (-2.8, 3.1, 3.8), (1.8, 0.08, 0.8), M["rubber"], 0.02, r)
    for k in range(4):
        box(f"{n}_digit{k}", (-3.4 + k * 0.4, 3.04, 3.8), (0.25, 0.04, 0.45), M["redl"], 0, r)


def library(n, r):
    cols = ("red", "blue", "olive", "yellow", "paper", "trim", "orange")
    for i in range(3):
        x = -2.8 + i * 2.8
        box(f"{n}_shelf{i}", (x, 2.95, 2.6), (2.5, 0.7, 4.4), M["wood"], 0.03, r)
        for row in range(4):
            box(f"{n}_glow{i}{row}", (x, 2.6, 1.1 + row * 1.05 + 0.48), (2.2, 0.03, 0.04), M["warm"], 0, r)
            for b in range(7):
                box(f"{n}_bk{i}{row}{b}", (x - 0.95 + b * 0.3, 2.75, 1.4 + row * 1.05), (0.22, 0.4, 0.7 - (b % 3) * 0.08), M[cols[(i + row + b) % 7]], 0.01, r)
    box(n + "_desk", (0.5, -0.4, 0.75), (2.4, 1.2, 0.9), M["trim"], 0.04, r)
    cyl(n + "_dlamp", (1.3, -0.2, 1.5), 0.3, 0.4, M["warm"], r2=0.1, parent=r)


def helpdesk(n, r):
    box(n + "_counter", (0, 0.6, 0.85), (4.6, 1.2, 1.1), M["trim"], 0.04, r)
    box(n + "_top", (0, 0.6, 1.43), (4.8, 1.4, 0.06), M["paper"], 0.01, r)
    box(n + "_printer", (-1.5, 0.6, 1.75), (0.8, 0.6, 0.5), M["steel"], 0.04, r)
    box(n + "_ticket", (-1.5, 0.25, 1.35), (0.45, 0.03, 1.0), M["paper"], 0, r)
    box(n + "_window", (0.6, 3.15, 3.6), (3.0, 0.06, 1.6), M["screen"], 0.02, r)
    for k in range(3):
        box(f"{n}_chair{k}", (1.4 + k * 0.9, -2.4, 0.65), (0.8, 0.8, 0.7), M["orange"], 0.06, r)
    box(n + "_queue", (-3.0, 3.1, 3.6), (1.4, 0.06, 1.0), M["paper"], 0.01, r)


def model_hq():
    r = bpy.data.objects.new("ModelHQ", None); col.objects.link(r); r.location = (0, 0, 0)
    cyl("HQ_plate", (0, 0, 0.15), 6.4, 0.3, M["floor"], verts=64, parent=r)
    cyl("HQ_ring", (0, 0, 0.32), 6.45, 0.06, M["holo"], verts=64, parent=r)
    ball("HQ_dome", (0, 0, 0.3), 6.2, M["glass"], r, half=True)
    cyl("HQ_cap", (0, 0, 6.5), 0.6, 0.2, M["trim"], parent=r)
    ball("HQ_beacon", (0, 0, 6.65), 0.3, M["bulb"], r)
    lamp("HQ_glow", (0, 0, 5.0), r, 400)
    for k in range(4):  # sleep cots with countdown clocks on the left
        x, y = -4.0, -2.4 + k * 1.6
        box(f"HQ_cot{k}", (x, y, 0.55), (2.0, 1.0, 0.35), M["olive"], 0.05, r)
        box(f"HQ_pillow{k}", (x - 0.7, y, 0.8), (0.45, 0.8, 0.15), M["paper"], 0.04, r)
        cyl(f"HQ_clock{k}", (x + 1.25, y, 1.2), 0.32, 0.1, M["paper"], rot=(0, math.pi / 2, 0), parent=r)
        box(f"HQ_count{k}", (x + 1.31, y, 1.2), (0.02, 0.36, 0.14), M["redl"], 0, r)
        if k % 2 == 0:
            bot(f"HQ_sleeper{k}", (x + 0.1, y, 1.05), r, 90, s=0.7, lie=True)
    for k in range(4):  # chat booths on the right
        x, y = 3.6, -2.6 + k * 1.7
        box(f"HQ_booth{k}", (x, y, 1.4), (1.3, 1.3, 2.2), M["steel"], 0.05, r)
        box(f"HQ_bscreen{k}", (x - 0.66, y, 1.7), (0.04, 0.9, 0.7), M["holo"] if k % 2 else M["screen"], 0, r)
    box("HQ_bracket", (0, 3.9, 2.4), (4.4, 0.1, 2.4), M["paper"], 0.02, r)
    for k in range(4):
        box(f"HQ_bl{k}", (-1.6 + k * 1.07, 3.84, 1.8 + (k % 2) * 1.0), (0.8, 0.03, 0.08), M["rubber"], 0, r)
    box("HQ_bwin", (0.8, 3.84, 2.4), (0.6, 0.03, 0.08), M["amberl"], 0, r)
    for i, (x, y, yaw) in enumerate(((-1.0, -0.6, 20), (1.0, -0.4, -20), (0.0, 1.4, 0))):
        bot(f"HQ_bot{i}", (x, y, 1.15), r, yaw)
    box("HQ_sign", (0, -6.6, 0.34), (5.2, 0.12, 0.62), M["olive"], 0.03, r)
    label("Model HQ", (0, -6.68, 0.34), r, 0.42)
    ROOMS["modelhq"] = r
    return r


# ---------- layout: Army left, Company right, Model HQ centre ----------
ARMY = [("command", "Command", command), ("intel", "Intel bunker", intel), ("scout", "Scout tower", scout),
        ("arena", "Red/Blue arena", arena), ("armory", "Armory", armory), ("motorpool", "Motor pool", motorpool),
        ("swarm", "Swarm lab", swarm), ("studio3d", "3D studio", studio3d), ("school", "Schoolhouse", school)]
COMPANY = [("exec", "Exec tower", exec_tower), ("design", "Design studio", design), ("foundry", "Engineering", foundry),
           ("qa", "QA grounds", qa), ("security", "Security gate", security), ("release", "Release pad", release),
           ("library", "Library", library), ("helpdesk", "Help desk", helpdesk)]
XS_ARMY, XS_CO, YS = (-34, -23, -12), (12, 23, 34), (10, 0, -10)

for i, (k, t, fn) in enumerate(ARMY):
    room(k, t, XS_ARMY[i % 3], YS[i // 3], fn)
for i, (k, t, fn) in enumerate(COMPANY):
    room(k, t, XS_CO[i % 3], YS[i // 3], fn, walls="glass" if k == "exec" else "cream", h=9.0 if k == "exec" else H)
model_hq()

# the desk, masking-tape roads, edge props
box("Desk", (0, -1, -0.25), (100, 52, 0.5), M["wood"], 0.1)  # coat lowered below so the key light does not mirror on it
for y in (5.0, -5.0, -15.0):
    box(f"Road_h{y}", (0, y, 0.01), (78, 1.5, 0.02), M["tape"], 0)
for x in (-28.5, -17.5, 17.5, 28.5, -7.0, 7.0):
    box(f"Road_v{x}", (x, -0.5, 0.012), (1.5, 30, 0.02), M["tape"], 0)
cyl("Pencil", (-30, -21, 0.4), 0.4, 15, M["pencil"], rot=(0, math.pi / 2, 0.25), verts=6)
cyl("PencilTip", (-22.6, -19.1, 0.4), 0.4, 1.4, M["pwood"], rot=(0, math.pi / 2, 0.25), verts=6, r2=0.02)
cyl("Mug", (33, -20, 2.3), 2.1, 4.6, M["mug"])
bpy.data.objects["Mug"].modifiers.new("bevel", "BEVEL").width = 0.05
for k, (x, y) in enumerate(((-7.0, -9.5), (7.0, -12.0), (-17.5, 5.0), (17.5, -5.0), (0, -15.0))):
    runner = bot(f"Runner{k}", (x, y, 1.15), None, 180 if k % 2 else 0, s=0.75)
    box(f"Paper{k}", (x + 0.5, y - 0.4, 1.4), (0.5, 0.05, 0.6), M["paper"], 0)

# big desk lamp over the back right, warm spot light
base, elbow, head = Vector((44, 20, 0.3)), Vector((42, 18, 18)), Vector((26, 10, 22))
cyl("LampBase", (44, 20, 0.2), 3.2, 0.4, M["lamp"])
rod("LampArm1", base, elbow, 0.35, M["lamp"]); rod("LampArm2", elbow, head, 0.35, M["lamp"])
aim = (Vector((2, 0, 0)) - head).normalized()
shade = cyl("LampShade", head + aim * 1.4, 3.6, 4.0, M["lamp"], r2=1.1, verts=48)
shade.rotation_euler = (-aim).to_track_quat("Z", "Y").to_euler()
shade.modifiers.new("solid", "SOLIDIFY").thickness = 0.1
ball("Bulb", head + aim * 2.6, 1.0, M["bulb"])
spot = bpy.data.objects.new("LampLight", bpy.data.lights.new("LampLight", "SPOT")); col.objects.link(spot)
spot.location = head + aim * 3.2; spot.data.energy = 60000; spot.data.color = (1.0, 0.78, 0.5)
spot.data.spot_size = math.radians(110); spot.data.spot_blend = 0.7; spot.data.shadow_soft_size = 2.0
spot.rotation_euler = aim.to_track_quat("-Z", "Y").to_euler()
key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "AREA")); col.objects.link(key)
key.location = (6, -10, 34); key.data.energy = 12000; key.data.color = (1.0, 0.86, 0.68); key.data.size = 22
key.data.specular_factor = 0.15
key.rotation_euler = (Vector((0, 0, 0)) - key.location).to_track_quat("-Z", "Y").to_euler()
fill = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "AREA")); col.objects.link(fill)
fill.location = (-40, -40, 26); fill.data.energy = 3500; fill.data.color = (0.68, 0.76, 1.0); fill.data.size = 24
fill.rotation_euler = (Vector((0, 0, 0)) - fill.location).to_track_quat("-Z", "Y").to_euler()

w = bpy.data.worlds.get("E_world") or bpy.data.worlds.new("E_world"); sc.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.04, 0.055, 0.1, 1); bg.inputs["Strength"].default_value = 1.0

cam = bpy.data.objects.new("EndCam", bpy.data.cameras.new("EndCam")); col.objects.link(cam); sc.camera = cam
for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        sc.render.engine = eng; break
    except TypeError:
        pass
sc.view_settings.view_transform = "AgX"
try:
    sc.view_settings.look = "AgX - Medium High Contrast"
except TypeError:
    pass
try:
    sc.eevee.taa_render_samples = 24
except AttributeError:
    pass
sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 88


def aim_cam(loc, target, lens=38, fstop=2.8):
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens; cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = d.length; cam.data.dof.aperture_fstop = fstop


def _root(o):
    while o.parent:
        o = o.parent
    return o


def shoot(name, res=(1200, 750)):
    """Render one view to docs/rudy/renders/<name>.jpg. name = 'endstate', 'endstate-army',
    'endstate-company' or a room key from ROOMS. A room close-up hides the other buildings and
    the runners, so the room stands alone on the desk under the lamp (Command-room style)."""
    sc.render.resolution_x, sc.render.resolution_y = res
    hidden = []
    if name == "endstate":
        aim_cam((0, -58, 47), (0, -0.5, 0), 31, 7)
        sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    elif name == "endstate-army":
        aim_cam((-14, -46, 30), (-22, 0, 1), 30, 5.6)
    elif name == "endstate-company":
        aim_cam((32, -46, 30), (23, 0, 1), 30, 5.6)
    else:
        keep = ROOMS[name]
        for o in sc.objects:
            rt = _root(o)
            if (rt in ROOMS.values() and rt is not keep) or rt.name.startswith(("Runner", "Paper", "Road_")):
                if not o.hide_render:
                    o.hide_render = True; hidden.append(o)
        o = keep.location
        if name == "modelhq":
            aim_cam((10, -19, 12), (0, 0, 2.0), 36, 3.5)
        else:
            tall = name in ("exec", "release")
            aim_cam((o.x + 10, o.y - 16, 11.5 if tall else 9.5), (o.x + 0.8, o.y + 0.6, 3.2 if tall else 2.0),
                    34 if tall else 40, 2.8)
    sc.render.filepath = f"{OUT}/{name}.jpg"
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    return sc.render.filepath


def shoot_all():
    return [shoot(n) for n in ["endstate", "endstate-army", "endstate-company", *ROOMS.keys()]]


if bpy.app.background and not __import__("os").environ.get("RUDY_NO_RENDER"):
    import sys
    names = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    print([shoot(n) for n in names] if names else shoot_all())


print("end state built:", len(sc.objects), "objects,", len(ROOMS), "buildings")
