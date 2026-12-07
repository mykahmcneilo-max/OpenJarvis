"""RUDY cinematic look pass (2026-12-07). Mykah: "it doesn't look movie quality".
Research (Blender Skills pack from the saved TikToks: lighting, lookdev, rendering, compositing skills;
Blender Studio Sprite Fright lighting class; miniature-render write-ups) says the gap is:
  1. engine: path-traced Cycles + denoise, not EEVEE previews
  2. one motivated warm key (the desk lamp) against cool moonlight, high contrast, no flat fill
  3. atmosphere: a thin volumetric haze so the lamp throws visible light shafts
  4. surfaces with imperfection: procedural wood grain, plaster, tile, brushed steel, scanline screens
  5. a real world around the miniature: blurred bookshelf, window, books behind the desk
  6. miniature camera: low angle, longer lens, very shallow depth of field focused on the hero prop
  7. finish: AgX punchy contrast, glare on emissives, slight lens distortion, vignette, letterbox
Builds the scene from blender_endstate.py (no EEVEE renders), upgrades it, renders hero shots.
Run: blender -b --factory-startup --python docs/rudy/renders/blender_cinematic.py [-- shot names]
Shots: hero-command, hero-base, hero-modelhq, hero-release, hero-intel (see SHOTS).
"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector

os.environ["RUDY_NO_RENDER"] = "1"
HERE = os.path.dirname(os.path.abspath(__file__))
g = {"__name__": "rudy_endstate"}
exec(open(os.path.join(HERE, "blender_endstate.py"), encoding="utf-8").read(), g)
sc, M, ROOMS, col, box, cyl = g["sc"], g["M"], g["ROOMS"], g["col"], g["box"], g["cyl"]
SAMPLES = int(os.environ.get("RUDY_SAMPLES", "192"))


# ---------- 1. engine ----------
sc.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind; prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type != "CPU"
            break
        except TypeError:
            continue
    sc.cycles.device = "GPU"
except Exception as e:  # CPU still works, just slower
    print("GPU setup failed:", e)
sc.cycles.samples = SAMPLES; sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.02
sc.cycles.use_denoising = True
try:
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
except TypeError:
    pass
sc.cycles.max_bounces = 8; sc.cycles.volume_bounces = 1; sc.cycles.caustics_reflective = False; sc.cycles.caustics_refractive = False
sc.cycles.volume_step_rate = 4.0
sc.view_settings.view_transform = "AgX"
for look in ("AgX - Punchy", "AgX - Medium High Contrast"):
    try:
        sc.view_settings.look = look; break
    except TypeError:
        pass
sc.view_settings.exposure = 0.35


# ---------- 4. surfaces with imperfection (procedural, no downloads) ----------
def nodes(m):
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    return nt, b


def coord(nt, scale):
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = scale; nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    return mp.outputs["Vector"]


def ramp(nt, src, c1, c2, p1=0.3, p2=0.7):
    r = nt.nodes.new("ShaderNodeValToRGB"); nt.links.new(src, r.inputs["Fac"])
    r.color_ramp.elements[0].position = p1; r.color_ramp.elements[0].color = (*c1, 1)
    r.color_ramp.elements[1].position = p2; r.color_ramp.elements[1].color = (*c2, 1)
    return r.outputs["Color"]


def bump(nt, b, height_src, strength):
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = strength
    bp.inputs["Distance"].default_value = 0.02
    nt.links.new(height_src, bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])


def noise(nt, vec, scale, detail=8.0, rough=0.6):
    n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough
    nt.links.new(vec, n.inputs["Vector"]); return n.outputs["Fac"]


def wood(m, c1, c2, scale=(0.35, 3.0, 0.35), rough=0.42):
    nt, b = nodes(m)
    v = coord(nt, scale)
    wv = nt.nodes.new("ShaderNodeTexWave"); wv.wave_type = "RINGS"; wv.inputs["Scale"].default_value = 2.2
    wv.inputs["Distortion"].default_value = 6.0; wv.inputs["Detail"].default_value = 4.0
    nt.links.new(v, wv.inputs["Vector"])
    nt.links.new(ramp(nt, wv.outputs["Fac"], c1, c2, 0.2, 0.9), b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Coat Weight"].default_value = 0.25
    b.inputs["Coat Roughness"].default_value = 0.25
    bump(nt, b, wv.outputs["Fac"], 0.08)


def plaster(m, c1, c2, rough=0.88):
    nt, b = nodes(m)
    f = noise(nt, coord(nt, (1, 1, 1)), 18.0)
    nt.links.new(ramp(nt, f, c1, c2, 0.35, 0.65), b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    bump(nt, b, noise(nt, coord(nt, (1, 1, 1)), 90.0, 4.0), 0.06)


def tiles(m, c1, c2):
    nt, b = nodes(m)
    br = nt.nodes.new("ShaderNodeTexBrick"); br.inputs["Scale"].default_value = 1.4
    br.inputs["Mortar Size"].default_value = 0.01; br.offset = 0.0
    br.inputs["Color1"].default_value = (*c1, 1); br.inputs["Color2"].default_value = (*c2, 1)
    br.inputs["Mortar"].default_value = (0.25, 0.25, 0.24, 1)
    nt.links.new(coord(nt, (1, 1, 1)), br.inputs["Vector"])
    nt.links.new(br.outputs["Color"], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 0.35
    bump(nt, b, br.outputs["Fac"], 0.15)


def plastic(m, rough=0.45, var=0.08):
    """toy vinyl: keep the colour, add soft variation, sheen and a little subsurface"""
    nt, b = nodes(m)
    base = tuple(b.inputs["Base Color"].default_value)[:3]
    f = noise(nt, coord(nt, (1, 1, 1)), 6.0, 3.0)
    nt.links.new(ramp(nt, f, tuple(c * (1 - var) for c in base), tuple(min(1, c * (1 + var)) for c in base)), b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Subsurface Weight"].default_value = 0.08
    b.inputs["Sheen Weight"].default_value = 0.2


def brushed(m):
    nt, b = nodes(m)
    f = noise(nt, coord(nt, (60, 1, 1)), 4.0, 6.0)
    r = ramp(nt, f, (0.25, 0.25, 0.25), (0.55, 0.55, 0.55))
    nt.links.new(r, b.inputs["Roughness"]); b.inputs["Metallic"].default_value = 0.85
    b.inputs["Base Color"].default_value = (0.42, 0.45, 0.47, 1)


def screen(m, strength):
    """emissive screen showing a glowing map: dark base, bright cell edges (Voronoi), faint scanlines"""
    nt, b = nodes(m)
    base = tuple(b.inputs["Base Color"].default_value)[:3]
    vo = nt.nodes.new("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = 1.8
    nt.links.new(coord(nt, (1, 1, 1)), vo.inputs["Vector"])
    edge = ramp(nt, vo.outputs["Distance"], (1.0, 1.0, 1.0), (0.0, 0.0, 0.0), 0.0, 0.06)
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
    mix.inputs["A"].default_value = (*(x * 0.18 for x in base), 1); mix.inputs["B"].default_value = (*(min(1, x * 1.6 + 0.1) for x in base), 1)
    nt.links.new(edge, mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Emission Color"]); nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    b.inputs["Emission Strength"].default_value = strength; b.inputs["Roughness"].default_value = 0.12


wood(M["wood"], (0.16, 0.07, 0.03), (0.42, 0.22, 0.1))
wood(M["trim"], (0.32, 0.2, 0.11), (0.5, 0.34, 0.2), (1, 6, 1), 0.5)
plaster(M["cream"], (0.78, 0.71, 0.58), (0.88, 0.82, 0.7))
tiles(M["floor"], (0.55, 0.56, 0.54), (0.62, 0.63, 0.6))
brushed(M["steel"]); brushed(M["lamp"])
for k in ("olive", "red", "blue", "yellow", "orange", "pink", "mug", "pencil", "leaf", "turf", "rubber"):
    plastic(M[k], 0.5 if k != "rubber" else 0.85)
plaster(M["paper"], (0.86, 0.84, 0.76), (0.95, 0.93, 0.86), 0.9)
plaster(M["tape"], (0.74, 0.64, 0.45), (0.84, 0.74, 0.55), 0.9)
screen(M["screen"], 2.0); screen(M["holo"], 2.2)
nodes(M["label"])[1].inputs["Emission Strength"].default_value = 0.15
g_nt, g_b = nodes(M["glass"])
g_b.inputs["Alpha"].default_value = 1.0; g_b.inputs["Transmission Weight"].default_value = 1.0
g_b.inputs["Roughness"].default_value = 0.04; g_b.inputs["IOR"].default_value = 1.45


# ---------- 5. a real room around the desk (stays soft in the depth of field) ----------
wallm = bpy.data.materials.new("C_backwall"); wallm.use_nodes = True
plaster(wallm, (0.08, 0.1, 0.14), (0.12, 0.14, 0.19), 0.9)
box("C_BackWall", (0, 46, 20), (220, 1, 80), wallm, 0)
box("C_Floor", (0, 0, -32), (220, 200, 1), M["rubber"], 0)
shelfm = bpy.data.materials.new("C_shelf"); shelfm.use_nodes = True
wood(shelfm, (0.12, 0.06, 0.03), (0.25, 0.14, 0.07), (0.3, 3, 0.3))
bookc = [M[k] for k in ("red", "blue", "olive", "yellow", "paper", "orange", "trim", "mug")]
for s in range(2):
    sx = -62 + s * 34
    box(f"C_Shelf{s}", (sx, 40, 8), (26, 6, 46), shelfm, 0.2)
    for row in range(4):
        z = -8 + row * 11
        x = sx - 11.5
        k = 0
        while x < sx + 11:
            w = 0.9 + ((k * 7) % 5) * 0.35; h = 6.5 + ((k * 5) % 4) * 1.0
            box(f"C_Book{s}{row}{k}", (x + w / 2, 38.5, z + h / 2 - 2.5), (w, 4.5, h), bookc[(k + row * 3 + s) % len(bookc)], 0.08)
            x += w + 0.1; k += 1
# window with moonlight on the left of the back wall
box("C_WinFrame", (32, 45.3, 26), (34, 1.0, 26), M["trim"], 0.2)
moonm = bpy.data.materials.new("C_moonpane"); moonm.use_nodes = True
_, mb = nodes(moonm); mb.inputs["Base Color"].default_value = (0.25, 0.4, 0.75, 1)
mb.inputs["Emission Color"].default_value = (0.35, 0.5, 0.9, 1); mb.inputs["Emission Strength"].default_value = 1.2
box("C_WinPane", (32, 45.0, 26), (31, 0.4, 23), moonm, 0)
box("C_WinBarV", (32, 44.6, 26), (0.8, 0.6, 23), M["trim"], 0)
box("C_WinBarH", (32, 44.6, 26), (31, 0.6, 0.8), M["trim"], 0)
cyl("C_Pot", (-44, 22, 3.5), 3.2, 7, M["paper"], verts=40, r2=2.6)
for k in range(9):
    a = k * 2.4
    cyl(f"C_Leaf{k}", (-44 + math.cos(a) * 2.2, 22 + math.sin(a) * 2.2, 10 + (k % 3) * 2.5), 1.4, 0.15, M["leaf"],
        rot=(math.radians(50), 0, a), verts=24)
for k in range(3):  # stack of notebooks at the desk edge
    box(f"C_Note{k}", (-40, -16, 0.5 + k * 1.0), (12, 8, 0.9), bookc[k + 2], 0.1, rot=(0, 0, math.radians(8 * k - 6)))


# ---------- 2. light: one warm motivated lamp, cool moonlight, practical glows ----------
def kelvin(k):
    return {1900: (1.0, 0.52, 0.18), 2700: (1.0, 0.68, 0.38), 3200: (1.0, 0.75, 0.48), 8000: (0.62, 0.73, 1.0)}[k]


L = {o.name: o for o in sc.objects if o.type == "LIGHT"}
L["LampLight"].data.energy = 70000; L["LampLight"].data.color = kelvin(2700)
L["LampLight"].data.spot_size = math.radians(85); L["LampLight"].data.shadow_soft_size = 1.2
L["Key"].data.energy = 0; L["Key"].data.color = kelvin(3200); L["Key"].data.size = 30
L["Fill"].data.energy = 0
moon = bpy.data.objects.new("LGT_Moon", bpy.data.lights.new("LGT_Moon", "AREA")); col.objects.link(moon)
moon.location = (32, 43, 26); moon.data.energy = 14000; moon.data.color = kelvin(8000); moon.data.size = 30
moon.rotation_euler = (Vector((-5, -5, 0)) - moon.location).to_track_quat("-Z", "Y").to_euler()
rim = bpy.data.objects.new("LGT_Rim", bpy.data.lights.new("LGT_Rim", "AREA")); col.objects.link(rim)
rim.location = (-30, 34, 14); rim.data.energy = 5000; rim.data.color = kelvin(8000); rim.data.size = 12
rim.rotation_euler = (Vector((-12, 0, 2)) - rim.location).to_track_quat("-Z", "Y").to_euler()
for o in sc.objects:
    if o.type == "LIGHT" and o.name.endswith("_glow"):
        o.data.energy = 45; o.data.color = kelvin(2700); o.data.shadow_soft_size = 1.0
w = sc.world; bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.012, 0.016, 0.03, 1); bg.inputs["Strength"].default_value = 1.0


hk = bpy.data.objects.new("LGT_Key_Hero", bpy.data.lights.new("LGT_Key_Hero", "SPOT")); col.objects.link(hk)
hk.data.energy = 14000; hk.data.color = kelvin(2700); hk.data.shadow_soft_size = 1.5
hk.data.spot_size = math.radians(48); hk.data.spot_blend = 0.9
for k, r in ROOMS.items():  # coloured practical light over each glowing hero prop
    for c in r.children:
        if c.type == "MESH" and c.data.materials and c.data.materials[0] in (M["holo"], M["screen"]) and c.dimensions.x * c.dimensions.y > 1.5:
            pl = bpy.data.objects.new(c.name + "_practical", bpy.data.lights.new(c.name + "_practical", "POINT")); col.objects.link(pl)
            pl.parent = r; pl.location = c.location + Vector((0, -0.6 if c.dimensions.z > 1 else 0, 0.5))
            pl.data.energy = 60; pl.data.color = (0.3, 0.8, 1.0); pl.data.shadow_soft_size = 0.8


# Command: full crew round the table and a hologram rising off the map (look only, same design)
cmdr = ROOMS["command"]
for i, (x, y, yaw) in enumerate(((-1.2, 1.5, 150), (2.3, 1.4, -150), (-1.0, -0.7, 40))):
    g["bot"](f"command_crewx{i}", (x, y, 1.15), cmdr, yaw)
holom = bpy.data.materials.new("C_hologram"); holom.use_nodes = True
hnt = holom.node_tree; [hnt.nodes.remove(n) for n in list(hnt.nodes) if n.type == "BSDF_PRINCIPLED"]
em = hnt.nodes.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (0.1, 0.8, 1.0, 1); em.inputs["Strength"].default_value = 3.0
tr = hnt.nodes.new("ShaderNodeBsdfTransparent"); mx = hnt.nodes.new("ShaderNodeMixShader"); mx.inputs["Fac"].default_value = 0.6
hnt.links.new(tr.outputs[0], mx.inputs[1]); hnt.links.new(em.outputs[0], mx.inputs[2])
hnt.links.new(mx.outputs[0], next(n for n in hnt.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
for k in range(7):  # thin light lines rising off the map read as a hologram
    box(f"command_holo_line{k}", (-0.4 + k * 0.3, 0.3 + (k % 3 - 1) * 0.35, 1.9 + (k % 4) * 0.15), (0.02, 0.02, 0.8 + (k % 3) * 0.3), holom, 0, cmdr)
for k, (x, y, z) in enumerate(((0.0, 0.1, 2.1), (1.0, 0.5, 2.4), (0.6, -0.1, 2.7))):
    g["ball"](f"command_pin{k}", (x, y, z), 0.09, M["redl"], cmdr)


# ---------- 3. atmosphere: thin haze inside a box around the desk ----------
hazem = bpy.data.materials.new("C_haze"); hazem.use_nodes = True
hn = hazem.node_tree; [hn.nodes.remove(n) for n in list(hn.nodes) if n.type == "BSDF_PRINCIPLED"]
vol = hn.nodes.new("ShaderNodeVolumePrincipled"); vol.inputs["Density"].default_value = 0.008
vol.inputs["Anisotropy"].default_value = 0.55; vol.inputs["Color"].default_value = (0.9, 0.85, 0.8, 1)
out = next(n for n in hn.nodes if n.type == "OUTPUT_MATERIAL"); hn.links.new(vol.outputs["Volume"], out.inputs["Volume"])
box("C_Haze", (0, 8, 14), (130, 80, 30), hazem, 0)


# ---------- 7. finish: compositor glare + lens, then vignette and letterbox in numpy ----------
def compositor():
    try:
        ng = bpy.data.node_groups.new("C_Comp", "CompositorNodeTree")
        ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        rl = ng.nodes.new("CompositorNodeRLayers"); go = ng.nodes.new("NodeGroupOutput")
        gl = ng.nodes.new("CompositorNodeGlare")
        for attr, val in (("glare_type", "FOG_GLOW"), ("quality", "HIGH")):
            try:
                setattr(gl, attr, val)
            except (AttributeError, TypeError):
                pass
        for name, val in (("Threshold", 1.2), ("Size", 0.6), ("Strength", 0.6), ("Mix", -0.6)):
            if name in gl.inputs:
                try:
                    gl.inputs[name].default_value = val
                except TypeError:
                    pass
        ld = ng.nodes.new("CompositorNodeLensdist")
        for name, val in (("Distortion", -0.012), ("Dispersion", 0.012)):
            if name in ld.inputs:
                ld.inputs[name].default_value = val
        ng.links.new(rl.outputs["Image"], gl.inputs["Image"]); ng.links.new(gl.outputs["Image"], ld.inputs["Image"])
        ng.links.new(ld.outputs["Image"], go.inputs[0])
        sc.compositing_node_group = ng
        print("compositor on")
    except Exception as e:
        print("compositor skipped:", e)


compositor()


def finish(path, letterbox=True):
    """vignette + 2.39:1 letterbox bars, written back over the render"""
    im = bpy.data.images.load(path); w_, h_ = im.size
    a = np.empty(w_ * h_ * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h_, w_, 4)
    yy, xx = np.mgrid[0:h_, 0:w_]
    r = np.sqrt(((xx - w_ / 2) / (w_ / 2)) ** 2 + ((yy - h_ / 2) / (h_ / 2)) ** 2)
    a[..., :3] *= np.clip(1.0 - 0.38 * np.clip(r - 0.55, 0, None) ** 1.6, 0, 1)[..., None]
    if letterbox:
        bar = int((h_ - w_ / 2.39) / 2)
        if bar > 0:
            a[:bar, :, :3] = 0; a[h_ - bar:, :, :3] = 0
    im.pixels.foreach_set(a.ravel()); im.filepath_raw = path; im.file_format = "JPEG"; im.save()
    bpy.data.images.remove(im)


# ---------- 6. miniature cameras ----------
cam = sc.camera
SHOTS = {  # name: (room it frames or None, camera offset from the room, focus offset, lens, f-stop)
    "hero-command": ("command", (9.5, -13.5, 2.6), (-0.6, 0.2, 1.9), 55, 1.2),
    "hero-intel": ("intel", (10.0, -20.0, 4.8), (-1.0, 1.2, 1.9), 60, 1.4),
    "hero-modelhq": ("modelhq", (6.0, -15.5, 4.2), (0.0, 0.0, 1.6), 45, 1.4),
    "hero-release": ("release", (9.0, -15.0, 5.5), (1.2, 0.4, 3.4), 45, 1.6),
    "hero-base": (None, (-6.0, -40.0, 12.0), (-12.0, 0.0, 1.5), 32, 2.0),
}


def shoot(name, res=(1920, 1080)):
    """Room shots hide only the buildings standing between the camera and the room, so the
    neighbours stay in the blurred background."""
    key, loc, focus, lens, fstop = SHOTS[name]
    hidden = []
    if key:
        o = ROOMS[key].location
        loc = Vector(loc) + o; focus = Vector(focus) + o
        for k, r in ROOMS.items():
            if k != key and r.location.y < o.y - 1 and abs(r.location.x - o.x) < 12:
                for c in [r, *r.children_recursive]:
                    if not c.hide_render:
                        c.hide_render = True; hidden.append(c)
    if key:  # warm key from the big lamp's direction, close enough to model the room
        hk.location = o + Vector((7.0, -6.0, 9.0)); hk.hide_render = False
        hk.rotation_euler = (o + Vector((0, 0.5, 1.5)) - hk.location).to_track_quat("-Z", "Y").to_euler()
    else:
        hk.hide_render = True
    cam.location = loc; d = Vector(focus) - Vector(loc)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens; cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = d.length; cam.data.dof.aperture_fstop = fstop
    cam.data.dof.aperture_blades = 7
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 92
    path = os.path.join(HERE, name + ".jpg"); sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for c in hidden:
        c.hide_render = False
    finish(path)
    print("SHOT", path)


if bpy.app.background:
    names = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(SHOTS)
    for n in names:
        shoot(n)
