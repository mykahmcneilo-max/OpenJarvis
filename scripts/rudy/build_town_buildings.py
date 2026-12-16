"""RUDY Town: build the ten function buildings, export one GLB each, render a preview of each.

Headless:  blender -b --factory-startup --python scripts/rudy/build_town_buildings.py -- GLB_DIR PREVIEW_DIR

Style contract (docs/rudy research, 2026-12-15): one shared army palette, bevelled edges, flat matte colours,
emissive glass for windows, one strong silhouette per building so its job reads at a glance.
Scale: scene units; a RUDY bot is ~2.6 tall, doors are 2.4 x 3.4.
Axes: front of every building = Blender -Y (glTF +Z, the road side). Origin = footprint centre on the ground.

Names the web scene reads (frontend/src/components/Rudy/RudyTown.tsx):
  Door            empty: where bots stand to go in and out
  SpinY_*         spins about the vertical axis (radar, searchlight, globe)
  SpinZ_*         spins about the front axis (turbine blades, gear, vault wheel)
  Flag_*          waves; pivot is at the pole
  Smoke_*         empty: chimney / steam puffs start here
  RT_Glow_Door    material: brightens while bots are inside
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROOT = os.path.dirname(os.path.abspath(__file__))
GLB_DIR = argv[0] if argv else os.path.join(ROOT, "out", "glb")
PREVIEW_DIR = argv[1] if len(argv) > 1 else os.path.join(ROOT, "out", "preview")
ONLY = set(argv[2].split(",")) if len(argv) > 2 and argv[2] else None
os.makedirs(GLB_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)
D = math.radians


def lin(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ---------------------------------------------------------------- palette (rebuilt after every scene reset)
PAL = {
    "olive": ("#5d6d3b", 0.8, 0), "olive_dk": ("#3e4a28", 0.85, 0), "khaki": ("#b8a479", 0.85, 0),
    "sand": ("#d6c59a", 0.9, 0), "concrete": ("#aca89e", 0.9, 0), "concrete_dk": ("#6f6c66", 0.9, 0),
    "slate": ("#3b4352", 0.75, 0), "gun": ("#2d3239", 0.5, 0.55), "steel": ("#8a939c", 0.4, 0.75),
    "wood": ("#8b5b36", 0.85, 0), "wood_dk": ("#5c3a22", 0.85, 0), "brick": ("#a3573e", 0.9, 0),
    "white": ("#ebe5d6", 0.8, 0), "roof_red": ("#8f3c2e", 0.8, 0), "navy": ("#22304c", 0.7, 0),
    "sandbag": ("#b49e6c", 0.95, 0), "board": ("#24382c", 0.9, 0), "sea": ("#3f7fb0", 0.6, 0),
    "gold": ("#d9a93a", 0.3, 0.95), "orange": ("#e07a2a", 0.6, 0), "hazard": ("#e8b923", 0.7, 0),
    "red": ("#b8332c", 0.7, 0), "blue": ("#2f5fae", 0.7, 0), "magenta": ("#9b3a8c", 0.6, 0),
    "green": ("#4c8a3c", 0.7, 0), "coffee": ("#3a2416", 0.3, 0), "black": ("#141518", 0.4, 0),
}
GLOW = {  # name: (base, emission, strength)
    "RT_Glow_Window": ("#ffcf7a", "#ffb850", 2.2), "RT_Glow_Door": ("#ffd890", "#ffc060", 1.2),
    "RT_Glow_Cyan": ("#7fe6ff", "#38e1ff", 1.6), "RT_Glow_Red": ("#ff6a5a", "#ff2a1a", 4.0),
    "RT_Glow_Green": ("#7dff9a", "#3cff6a", 3.0), "RT_Glow_Screen": ("#ff6ad8", "#e83ab8", 2.4),
    "RT_Glow_Light": ("#ffffff", "#fff4d6", 6.0), "RT_Glow_Fire": ("#ffb04a", "#ff7a1a", 5.0),
    "RT_Glow_Gold": ("#ffd970", "#ffb820", 2.0),
}
M = {}


def build_palette():
    M.clear()
    for k, (hx, rough, metal) in PAL.items():
        m = bpy.data.materials.new("RT_" + k.capitalize())
        m.use_nodes = True
        p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        p.inputs["Base Color"].default_value = (*lin(hx), 1)
        p.inputs["Roughness"].default_value = rough
        p.inputs["Metallic"].default_value = metal
        M[k] = m
    for k, (base, em, s) in GLOW.items():
        m = bpy.data.materials.new(k)
        m.use_nodes = True
        p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        p.inputs["Base Color"].default_value = (*lin(base), 1)
        p.inputs["Roughness"].default_value = 0.3
        p.inputs["Emission Color"].default_value = (*lin(em), 1)
        p.inputs["Emission Strength"].default_value = s
        M[k] = m


# ---------------------------------------------------------------- mesh helpers
STATIC = []


def _smooth(o, angle=35):
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=D(angle))
    except Exception:
        pass


def _fin(o, m, bevel=0.0, seg=2, static=True, smooth=None):
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        b = o.modifiers.new("Bevel", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, seg, "ANGLE"
        bpy.ops.object.modifier_apply(modifier=b.name)
    if smooth is not None:
        _smooth(o, smooth)
    o.data.materials.append(M[m])
    if static:
        STATIC.append(o)
    return o


def box(size, loc, m, bevel=0.06, rot=(0, 0, 0), static=True):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    return _fin(o, m, bevel, static=static)


def cyl(r, h, loc, m, verts=24, r2=None, rot=(0, 0, 0), bevel=0.04, static=True, smooth=40):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=h, location=loc, rotation=rot)
    return _fin(bpy.context.object, m, bevel, static=static, smooth=smooth if verts > 8 else None)


def sph(r, loc, m, scale=(1, 1, 1), rot=(0, 0, 0), static=True, ico=0):
    if ico:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=ico, radius=r, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=r, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = scale
    return _fin(o, m, 0, static=static, smooth=None if ico else 60)


def tor(R, r, loc, m, rot=(0, 0, 0), static=True):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=24, minor_segments=8, location=loc, rotation=rot)
    return _fin(bpy.context.object, m, 0, static=static, smooth=60)


def prof(pts, depth, loc, m, bevel=0.05, rot=(0, 0, 0), static=True, smooth=None):
    """Polygon drawn in the XZ plane, extruded `depth` along Y and centred on `loc`."""
    me = bpy.data.meshes.new("prof")
    bm = bmesh.new()
    front = [bm.verts.new((x, -depth / 2, z)) for x, z in pts]
    back = [bm.verts.new((x, depth / 2, z)) for x, z in pts]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("prof", me)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = rot
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    return _fin(o, m, bevel, static=static, smooth=smooth)


def rod(a, b, r, m, static=True, verts=8):
    a, b = Vector(a), Vector(b)
    d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length, location=(a + b) / 2)
    o = bpy.context.object
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return _fin(o, m, 0, static=static)


def empty(name, loc):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.empty_display_size = 0.5
    return o


def group(name, parts, pivot):
    """Join loose parts into one named object whose origin is `pivot` (for Spin_/Flag_ parts)."""
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    bpy.context.scene.cursor.location = pivot
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    o.name = name
    return o


def join_static(name):
    live = [o for o in STATIC if o.name in bpy.data.objects]
    bpy.ops.object.select_all(action="DESELECT")
    for o in live:
        o.select_set(True)
    bpy.context.view_layer.objects.active = live[0]
    bpy.ops.object.join()
    bpy.context.object.name = name
    STATIC.clear()


# ---------------------------------------------------------------- shared dressing
def plinth(w, d, h=0.35, m="concrete_dk"):
    box((w, d, h), (0, 0, h / 2), m, 0.08)
    box((w - 0.3, d - 0.3, 0.04), (0, 0, h + 0.02), "sand", 0.01)  # yard top


def window(x, y, z, w=0.9, h=1.1, face="-Y", m="RT_Glow_Window"):
    """A lit pane with a dark frame on a wall facing -Y, +X or -X."""
    if face == "-Y":
        box((w + 0.22, 0.14, h + 0.22), (x, y, z), "gun", 0.03)
        box((w, 0.08, h), (x, y - 0.06, z), m, 0.0)
        box((w + 0.35, 0.3, 0.12), (x, y - 0.12, z - h / 2 - 0.14), "concrete", 0.02)  # sill
    else:
        s = 1 if face == "+X" else -1
        box((0.14, w + 0.22, h + 0.22), (x, y, z), "gun", 0.03)
        box((0.08, w, h), (x + s * 0.06, y, z), m, 0.0)


def door(x, y, w=2.4, h=3.4, z0=0.35, out=1.6, frame="concrete_dk"):
    """Door on a -Y wall at depth y; adds the Door empty `out` in front of it."""
    box((w + 0.5, 0.3, h + 0.35), (x, y - 0.05, z0 + (h + 0.35) / 2), frame, 0.05)
    box((w, 0.2, h), (x, y - 0.15, z0 + h / 2), "black", 0.02)
    box((w - 0.3, 0.06, h - 0.25), (x, y - 0.27, z0 + (h - 0.25) / 2 + 0.05), "RT_Glow_Door", 0.0)
    box((w + 0.9, 0.9, 0.14), (x, y - 0.55, z0 + h + 0.5), "gun", 0.03)  # little canopy
    empty("Door", (x, y - out, z0))


def sandbags(x, y, n, rot=0.0, rows=2):
    c, s = math.cos(rot), math.sin(rot)
    for r in range(rows):
        for i in range(n - r):
            off = (i - (n - r - 1) / 2) * 0.62
            box((0.6, 0.36, 0.24), (x + c * off, y + s * off, 0.47 + r * 0.22), "sandbag", 0.11, rot=(0, 0, rot))


def lamp(x, y, h=3.2):
    cyl(0.07, h, (x, y, 0.35 + h / 2), "gun", verts=8)
    box((0.5, 0.5, 0.2), (x, y, 0.35 + h + 0.05), "gun", 0.04)
    box((0.36, 0.36, 0.22), (x, y, 0.35 + h - 0.15), "RT_Glow_Window", 0.03)


def crate(x, y, z=0.35, s=0.9, rot=0.0):
    box((s, s, s), (x, y, z + s / 2), "wood", 0.05, rot=(0, 0, rot))
    box((s + 0.04, s * 0.2, s + 0.04), (x, y, z + s / 2), "wood_dk", 0.02, rot=(0, 0, rot))


def flag(name, x, y, h, cloth, z0=0.35):
    cyl(0.09, h, (x, y, z0 + h / 2), "steel", verts=10)
    sph(0.16, (x, y, z0 + h + 0.08), "gold")
    a = box((2.2, 0.06, 1.35), (x + 1.15, y, z0 + h - 0.8), cloth, 0.0, static=False)
    b = box((0.7, 0.07, 0.45), (x + 0.5, y, z0 + h - 0.55), "white", 0.0, static=False)
    group(name, [a, b], (x, y, z0 + h - 0.8))


def tree(x, y, s=1.0):
    cyl(0.18 * s, 1.4 * s, (x, y, 0.35 + 0.7 * s), "wood_dk", verts=8)
    sph(1.0 * s, (x, y, 0.35 + 2.1 * s), "green", ico=1)


def dish(r, loc, tilt, m="white"):
    """Shallow dish facing -Y tilted up by `tilt` degrees; returns its parts (not finished as static)."""
    x, y, z = loc
    d = sph(r, (x, y, z), m, scale=(1, 1, 0.32), rot=(D(90 - tilt), 0, 0), static=False)
    tip = Vector((0, -1, 0))
    tip.rotate(Euler((D(-tilt), 0, 0)))
    f = rod((x, y, z), (x + tip.x * r * 0.9, y + tip.y * r * 0.9, z + tip.z * r * 0.9 + r * 0.25), 0.05, "gun", static=False)
    k = sph(0.14, (x + tip.x * r * 0.9, y + tip.y * r * 0.9, z + tip.z * r * 0.9 + r * 0.25), "RT_Glow_Red", static=False)
    return [d, f, k]


# ---------------------------------------------------------------- the ten buildings
def hq():
    plinth(16, 16)
    box((12, 10, 6), (0, 1, 3.35), "olive", 0.1)
    box((12.3, 10.3, 0.35), (0, 1, 6.4), "concrete", 0.06)
    box((5.6, 2.2, 4.8), (0, -5, 2.75), "concrete", 0.1)            # portico
    box((6.0, 2.6, 0.3), (0, -5, 5.25), "gun", 0.05)
    door(0, -6.1)
    box((5.4, 1.4, 0.18), (0, -7.2, 0.44), "concrete", 0.04)         # step
    star = [(math.cos(D(90 + i * 36)) * (0.95 if i % 2 == 0 else 0.4), math.sin(D(90 + i * 36)) * (0.95 if i % 2 == 0 else 0.4)) for i in range(10)]
    prof(star, 0.18, (0, -2.08, 8.2), "RT_Glow_Gold", 0.02)
    for x in (-4.6, -3.2, 3.2, 4.6):
        for z in (2.3, 4.5):
            window(x, -4.02, z)
    for y in (-1.5, 1.5, 4.0):
        for z in (2.3, 4.5):
            window(6.02, y, z, face="+X")
            window(-6.02, y, z, face="-X")
    box((8, 7, 3.2), (0, 1.5, 8.15), "concrete", 0.1)
    box((8.3, 7.3, 0.3), (0, 1.5, 9.85), "olive_dk", 0.05)
    box((6.4, 5.4, 1.8), (0, 1.5, 10.9), "RT_Glow_Cyan", 0.04)        # control room glass
    for x in (-3.2, -1.1, 1.1, 3.2):
        box((0.22, 5.6, 1.8), (x, 1.5, 10.9), "gun", 0.02)
    box((7.2, 6.2, 0.45), (0, 1.5, 12.0), "gun", 0.08)
    cyl(0.12, 6, (-2.6, 3.0, 15.2), "steel", verts=8)
    for z in (13.6, 15.2, 16.8):
        box((0.9, 0.08, 0.08), (-2.6, 3.0, z), "steel", 0)
    sph(0.32, (-2.6, 3.0, 18.3), "RT_Glow_Red")
    # radar on the roof
    parts = [cyl(0.18, 1.3, (2.2, 2.6, 12.9), "gun", verts=10, static=False)]
    parts += dish(1.6, (2.2, 2.6, 13.9), 25)
    group("SpinY_Radar", parts, (2.2, 2.6, 12.2))
    flag("Flag_HQ", -6.8, -6.8, 9.0, "navy")
    sandbags(-4.6, -7.3, 4)
    sandbags(4.6, -7.3, 4)
    lamp(-3.3, -7.6)
    lamp(3.3, -7.6)
    for x, y in ((6.6, -6.6), (6.6, 6.6), (-6.6, 6.6)):
        crate(x, y)


def intel():
    plinth(14, 14)
    cyl(4.6, 4.0, (0, 1, 2.35), "concrete", verts=32)
    cyl(4.66, 0.8, (0, 1, 3.0), "RT_Glow_Cyan", verts=32, bevel=0)
    for i in range(16):
        a = D(i * 22.5)
        box((0.25, 0.25, 0.9), (math.cos(a) * 4.68, 1 + math.sin(a) * 4.68, 3.0), "gun", 0, rot=(0, 0, a))
    cyl(4.9, 0.3, (0, 1, 4.45), "gun", verts=32)
    sph(3.9, (0, 1, 4.6), "white", scale=(1, 1, 0.95), ico=2)       # geodesic radome
    box((3.4, 2.6, 3.8), (0, -3.9, 2.25), "olive", 0.08)
    door(0, -5.2, w=2.2)
    # lattice tower with the big dish
    tx, ty, top = 4.6, 4.4, 11.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            rod((tx + sx * 1.3, ty + sy * 1.3, 0.35), (tx + sx * 0.5, ty + sy * 0.5, top), 0.1, "steel")
    for z0 in (2.5, 5.0, 7.5):
        k = 1.3 - (z0 / top) * 0.8
        for (ax, ay), (bx, by) in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            rod((tx + ax * k, ty + ay * k, z0), (tx + bx * k, ty + by * k, z0), 0.05, "steel")
    box((1.8, 1.8, 0.25), (tx, ty, top + 0.1), "gun", 0.03)
    sph(0.25, (tx + 0.8, ty + 0.8, top + 0.4), "RT_Glow_Red")
    parts = [cyl(0.2, 0.9, (tx, ty, top + 0.65), "gun", verts=10, static=False)]
    parts += dish(2.0, (tx, ty, top + 1.6), 30)
    group("SpinY_Dish", parts, (tx, ty, top + 0.2))
    for x, y, t in ((-5.0, -4.6, 55), (-5.6, 2.2, 70)):
        cyl(0.12, 1.2, (x, y, 0.95), "gun", verts=8)
        for p in dish(0.9, (x, y, 1.7), t):
            STATIC.append(p)
    sandbags(3.2, -6.0, 4)
    lamp(-2.4, -6.4)


def academy():
    plinth(14, 12)
    box((11, 7, 4.5), (0, 1.5, 2.6), "brick", 0.08)
    box((11.3, 7.3, 0.3), (0, 1.5, 0.5), "concrete", 0.04)
    prof([(-6.0, 0), (6.0, 0), (0, 2.8)], 8.0, (0, 1.5, 4.85), "slate", 0.08)
    box((7.2, 2.8, 0.3), (0, -3.3, 4.35), "white", 0.05)
    prof([(-3.6, 0), (3.6, 0), (0, 1.4)], 2.8, (0, -3.3, 4.5), "white", 0.05)
    for x in (-2.6, -1.0, 1.0, 2.6):
        cyl(0.28, 3.7, (x, -4.3, 2.35), "white", verts=12)
    door(0, -2.0, w=2.2)
    box((5.6, 2.6, 0.18), (0, -3.4, 0.44), "concrete", 0.04)
    for x in (-4.3, 4.3):
        window(x, -2.02, 2.6, w=1.2, h=1.6)
    for y in (-0.3, 1.5, 3.3):
        window(5.52, y, 2.6, w=1.1, h=1.5, face="+X")
        window(-5.52, y, 2.6, w=1.1, h=1.5, face="-X")
    # bell tower
    box((2.0, 2.0, 2.0), (0, 1.5, 7.2), "white", 0.06)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((0.25, 0.25, 1.4), (sx * 0.8, 1.5 + sy * 0.8, 8.9), "white", 0.03)
    cyl(0.45, 0.8, (0, 1.5, 8.9), "gold", r2=0.15, verts=16)
    cyl(1.6, 1.8, (0, 1.5, 10.5), "roof_red", r2=0.0, verts=4, rot=(0, 0, D(45)), bevel=0.03)
    cyl(0.6, 0.12, (0, 0.44, 7.25), "white", verts=24, rot=(D(90), 0, 0))
    box((0.06, 0.05, 0.45), (0, 0.36, 7.4), "black", 0)
    box((0.35, 0.05, 0.06), (0.15, 0.36, 7.25), "black", 0)
    # globe in the yard
    cyl(0.45, 1.2, (-5.2, -4.4, 0.95), "wood", verts=12)
    g = [sph(0.9, (-5.2, -4.4, 2.5), "sea", static=False),
         sph(0.5, (-5.6, -4.9, 2.7), "green", scale=(1, 0.6, 0.7), static=False),
         sph(0.35, (-4.7, -4.5, 2.2), "green", scale=(0.8, 1, 0.8), static=False),
         tor(1.05, 0.05, (-5.2, -4.4, 2.5), "gold", rot=(D(90), D(23), 0), static=False)]
    group("SpinY_Globe", g, (-5.2, -4.4, 2.5))
    for x in (3.8, 5.8):
        cyl(0.07, 1.8, (x, -4.6, 1.25), "wood_dk", verts=8)
    box((2.4, 0.14, 1.3), (4.8, -4.6, 1.75), "board", 0.03)
    box((2.6, 0.18, 0.1), (4.8, -4.6, 2.45), "wood", 0.01)
    tree(5.6, 4.6, 1.1)
    tree(-5.8, 4.4, 0.9)
    flag("Flag_Academy", -6.2, -1.0, 7.0, "blue")


def workshop():
    plinth(16, 12)
    box((13, 9, 5), (0, 1, 2.85), "khaki", 0.1)
    box((13.2, 9.2, 0.5), (0, 1, 0.6), "olive_dk", 0.05)
    for i in range(3):
        x0 = -6.5 + i * 13 / 3
        x1 = x0 + 13 / 3
        prof([(x0, 0), (x1, 0), (x1, 2.2)], 9.0, (0, 1, 5.35), "gun", 0.05)
        box((0.1, 8.6, 1.9), (x1 - 0.12, 1, 6.4), "RT_Glow_Window", 0)
    # roll-up door, hazard frame
    box((5.8, 0.3, 4.4), (0, -3.55, 2.55), "gun", 0.05)
    box((5.0, 0.1, 3.0), (0, -3.72, 1.85), "RT_Glow_Door", 0)
    box((5.2, 0.3, 1.2), (0, -3.75, 3.95), "steel", 0.03)
    for k in range(8):
        box((0.35, 0.32, 0.5), (-2.75 if k % 2 else 2.75, -3.8, 0.6 + k // 2 * 0.95 + (0.48 if k % 2 else 0)), "hazard", 0.02)
    empty("Door", (0, -5.3, 0.35))
    for x in (-4.6, 4.6):
        window(x, -3.52, 3.7, w=1.6, h=1.0)
    cyl(0.55, 5.5, (4.6, 4.2, 8.1), "brick", verts=12)
    cyl(0.7, 0.35, (4.6, 4.2, 10.9), "gun", verts=12)
    empty("Smoke_Chimney", (4.6, 4.2, 11.2))
    # facade gear
    gear = [cyl(1.25, 0.3, (-4.6, -3.75, 1.6), "orange", verts=20, rot=(D(90), 0, 0), static=False),
            cyl(0.4, 0.42, (-4.6, -3.8, 1.6), "gun", verts=12, rot=(D(90), 0, 0), static=False)]
    for i in range(10):
        a = D(i * 36)
        gear.append(box((0.42, 0.3, 0.5), (-4.6 + math.cos(a) * 1.4, -3.75, 1.6 + math.sin(a) * 1.4), "orange", 0.03, rot=(0, -a, 0), static=False))
    group("SpinZ_Gear", gear, (-4.6, -3.75, 1.6))
    # gantry crane
    for y in (-4.8, 3.6):
        box((0.45, 0.45, 6.4), (7.3, y, 3.55), "orange", 0.04)
    box((0.6, 9.2, 0.6), (7.3, -0.6, 6.9), "orange", 0.05)
    rod((7.3, -3.0, 6.6), (7.3, -3.0, 3.3), 0.04, "gun")
    box((0.5, 0.5, 0.5), (7.3, -3.0, 3.1), "hazard", 0.05)
    crate(6.6, -5.0)
    crate(5.7, -5.2, s=0.8, rot=0.4)
    crate(6.2, -5.1, z=1.25, s=0.7, rot=0.2)
    crate(-6.6, -5.2)
    flag("Flag_Workshop", -7.2, 4.8, 7.5, "orange")


def studio():
    plinth(14, 12)
    box((10, 8, 6.6), (0, 1.5, 3.65), "navy", 0.1)
    box((10.3, 8.3, 0.3), (0, 1.5, 7.1), "gun", 0.05)
    box((8.2, 0.4, 3.6), (0, -2.65, 5.0), "gun", 0.06)
    box((7.6, 0.1, 3.0), (0, -2.9, 5.0), "RT_Glow_Screen", 0)
    door(0, -2.5, w=2.4, h=2.8)
    box((1.8, 0.35, 0.6), (3.4, -2.75, 2.4), "RT_Glow_Red", 0.04)
    for x in (-3.6, 3.6):
        box((0.12, 0.2, 6.6), (x + (0.9 if x > 0 else -0.9), -2.55, 3.65), "RT_Glow_Screen", 0)
    # uplink dish and mast
    cyl(0.5, 1.0, (-2.4, 2.5, 7.75), "gun", verts=10)
    for p in dish(2.2, (-2.4, 2.5, 9.2), 40):
        STATIC.append(p)
    cyl(0.16, 8.0, (3.4, 3.4, 11.2), "steel", verts=8)
    for z in (9.0, 11.0, 13.0):
        tor(0.5, 0.06, (3.4, 3.4, z), "RT_Glow_Screen")
    sph(0.28, (3.4, 3.4, 15.3), "RT_Glow_Red")
    # spotlights on tripods
    spot = []
    for x, a in ((-5.4, -25), (5.4, 25)):
        for k in range(3):
            t = D(k * 120)
            rod((x, -4.6, 2.2), (x + math.cos(t) * 0.7, -4.6 + math.sin(t) * 0.7, 0.35), 0.05, "gun")
        cyl(0.45, 0.9, (x, -4.6, 2.5), "gun", verts=16, rot=(D(-60), 0, D(a)))
        spot.append(x)
    sph(0.36, (-5.4 + 0.15, -5.0, 2.75), "RT_Glow_Light", scale=(1, 0.5, 1))
    sph(0.36, (5.4 - 0.15, -5.0, 2.75), "RT_Glow_Light", scale=(1, 0.5, 1))
    for x in (-5.4, 5.4):
        for y in (0.5, 3.0):
            window(x * 0.926, y, 4.2, w=1.0, h=2.2, face="+X" if x > 0 else "-X", m="RT_Glow_Screen")
    flag("Flag_Studio", -6.3, 4.8, 7.0, "magenta")


def power():
    plinth(16, 14)
    box((8, 6, 4), (-3, 1, 2.35), "concrete", 0.1)
    box((8.3, 6.3, 0.3), (-3, 1, 4.45), "gun", 0.05)
    for x in (-5.5, -3, -0.5):
        box((1.0, 1.0, 0.6), (x, 1.8, 4.9), "steel", 0.04)
    door(-3, -2.0, w=2.2)
    bolt = [(-0.2, 0.9), (0.45, 0.9), (0.05, 0.15), (0.4, 0.15), (-0.35, -0.9), (-0.05, -0.15), (-0.4, -0.15)]
    prof(bolt, 0.15, (-5.6, -2.08, 2.6), "RT_Glow_Gold", 0.02)
    for x in (-1.2, -0.6, 0.0):
        sph(0.16, (x, -2.08, 3.3), "RT_Glow_Green")
    # cooling tower (hyperboloid from two cones)
    cyl(2.8, 4.6, (4.0, 3.2, 2.65), "concrete", r2=1.8, verts=32, bevel=0)
    cyl(1.8, 3.0, (4.0, 3.2, 6.45), "concrete", r2=2.2, verts=32, bevel=0)
    cyl(2.25, 0.3, (4.0, 3.2, 8.0), "concrete_dk", verts=32)
    for k in range(3):
        box((5.0, 0.08, 0.25), (4.0, 3.2, 1.2 + k * 0.4), "olive_dk", 0)
    empty("Smoke_Tower", (4.0, 3.2, 8.4))
    # fuel tanks + pipes
    for y in (-3.0, -5.3):
        cyl(1.0, 3.8, (3.6, y, 1.45), "olive", verts=20, rot=(0, D(90), 0))
        for x in (2.4, 4.8):
            box((0.4, 1.6, 0.5), (x, y, 0.6), "gun", 0.03)
    rod((1.6, -3.0, 1.45), (1.0, -3.0, 1.45), 0.18, "steel")
    rod((1.0, -3.0, 1.45), (1.0, -1.9, 1.45), 0.18, "steel")
    rod((5.6, -3.0, 2.3), (5.6, 1.0, 2.3), 0.16, "steel")
    rod((5.6, 1.0, 2.3), (4.0, 1.0, 2.3), 0.16, "steel")
    # wind turbine
    tx, ty, th = -6.4, 4.8, 11.5
    cyl(0.38, th, (tx, ty, 0.35 + th / 2), "white", r2=0.2, verts=12)
    box((0.7, 1.6, 0.7), (tx, ty + 0.2, th + 0.4), "white", 0.12)
    hub = (tx, ty - 0.75, th + 0.4)
    blades = [sph(0.32, hub, "white", scale=(1, 1.4, 1), static=False)]
    for k in range(3):
        a = D(90 + k * 120)
        c = Vector((math.cos(a) * 2.4, 0, math.sin(a) * 2.4))
        blades.append(box((0.45, 0.12, 4.6), (hub[0] + c.x, hub[1], hub[2] + c.z), "white", 0.05, rot=(0, -a + D(90), 0), static=False))
    group("SpinZ_Blades", blades, hub)
    sandbags(-6.4, -5.8, 3)
    lamp(0.2, -6.2)
    flag("Flag_Power", -7.4, -6.2, 6.5, "green")


def security():
    plinth(14, 14)
    R = 6.4
    side = 2 * R * math.sin(D(22.5))
    apo = R * math.cos(D(22.5))
    for k in range(8):
        a = D(-90 + k * 45)
        cx, cy = math.cos(a) * apo, math.sin(a) * apo
        if k == 0:  # gate side: two pillars and an arch beam
            for s in (-1, 1):
                box((0.9, 0.9, 3.8), (s * 1.75, cy, 2.25), "concrete_dk", 0.08)
                sph(0.25, (s * 1.75, cy - 0.1, 4.4), "RT_Glow_Red")
            box((4.4, 0.8, 0.6), (0, cy, 3.9), "gun", 0.05)
            for s in (-1, 1):
                box((side / 2 - 1.3, 0.6, 2.4), (s * (side / 4 + 1.6), cy, 1.55), "concrete", 0.06)
            continue
        box((side + 0.25, 0.6, 2.4), (cx, cy, 1.55), "concrete", 0.06, rot=(0, 0, a + D(90)))
        for j in (-1, 0, 1):
            ox, oy = math.cos(a + D(90)) * j * side / 3, math.sin(a + D(90)) * j * side / 3
            box((0.6, 0.7, 0.5), (cx + ox, cy + oy, 3.0), "concrete", 0.04, rot=(0, 0, a + D(90)))
    empty("Door", (0, -apo - 1.5, 0.35))
    box((2.6, 0.06, 0.08), (0, -apo + 0.05, 3.55), "RT_Glow_Door", 0)
    # tower
    cyl(2.5, 11.5, (0, 1.2, 6.1), "concrete_dk", r2=1.8, verts=4, rot=(0, 0, D(45)), bevel=0.06)
    for z in (4.0, 7.0, 10.0):
        window(0, 1.2 - 1.6 + (z - 4) * 0.05, z, w=0.5, h=0.9, m="RT_Glow_Cyan")
    prof([(-0.7, 0.6), (0, 0.9), (0, -0.7), (-0.6, -0.3)], 0.15, (0, -0.85, 6.4), "red", 0.02)
    prof([(0.7, 0.6), (0, 0.9), (0, -0.7), (0.6, -0.3)], 0.15, (0, -0.85, 6.4), "blue", 0.02)
    box((4.6, 4.6, 0.4), (0, 1.2, 12.0), "gun", 0.06)
    box((4.2, 4.2, 2.2), (0, 1.2, 13.3), "olive", 0.08)
    box((4.35, 4.35, 0.9), (0, 1.2, 13.5), "RT_Glow_Cyan", 0.03)
    cyl(3.4, 1.4, (0, 1.2, 15.1), "gun", r2=0.3, verts=4, rot=(0, 0, D(45)), bevel=0.04)
    sl = [box((0.6, 0.6, 0.5), (0, 1.2, 16.0), "gun", 0.05, static=False),
          cyl(0.42, 0.9, (0, 0.8, 16.55), "steel", verts=16, rot=(D(80), 0, 0), static=False),
          cyl(0.36, 0.06, (0, 0.33, 16.47), "RT_Glow_Light", verts=16, rot=(D(80), 0, 0), static=False)]
    group("SpinY_Search", sl, (0, 1.2, 16.0))
    sandbags(-3.2, -1.6, 3, rot=D(20))
    sandbags(3.2, -1.6, 3, rot=D(-20))
    crate(-3.2, 3.8)
    crate(3.4, 3.6, rot=0.5)


def vault():
    box((14, 14, 0.3), (0, 0, 0.15), "concrete_dk", 0.06)
    box((12.6, 12.6, 0.3), (0, 0.4, 0.45), "white", 0.06)
    box((10, 8, 5), (0, 1.5, 3.1), "white", 0.1)
    for x in (-4.4, -3.0, -1.6, 1.6, 3.0, 4.4):
        cyl(0.34, 4.3, (x, -3.6, 2.75), "white", verts=12)
        box((0.85, 0.85, 0.22), (x, -3.6, 0.71), "concrete", 0.03)
        box((0.85, 0.85, 0.22), (x, -3.6, 5.0), "concrete", 0.03)
    box((10.4, 2.4, 0.6), (0, -3.4, 5.4), "white", 0.06)
    prof([(-5.3, 0), (5.3, 0), (0, 1.8)], 2.4, (0, -3.4, 5.7), "white", 0.06)
    prof([(-3.3, 0.25), (3.3, 0.25), (0, 1.3)], 0.1, (0, -4.62, 5.7), "gold", 0.02)
    box((10.4, 8.4, 0.4), (0, 1.5, 5.8), "concrete", 0.06)
    cyl(3.1, 0.9, (0, 2.0, 6.45), "white", verts=32)
    sph(3.0, (0, 2.0, 6.9), "gold", scale=(1, 1, 0.78))
    cyl(0.4, 0.9, (0, 2.0, 9.6), "white", verts=12)
    sph(0.45, (0, 2.0, 10.3), "RT_Glow_Gold")
    # round vault door + spinning wheel
    cyl(1.9, 0.3, (0, -2.55, 2.55), "concrete_dk", verts=32, rot=(D(90), 0, 0))
    cyl(1.6, 0.45, (0, -2.7, 2.55), "steel", verts=32, rot=(D(90), 0, 0))
    for k in range(12):
        a = D(k * 30)
        cyl(0.12, 0.2, (math.cos(a) * 1.35, -2.95, 2.55 + math.sin(a) * 1.35), "gold", verts=10, rot=(D(90), 0, 0))
    wh = [tor(0.75, 0.09, (0, -3.05, 2.55), "gold", rot=(D(90), 0, 0), static=False),
          cyl(0.22, 0.3, (0, -3.05, 2.55), "gold", verts=12, rot=(D(90), 0, 0), static=False)]
    for k in range(3):
        a = D(k * 60)
        wh.append(box((1.5, 0.1, 0.12), (0, -3.05, 2.55), "gold", 0.02, rot=(0, a, 0), static=False))
    group("SpinZ_Wheel", wh, (0, -3.05, 2.55))
    box((2.6, 0.06, 0.1), (0, -2.42, 4.6), "RT_Glow_Door", 0)
    empty("Door", (0, -6.0, 0.35))
    for x, y in ((-5.6, -5.6), (5.6, -5.6)):
        for k in range(4):
            cyl(0.42, 0.18, (x + (k % 2) * 0.2, y, 0.42 + k * 0.19), "gold", verts=16)
    for k in range(3):
        box((0.8, 0.4, 0.28), (5.2 - k * 0.3, -4.6, 0.75 + k * 0.29), "gold", 0.04)
    for y in (-0.5, 2.0, 4.5):
        window(5.02, y, 3.0, w=0.8, h=2.0, face="+X")
        window(-5.02, y, 3.0, w=0.8, h=2.0, face="-X")
    lamp(-6.2, -6.2)
    lamp(6.2, -6.2)


def barracks():
    plinth(16, 12)
    semi = [(math.cos(D(a)) * 3.6, math.sin(D(a)) * 3.6) for a in range(0, 181, 15)]
    prof(semi, 10.4, (-2.2, 1.2, 0.35), "olive", 0.04, smooth=30)
    for y in (-2.6, 0.0, 2.6, 5.2):
        ring = [(math.cos(D(a)) * 3.7, math.sin(D(a)) * 3.7) for a in range(0, 181, 15)] + \
               [(math.cos(D(a)) * 3.5, math.sin(D(a)) * 3.5) for a in range(180, -1, -15)]
        prof(ring, 0.25, (-2.2, y, 0.35), "olive_dk", 0)
    prof([(math.cos(D(a)) * 3.55, math.sin(D(a)) * 3.55) for a in range(0, 181, 15)], 0.2, (-2.2, -4.05, 0.35), "khaki", 0.02)
    door(-2.2, -4.15, w=2.0, h=2.9)
    for x in (-4.4, 0.0):
        cyl(0.45, 0.14, (x, -4.2, 2.2), "gun", verts=16, rot=(D(90), 0, 0))
        cyl(0.36, 0.1, (x, -4.28, 2.2), "RT_Glow_Window", verts=16, rot=(D(90), 0, 0))
    # water tower
    wx, wy = 4.8, 3.4
    for sx in (-1, 1):
        for sy in (-1, 1):
            rod((wx + sx * 1.3, wy + sy * 1.3, 0.35), (wx + sx * 1.0, wy + sy * 1.0, 6.2), 0.12, "wood_dk")
    for z in (2.2, 4.4):
        for (ax, ay), (bx, by) in (((-1, -1), (1, 1)), ((1, -1), (-1, 1))):
            rod((wx + ax * 1.2, wy + ay * 1.2, z - 1), (wx + bx * 1.1, wy + by * 1.1, z + 1), 0.05, "wood_dk")
    box((2.8, 2.8, 0.25), (wx, wy, 6.25), "wood_dk", 0.04)
    cyl(1.5, 2.3, (wx, wy, 7.55), "wood", verts=20)
    for z in (6.9, 7.9, 8.5):
        cyl(1.53, 0.1, (wx, wy, z), "gun", verts=20, bevel=0)
    cyl(1.7, 1.2, (wx, wy, 9.3), "roof_red", r2=0.1, verts=20)
    # campfire and benches
    fx, fy = 3.6, -3.6
    for k in range(6):
        a = D(k * 60)
        box((0.5, 0.4, 0.35), (fx + math.cos(a) * 0.75, fy + math.sin(a) * 0.75, 0.52), "concrete_dk", 0.1)
    for a in (20, 110):
        cyl(0.12, 1.1, (fx, fy, 0.55), "wood_dk", verts=8, rot=(0, D(90), D(a)))
    cyl(0.4, 0.9, (fx, fy, 0.95), "RT_Glow_Fire", r2=0.0, verts=6, bevel=0)
    empty("Smoke_Fire", (fx, fy, 1.5))
    for y, r in ((-5.4, 0), (-1.8, 0)):
        box((2.4, 0.5, 0.18), (fx, y, 0.85), "wood", 0.03)
        for sx in (-1, 1):
            box((0.15, 0.4, 0.5), (fx + sx * 0.95, y, 0.6), "wood_dk", 0.02)
    sandbags(-6.4, -5.4, 3)
    flag("Flag_Barracks", -7.2, -2.0, 7.0, "olive_dk")
    crate(1.2, 4.9)


def mess():
    plinth(14, 12)
    box((11, 7, 3.8), (0, 1.5, 2.25), "wood", 0.08)
    for x in (-5.4, -1.8, 1.8, 5.4):
        box((0.3, 7.2, 3.8), (x, 1.5, 2.25), "wood_dk", 0.03)
    prof([(-6.0, 0), (6.0, 0), (0, 1.6)], 8.0, (0, 1.5, 4.15), "roof_red", 0.06)
    for k in range(8):
        box((1.36, 2.3, 0.12), (-4.76 + k * 1.36, -3.1, 3.55), "white" if k % 2 else "red", 0.0, rot=(D(-14), 0, 0))
    box((11.1, 0.12, 0.3), (0, -4.25, 3.2), "gun", 0.02)
    box((4.6, 0.12, 1.4), (-2.2, -2.02, 2.2), "gun", 0.03)
    box((4.2, 0.08, 1.1), (-2.2, -2.08, 2.2), "RT_Glow_Window", 0)
    box((4.8, 0.8, 0.15), (-2.2, -2.4, 1.45), "wood_dk", 0.02)
    door(3.4, -2.0, w=2.0, h=3.0)
    # giant coffee mug on the roof
    mx, my = -2.8, 1.5
    cyl(1.3, 2.1, (mx, my, 5.75), "white", verts=24)
    cyl(1.12, 0.05, (mx, my, 6.78), "coffee", verts=24, bevel=0)
    tor(0.62, 0.17, (mx + 1.45, my, 5.75), "white", rot=(D(90), 0, 0))
    empty("Smoke_Mug", (mx, my, 7.2))
    cyl(0.4, 2.0, (3.6, 3.6, 5.6), "brick", verts=10)
    empty("Smoke_Chimney", (3.6, 3.6, 6.8))
    # picnic tables
    for tx in (-3.4, 0.6):
        box((2.6, 1.2, 0.14), (tx, -5.2, 1.15), "wood", 0.03)
        for sy in (-1, 1):
            box((2.6, 0.4, 0.1), (tx, -5.2 + sy * 0.95, 0.75), "wood", 0.02)
        for sx in (-1, 1):
            box((0.14, 2.2, 0.12), (tx + sx * 1.0, -5.2, 0.7), "wood_dk", 0.02, rot=(0, 0, 0))
            box((0.14, 0.14, 0.8), (tx + sx * 1.0, -5.2, 0.75), "wood_dk", 0.02)
    for tx in (-3.4, 0.6):
        cyl(0.18, 0.3, (tx - 0.5, -5.2, 1.37), "white", verts=12)
        cyl(0.18, 0.3, (tx + 0.6, -5.0, 1.37), "white", verts=12)
    box((1.2, 0.12, 1.6), (6.0, -4.8, 1.6), "board", 0.03)
    cyl(0.06, 1.2, (6.0, -4.8, 0.7), "wood_dk", verts=6)
    lamp(5.8, -2.8)


BUILDINGS = {
    "hq": hq, "intel": intel, "academy": academy, "workshop": workshop, "studio": studio,
    "power": power, "security": security, "vault": vault, "barracks": barracks, "mess": mess,
}


# ---------------------------------------------------------------- preview stage
def preview(name):
    scene = bpy.context.scene
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            pass
    try:
        scene.view_settings.view_transform = "AgX"
    except TypeError:
        pass
    scene.render.resolution_x, scene.render.resolution_y = 720, 560
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    g = bpy.context.object
    gm = bpy.data.materials.new("PREVIEW_Ground")
    gm.use_nodes = True
    p = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = (*lin("#7f9a55"), 1)
    p.inputs["Roughness"].default_value = 1.0
    g.data.materials.append(gm)
    world = bpy.data.worlds.new("W")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*lin("#bcd4e3"), 1)
    bg.inputs["Strength"].default_value = 0.9
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy = 3.2
    sun.color = lin("#ffe1b8")
    sun.angle = D(4)
    so = bpy.data.objects.new("Sun", sun)
    scene.collection.objects.link(so)
    so.rotation_euler = (D(48), D(-12), D(-35))
    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 42
    cam = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (19, -27, 17)
    cam.rotation_euler = (Vector((0, 0, 4.5)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = os.path.join(PREVIEW_DIR, f"{name}.png")
    bpy.ops.render.render(write_still=True)


for name, fn in BUILDINGS.items():
    if ONLY and name not in ONLY:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_palette()
    fn()
    join_static(f"{name}_body")
    bpy.ops.object.select_all(action="DESELECT")
    path = os.path.join(GLB_DIR, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_apply=True, export_animations=False)
    print("EXPORTED", path, os.path.getsize(path))
    preview(name)
