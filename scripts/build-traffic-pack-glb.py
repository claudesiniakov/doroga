"""
Build a single unified, 60-FPS-optimized GLB traffic pack (public/models/traffic-pack.glb)
plus metadata manifest (src/traffic-pack-meta.json) in Blender 4.5 (headless).

All 7 four-wheel vehicles come from the SAME CC-BY 4.0 artist (Daniel Zhabotinsky) as the
hero car (kometa-gt.glb) and DPS patrol (dps-patrol.glb), plus a CC-BY 4.0 sportbike with
a sculpted crouched rider.

Coordinate system exported to Three.js (export_yup=True):
  +Z = forward, +X = left side, +Y = up, tires grounded at Y = 0.

Node contract per vehicle (Vehicle_<kind>):
  Body_paint, Body_paint2, Body_glass, Body_black, Body_chrome, Body_grey, Body_beacon,
  Plate, Logo, Chevron,
  Head, Tail, BlinkL, BlinkR,
  Axle_F (pivot at front axle, children: Rubber, Rim),
  Axle_R (pivot at rear axle, children: Rubber, Rim)
"""
import bpy
import bmesh
import json
import math
import os
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "sources", "traffic"))
OUT_GLB = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models", "traffic-pack.glb"))
OUT_META = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "src", "traffic-pack-meta.json"))
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def make_mat(name, rgba, metallic=0.0, roughness=0.45):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
    return m


def ensure_shared_mats():
    return {
        "paint": make_mat("TrafficPaint", (0.72, 0.74, 0.78, 1.0), 0.75, 0.22),
        "paint2": make_mat("TrafficPaint2", (0.88, 0.89, 0.90, 1.0), 0.36, 0.30),
        "glass": make_mat("TrafficGlass", (0.03, 0.05, 0.08, 1.0), 0.10, 0.04),
        "black": make_mat("TrafficTrim", (0.04, 0.045, 0.055, 1.0), 0.12, 0.62),
        "chrome": make_mat("TrafficChrome", (0.82, 0.85, 0.88, 1.0), 1.0, 0.14),
        "grey": make_mat("TrafficGrey", (0.28, 0.30, 0.33, 1.0), 0.65, 0.42),
        "beacon": make_mat("TrafficBeacon", (1.0, 0.60, 0.08, 1.0), 0.10, 0.25),
        "head": make_mat("TrafficHead", (1.0, 0.98, 0.92, 1.0), 0.0, 0.18),
        "tail": make_mat("TrafficTail", (0.60, 0.02, 0.02, 1.0), 0.0, 0.25),
        "blinkL": make_mat("TrafficBlinkL", (0.85, 0.45, 0.02, 1.0), 0.0, 0.25),
        "blinkR": make_mat("TrafficBlinkR", (0.85, 0.45, 0.02, 1.0), 0.0, 0.25),
        "rubber": make_mat("TrafficRubber", (0.05, 0.05, 0.055, 1.0), 0.0, 0.88),
        "rim": make_mat("TrafficRim", (0.74, 0.77, 0.80, 1.0), 0.92, 0.22),
        "plate": make_mat("TrafficPlate", (0.92, 0.92, 0.92, 1.0), 0.10, 0.38),
        "logo": make_mat("TrafficLogo", (0.90, 0.90, 0.90, 1.0), 0.0, 0.45),
        "chevron": make_mat("TrafficChevron", (0.90, 0.20, 0.20, 1.0), 0.0, 0.35),
    }


def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def bake_world(obj):
    bpy.context.view_layer.update()
    m = obj.matrix_world.copy()
    obj.data = obj.data.copy()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(m)
    obj.data.update()


def clean_mesh_normals(mesh, recalc=False):
    """Remove degenerate zero-area faces while preserving outward artist normals (0 NaN / 0 zero normals)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges[:])
    zero_faces = [f for f in bm.faces if f.calc_area() < 1e-8]
    if zero_faces:
        bmesh.ops.delete(bm, geom=zero_faces, context='FACES')
    loose_verts = [v for v in bm.verts if not v.link_faces]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context='VERTS')
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.validate(verbose=False)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def decimate_obj(obj, ratio, angle_deg=35.0):
    if ratio >= 0.98 or len(obj.data.polygons) < 40:
        clean_mesh_normals(obj.data)
        return
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="Dec", type='DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    clean_mesh_normals(obj.data)


def merge_objs_into(objs, name, mat, parent, dec_ratio=1.0, keep_uv=False):
    valid = [o for o in objs if o and o.type == 'MESH' and len(o.data.polygons) > 0]
    if not valid:
        return None
    if len(valid) == 1:
        res = valid[0]
    else:
        bpy.ops.object.select_all(action='DESELECT')
        for o in valid:
            o.select_set(True)
        bpy.context.view_layer.objects.active = valid[0]
        bpy.ops.object.join()
        res = valid[0]
    res.name = name
    res.parent = parent
    res.data.materials.clear()
    res.data.materials.append(mat)
    if not keep_uv:
        while len(res.data.uv_layers) > 0:
            res.data.uv_layers.remove(res.data.uv_layers[0])
    if dec_ratio < 0.98:
        decimate_obj(res, dec_ratio)
    else:
        clean_mesh_normals(res.data)
    return res


def split_obj_by_pred(obj, pred_map):
    """Split a mesh object into multiple new objects based on face center predicate."""
    out = {}
    src = obj.data
    for key, pred in pred_map.items():
        bm = bmesh.new()
        bm.from_mesh(src)
        to_del = [f for f in bm.faces if not pred(f.calc_center_median())]
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context='FACES')
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
        if len(bm.faces) > 0:
            mesh = bpy.data.meshes.new(f"{obj.name}_{key}")
            bm.to_mesh(mesh)
            o = bpy.data.objects.new(f"{obj.name}_{key}", mesh)
            bpy.context.collection.objects.link(o)
            clean_mesh_normals(mesh)
            out[key] = o
        bm.free()
    bpy.data.objects.remove(obj, do_unlink=True)
    return out


def make_quad_uv(name, p_bl, p_br, p_tr, p_tl, mat, parent):
    """Create a viewer-oriented quad (bottom-left, bottom-right, top-right, top-left as seen facing it).
    Blender UVs use v=1 at bottom and v=0 at top so glTF's automatic v=1-v export matches
    Three.js CanvasTexture (flipY=true) 100% right-side up and left-to-right!"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    v0 = bm.verts.new(Vector(p_bl))
    v1 = bm.verts.new(Vector(p_br))
    v2 = bm.verts.new(Vector(p_tr))
    v3 = bm.verts.new(Vector(p_tl))
    f = bm.faces.new((v0, v1, v2, v3))
    uvs = [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)]
    for loop, uv in zip(f.loops, uvs):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    o.parent = parent
    return o


def make_rear_plane(name, w, h, y_bl, z_mid, mat, parent, tilt=0.0):
    """Rear-facing quad (normal -> Blender +Y = Three.js -Z). Viewed from behind: left = +X, right = -X."""
    hw, hh = w * 0.5, h * 0.5
    dy = math.sin(tilt) * hh
    dz = math.cos(tilt) * hh
    return make_quad_uv(
        name,
        ( hw, y_bl - dy, z_mid - dz),
        (-hw, y_bl - dy, z_mid - dz),
        (-hw, y_bl + dy, z_mid + dz),
        ( hw, y_bl + dy, z_mid + dz),
        mat, parent,
    )


def make_box(name, size, mat, parent, loc, rot_x=0.0):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts[:])
    bm.to_mesh(mesh)
    bm.free()
    mesh.transform(Matrix.Translation(Vector(loc)) @ Matrix.Rotation(rot_x, 4, 'X'))
    clean_mesh_normals(mesh)
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    o.parent = parent
    return o


def stretch_limo(meshes, stretch_m=1.25):
    """Stretch a Zhabotinsky sedan (after rot_z: -Y is forward, +Y is rear) cleanly across cabin middle."""
    # In Blender after rot_z(-pi/2): -Y is +Z(Three.js forward), +Y is -Z(Three.js rear).
    # Middle cabin between front & rear doors lies around y in [-0.20, 0.55].
    y0, y1 = -0.20, 0.55
    span = y1 - y0
    half = stretch_m * 0.5
    for o in meshes:
        for v in o.data.vertices:
            y = v.co.y
            if y < y0:
                v.co.y = y - half
            elif y > y1:
                v.co.y = y + half
            else:
                t = (y - y0) / span
                v.co.y = (y0 - half) + t * (span + stretch_m)
        o.data.update()


def build_zhabotinsky_vehicle(kind, fname, target_len, mats, options=None):
    """Import, normalize, decimate, and structure a Daniel Zhabotinsky CC-BY vehicle."""
    options = options or {}
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC_DIR, fname))
    bpy.context.view_layer.update()
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == 'MESH']
    for o in meshes:
        bake_world(o)
    for o in imported:
        if o.type != 'MESH' and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    # Drop badges, US numberplates, hidden interior/steering/suspension/calipers (huge tri savings behind dark glass!)
    drop_keys = ("Badges", "Numberplate", "Interior", "interior", "Steering_Wheel", "_SW_", "Suspension", "suspension", "CaliperStock", "Enginebay")
    kept = []
    for o in meshes:
        if any(k in o.name for k in drop_keys):
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            kept.append(o)
    meshes = kept

    # Rotate -90 deg around Z: Zhabotinsky +X(front) -> Blender -Y (Three.js +Z forward!), +Y(left) -> Blender +X (Three.js +X left!)
    rot_z = Matrix.Rotation(-math.pi / 2.0, 4, 'Z')
    for o in meshes:
        o.data.transform(rot_z)
        o.data.update()
    bpy.context.view_layer.update()

    # Compute overall bounds & scale uniformly to target_len (BEFORE optional limo center stretch so width/height/wheels stay 1:1!)
    all_pts = [Vector(c) for o in meshes for c in o.bound_box]
    cur_len = max(p.y for p in all_pts) - min(p.y for p in all_pts)
    scale = target_len / max(0.1, cur_len)
    scale_m = Matrix.Scale(scale, 4)
    for o in meshes:
        o.data.transform(scale_m)
        o.data.update()
    bpy.context.view_layer.update()

    # Optional clean center stretch for limousine (after uniform scale -> preserves exact sedan width/height/wheel radius!)
    if options.get("stretch_limo"):
        stretch_limo(meshes, options["stretch_limo"])
        bpy.context.view_layer.update()

    # Ground tires to Z=0 and center X/Y at 0
    is_wheel = lambda nm: ("wheel" in nm.lower() or "whell" in nm.lower()) and "steering" not in nm.lower()
    wheel_objs = [o for o in meshes if is_wheel(o.name)]
    min_z = min(world_bbox(w)[0].z for w in wheel_objs)
    body_pts = [Vector(c) for o in meshes for c in o.bound_box]
    cx = (min(p.x for p in body_pts) + max(p.x for p in body_pts)) * 0.5
    cy = (min(p.y for p in body_pts) + max(p.y for p in body_pts)) * 0.5
    ground_m = Matrix.Translation(Vector((-cx, -cy, -min_z)))
    for o in meshes:
        o.data.transform(ground_m)
        o.data.update()
    bpy.context.view_layer.update()

    # Measure final dimensions in Three.js coordinates:
    # Three.js X = Blender X, Three.js Y = Blender Z, Three.js Z = -Blender Y
    fpts = [Vector(c) for o in meshes for c in o.bound_box]
    width_3js = max(p.x for p in fpts) - min(p.x for p in fpts)
    height_3js = max(p.z for p in fpts) - min(p.z for p in fpts)
    length_3js = max(p.y for p in fpts) - min(p.y for p in fpts)
    rear_y_bl = max(p.y for p in fpts)   # Three.js min Z = -rear_y_bl
    front_y_bl = min(p.y for p in fpts)  # Three.js max Z = -front_y_bl

    root = bpy.data.objects.new(f"Vehicle_{kind}", None)
    bpy.context.collection.objects.link(root)

    # Buckets
    buckets = {
        "paint": [], "paint2": [], "glass": [], "black": [], "chrome": [],
        "grey": [], "beacon": [], "head": [], "tail": [], "blinkL": [], "blinkR": [],
    }
    wheel_list = []

    for o in meshes:
        n = o.name
        nl = n.lower()
        if is_wheel(n):
            wheel_list.append(o)
            continue

        # Blinkers -> split by X > 0 (left in Three.js) vs X < 0 (right in Three.js)
        if "blinker" in nl:
            sp = split_obj_by_pred(o, {
                "L": lambda c: c.x > 0.02,
                "R": lambda c: c.x < -0.02,
            })
            if "L" in sp:
                buckets["blinkL"].append(sp["L"])
            if "R" in sp:
                buckets["blinkR"].append(sp["R"])
            continue

        # Headlights (NOTE: Zhabotinsky material suffix is _UCB_Lights_and_Glass_0, so only exclude outer *_Headlight(s)_Glass covers!)
        if ("headlights_" in nl or "headlight_" in nl) and "headlight_glass" not in nl and "headlights_glass" not in nl and "transperent" not in nl:
            buckets["head"].append(o)
            continue
        if "foglights" in nl:
            buckets["head"].append(o)
            continue

        # Brakelights & Taillights glass (keep rear-facing half only so front corner markers don't glow red!)
        if "brakelight" in nl or "taillights_glass" in nl or "rearlights_glass" in nl:
            sp = split_obj_by_pred(o, {"rear": lambda c: c.y > 0.0})
            if "rear" in sp:
                buckets["tail"].append(sp["rear"])
            continue

        # Reverse lamps -> chrome accent
        if "reverse" in nl:
            buckets["chrome"].append(o)
            continue

        # Headlight outer glass cover -> drop opaque cover so emissive Headlights shine straight forward at oncoming drivers!
        if "headlight_glass" in nl or "headlights_glass" in nl:
            bpy.data.objects.remove(o, do_unlink=True)
            continue

        # Cabin glass / windshield
        if "glass" in nl or "windshield" in nl or "rear_window" in nl:
            buckets["glass"].append(o)
            continue

        # Truck special: split Body into cab (paint, Blender y < -1.05 * scale) vs cargo box (paint2, Blender y >= -1.05 * scale)
        if kind == "truck":
            if "reardoor" in nl and "inner" not in nl:
                buckets["paint2"].append(o)
                continue
            if "bodymat" in nl and "body" in nl:
                cab_split_y = -1.10 * scale - cy
                sp = split_obj_by_pred(o, {
                    "cab": lambda c, sy=cab_split_y: c.y < sy,
                    "box": lambda c, sy=cab_split_y: c.y >= sy,
                })
                if "cab" in sp:
                    buckets["paint"].append(sp["cab"])
                if "box" in sp:
                    buckets["paint2"].append(sp["box"])
                continue

        # Tow truck special: bed inner & bullbar -> grey metal, cab & outer bed -> paint
        if kind == "tow" and ("bullbar" in nl or "bed_inner" in nl or "bumper_rear" in nl):
            buckets["grey"].append(o)
            continue

        # Painted body parts (Body, Hood, Trunkdoor, Bumpers with Bodymat/Body)
        if ("bodymat" in nl or "_body_carter98_body" in nl or "bumper_front_carter98" in nl
                or "bumper_rear_carter98" in nl or "hood_carter98" in nl or "towtruck_bed_utltruck90_bodymat" in nl):
            buckets["paint"].append(o)
            continue

        # Chrome trim
        if "genmasktrim" in nl:
            buckets["chrome"].append(o)
            continue

        # Everything else (Bottom, TrimStock, Bumper_Inner, Bumpers with BOTTOM) -> dark trim
        buckets["black"].append(o)

    # Extra functional details per vehicle kind
    # 1. Rear Russian plate plane (mounted cleanly facing rearward -Z on rear fascia)
    plate_z_map = {
        "sedan": 0.64, "classic": 0.62, "limo": 0.68, "van": 0.52,
        "kedr": 0.72, "truck": 0.64, "tow": 0.56,
    }
    pz = plate_z_map.get(kind, 0.64)
    # Sample exact rear surface Y near x=0, z=pz from paint/black body so plate sits flush (not floating at tow boom!)
    rear_face_y = rear_y_bl
    if kind == "tow":
        rear_face_y = max(
            (v.co.y for o in (buckets["grey"] + buckets["black"]) for v in o.data.vertices if abs(v.co.x) < 0.5 and 0.35 < v.co.z < 0.80),
            default=rear_y_bl * 0.86,
        )
    elif kind == "sedan" or kind == "classic" or kind == "limo" or kind == "kedr":
        rear_face_y = max(
            (v.co.y for o in buckets["paint"] for v in o.data.vertices if abs(v.co.x) < 0.35 and abs(v.co.z - pz) < 0.14),
            default=rear_y_bl - 0.04,
        )
    make_rear_plane(f"{kind}_Plate", 0.48, 0.105, rear_face_y + 0.014, pz, mats["plate"], root)

    # 2. Truck side carrier logos & rear safety chevron
    if kind == "truck":
        box_objs = buckets["paint2"]
        if box_objs:
            bpts = [Vector(c) for o in box_objs for c in o.bound_box]
            bx_max = max(p.x for p in bpts)
            by_min = min(p.y for p in bpts)
            by_max = max(p.y for p in bpts)
            bz_min = min(p.z for p in bpts)
            bz_max = max(p.z for p in bpts)
            hl = (by_max - by_min) * 0.40
            hh = min(0.52, (bz_max - bz_min) * 0.22)
            ly = (by_min + by_max) * 0.5
            lz = bz_min + (bz_max - bz_min) * 0.56
            # Left side (+X, outward normal -> +X): viewed from +X, left is front (-Y), right is rear (+Y)
            l1 = make_quad_uv(
                f"{kind}_LogoL",
                (bx_max + 0.018, ly - hl, lz - hh),
                (bx_max + 0.018, ly + hl, lz - hh),
                (bx_max + 0.018, ly + hl, lz + hh),
                (bx_max + 0.018, ly - hl, lz + hh),
                mats["logo"], root,
            )
            # Right side (-X, outward normal -> -X): viewed from -X, left is rear (+Y), right is front (-Y)
            l2 = make_quad_uv(
                f"{kind}_LogoR",
                (-bx_max - 0.018, ly + hl, lz - hh),
                (-bx_max - 0.018, ly - hl, lz - hh),
                (-bx_max - 0.018, ly - hl, lz + hh),
                (-bx_max - 0.018, ly + hl, lz + hh),
                mats["logo"], root,
            )
            merge_objs_into([l1, l2], "Logo", mats["logo"], root, dec_ratio=1.0, keep_uv=True)
            # Rear red/white reflective chevron across lower tailgate
            make_rear_plane("Chevron", (bx_max * 2.0) * 0.88, 0.11, by_max + 0.016, bz_min + 0.14, mats["chevron"], root)

    # 3. Tow truck framed amber roof lightbar + flush rear bumper chevron
    if kind == "tow":
        cab_pts = [Vector(c) for o in buckets["paint"] for c in o.bound_box if c[1] < 0.0]
        if cab_pts:
            cz_top = max(p.z for p in cab_pts)
            cy_roof = -0.75 * scale
            b_base = make_box("TowBeaconBase", (0.98, 0.24, 0.050), mats["black"], root, (0.0, cy_roof, cz_top + 0.02))
            b_cap_l = make_box("TowBeaconCapL", (0.09, 0.22, 0.125), mats["black"], root, (0.46, cy_roof, cz_top + 0.095))
            b_cap_r = make_box("TowBeaconCapR", (0.09, 0.22, 0.125), mats["black"], root, (-0.46, cy_roof, cz_top + 0.095))
            b_mid = make_box("TowBeaconMid", (0.14, 0.22, 0.122), mats["black"], root, (0.0, cy_roof, cz_top + 0.095))
            buckets["black"].extend([b_base, b_cap_l, b_cap_r, b_mid])
            b_bar_l = make_box("TowBeaconBarL", (0.34, 0.19, 0.105), mats["beacon"], root, (0.245, cy_roof, cz_top + 0.095))
            b_bar_r = make_box("TowBeaconBarR", (0.34, 0.19, 0.105), mats["beacon"], root, (-0.245, cy_roof, cz_top + 0.095))
            buckets["beacon"].extend([b_bar_l, b_bar_r])
        make_rear_plane("Chevron", width_3js * 0.72, 0.085, rear_face_y + 0.016, 0.72, mats["chevron"], root)

    # Note: prefix with kind to guarantee zero Blender .001 auto-renaming across the 8 vehicles!
    p = f"{kind}__"
    plate_obj = bpy.data.objects.get(f"{kind}_Plate")
    if plate_obj:
        plate_obj.name = p + "Plate"

    # Rename Logo / Chevron if created
    for special in ("Logo", "Chevron"):
        so = bpy.data.objects.get(special)
        if so and so.parent == root:
            so.name = p + special

    # Merge each semantic bucket with targeted decimation (keeping paint silhouette crisp, slimming heavy bottom/trim)
    dec_map = {
        "paint": options.get("dec_paint", 0.58),
        "paint2": options.get("dec_paint2", 0.75),
        "black": options.get("dec_black", 0.36),
        "grey": options.get("dec_grey", 0.45),
        "glass": 1.0,
        "chrome": 0.75,
        "beacon": 1.0,
        "head": 1.0,
        "tail": 1.0,
        "blinkL": 1.0,
        "blinkR": 1.0,
    }
    name_map = {
        "paint": p + "Body_paint",
        "paint2": p + "Body_paint2",
        "glass": p + "Body_glass",
        "black": p + "Body_black",
        "chrome": p + "Body_chrome",
        "grey": p + "Body_grey",
        "beacon": p + "Body_beacon",
        "head": p + "Head",
        "tail": p + "Tail",
        "blinkL": p + "BlinkL",
        "blinkR": p + "BlinkR",
    }

    head_pts_3js = []
    main_heads = [o for o in buckets["head"] if "foglight" not in o.name.lower()] or buckets["head"]
    for o in main_heads:
        mn, mx = world_bbox(o)
        head_pts_3js.append((mn, mx))

    for bkey, objs in buckets.items():
        merge_objs_into(objs, name_map[bkey], mats[bkey], root, dec_ratio=dec_map[bkey], keep_uv=False)

    # Group wheels by Y (front: y < 0 in Blender -> Three.js +Z; rear: y > 0 -> Three.js -Z)
    front_wheels, rear_wheels = [], []
    for w in wheel_list:
        mn, mx = world_bbox(w)
        wy = (mn.y + mx.y) * 0.5
        (front_wheels if wy < 0.0 else rear_wheels).append(w)

    axles_meta = []
    wheel_r_list = []
    for axle_name, wlist in [("Axle_F", front_wheels), ("Axle_R", rear_wheels)]:
        if not wlist:
            continue
        centers = []
        radii = []
        for w in wlist:
            mn, mx = world_bbox(w)
            centers.append(((mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5, (mn.z + mx.z) * 0.5))
            radii.append((mx.z - mn.z) * 0.5)
        ay = sum(c[1] for c in centers) / len(centers)
        az = sum(c[2] for c in centers) / len(centers)
        wr = sum(radii) / len(radii)
        wheel_r_list.append(wr)

        axle_empty = bpy.data.objects.new(p + axle_name, None)
        bpy.context.collection.objects.link(axle_empty)
        axle_empty.parent = root
        axle_empty.location = Vector((0.0, ay, az))

        rub_parts, rim_parts = [], []
        for w, c, r in zip(wlist, centers, radii):
            # Gently decimate wheel first (keeps circular profile clean!)
            decimate_obj(w, options.get("dec_wheel", 0.42))
            # Split tire rubber vs alloy rim by radial distance in YZ plane from wheel hub (c[1], c[2])
            rim_thresh = r * 0.67
            sp = split_obj_by_pred(w, {
                "rim": lambda pt, cy0=c[1], cz0=c[2], rt=rim_thresh: math.hypot(pt.y - cy0, pt.z - cz0) < rt,
                "rub": lambda pt, cy0=c[1], cz0=c[2], rt=rim_thresh: math.hypot(pt.y - cy0, pt.z - cz0) >= rt,
            })
            shift = Matrix.Translation(Vector((0.0, -ay, -az)))
            if "rub" in sp:
                sp["rub"].data.transform(shift)
                sp["rub"].data.update()
                rub_parts.append(sp["rub"])
            if "rim" in sp:
                sp["rim"].data.transform(shift)
                sp["rim"].data.update()
                rim_parts.append(sp["rim"])

        merge_objs_into(rub_parts, p + axle_name + "__Rubber", mats["rubber"], axle_empty, dec_ratio=1.0)
        merge_objs_into(rim_parts, p + axle_name + "__Rim", mats["rim"], axle_empty, dec_ratio=1.0)
        axles_meta.append({"name": axle_name, "z": round(-ay, 3), "y": round(az, 3), "r": round(wr, 3)})

    # Headlight sprite position in Three.js coords
    if head_pts_3js:
        hx = max(max(abs(mn.x), abs(mx.x)) for mn, mx in head_pts_3js) * 0.86
        hy = sum((mn.z + mx.z) * 0.5 for mn, mx in head_pts_3js) / len(head_pts_3js)
        hz = -min(mn.y for mn, _ in head_pts_3js) + 0.06
    else:
        hx, hy, hz = width_3js * 0.34, height_3js * 0.48, length_3js * 0.5 + 0.05

    total_tris = sum(
        sum(max(1, len(p.vertices) - 2) for p in o.data.polygons)
        for o in bpy.data.objects if o.type == 'MESH' and (o.parent == root or (o.parent and o.parent.parent == root))
    )
    meta = {
        "length": round(length_3js, 3),
        "width": round(width_3js, 3),
        "height": round(height_3js, 3),
        "wheelR": round(sum(wheel_r_list) / max(1, len(wheel_r_list)), 3),
        "headGlow": [round(hx, 3), round(hy, 3), round(hz, 3)],
        "tris": total_tris,
    }
    print(f"BUILT {kind:8s}: tris={total_tris:5d} L={meta['length']:.2f}m W={meta['width']:.2f}m H={meta['height']:.2f}m R={meta['wheelR']:.2f}m")
    return root, meta


def build_moto_vehicle(mats):
    """Build clean hard-surface CC-BY sportbike (Cagiva v593, 4.7k tris, open 3-spoke wheels) + sculpted crouched rider."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC_DIR, "cagiva-v593-ccby.glb"))
    bpy.context.view_layer.update()
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == 'MESH']
    for o in meshes:
        bake_world(o)
    for o in imported:
        if o.type != 'MESH' and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    # Rotate -90 deg around Z: Cagiva +X(front) -> Blender -Y (Three.js +Z forward!), +Y(left) -> Blender +X
    rot_z = Matrix.Rotation(-math.pi / 2.0, 4, 'Z')
    for o in meshes:
        o.data.transform(rot_z)
        o.data.update()
    bpy.context.view_layer.update()

    # Scale uniformly to realistic sportbike length 2.12 m, ground tires to Z=0, center X/Y
    pts = [Vector(c) for o in meshes for c in o.bound_box]
    cur_len = max(p.y for p in pts) - min(p.y for p in pts)
    sc = 2.12 / max(0.1, cur_len)
    for o in meshes:
        o.data.transform(Matrix.Scale(sc, 4))
        o.data.update()
    bpy.context.view_layer.update()
    pts = [Vector(c) for o in meshes for c in o.bound_box]
    cx = (min(p.x for p in pts) + max(p.x for p in pts)) * 0.5
    cy = (min(p.y for p in pts) + max(p.y for p in pts)) * 0.5
    min_z = min(p.z for p in pts)
    for o in meshes:
        o.data.transform(Matrix.Translation(Vector((-cx, -cy, -min_z))))
        o.data.update()
    bpy.context.view_layer.update()

    fpts = [Vector(c) for o in meshes for c in o.bound_box]
    y_front = min(p.y for p in fpts)
    y_rear = max(p.y for p in fpts)
    z_top = max(p.z for p in fpts)

    root = bpy.data.objects.new("Vehicle_moto", None)
    bpy.context.collection.objects.link(root)

    # Classify the 48 hand-modeled Cagiva v593 parts directly by mesh/material name (0 decimation, open 3-spoke wheels!)
    wf_rub, wf_rim, wr_rub, wr_rim = [], [], [], []
    paint_objs, glass_objs, chrome_objs, grey_objs, black_objs = [], [], [], [], []
    for o in meshes:
        nm = o.name
        mat_nm = o.data.materials[0].name if o.data.materials else ""
        if nm.startswith("Tube004_"):
            wf_rub.append(o)
        elif nm.startswith("Object002_") or nm.startswith("Cylinder007_"):
            wf_rim.append(o)
        elif nm.startswith("Tube002_"):
            wr_rub.append(o)
        elif nm.startswith("Object003_") or nm.startswith("Cylinder008_") or nm.startswith("Cylinder009_"):
            wr_rim.append(o)
        elif mat_nm == "02_-_Default":
            paint_objs.append(o)
        elif mat_nm == "09_-_Default":
            glass_objs.append(o)
        elif mat_nm == "08_-_Default":
            chrome_objs.append(o)
        elif mat_nm == "07_-_Default":
            grey_objs.append(o)
        else:
            black_objs.append(o)

    p = "moto__"
    # Crisp flush sportbike headlight, LED tail, amber blinkers & tilted Russian rear plate
    make_box(p + "Head", (0.18, 0.04, 0.085), mats["head"], root, (0.0, y_front + 0.16, 0.72), rot_x=-0.35)
    make_box(p + "Tail", (0.14, 0.04, 0.055), mats["tail"], root, (0.0, y_rear - 0.02, 0.90))
    make_box(p + "BlinkL", (0.045, 0.03, 0.032), mats["blinkL"], root, (0.12, y_rear - 0.09, 0.84))
    make_box(p + "BlinkR", (0.045, 0.03, 0.032), mats["blinkR"], root, (-0.12, y_rear - 0.09, 0.84))
    make_rear_plane(p + "Plate", 0.17, 0.115, y_rear - 0.06, 0.67, mats["plate"], root, tilt=-0.26)

    # Sculpted crouched sportbike rider (satin charcoal leather suit -> Body_black, metallic helmet -> Body_paint2, visor -> Body_glass)
    def add_limb(bm_target, a, b, r0, r1, segs=10):
        va, vb = Vector(a), Vector(b)
        d = vb - va
        ln = d.length
        if ln < 1e-4:
            return
        mid = (va + vb) * 0.5
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
        bmesh.ops.create_cone(bm_target, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=ln, matrix=m)
        bmesh.ops.create_uvsphere(bm_target, u_segments=segs, v_segments=6, radius=r0, matrix=Matrix.Translation(va))
        bmesh.ops.create_uvsphere(bm_target, u_segments=segs, v_segments=6, radius=r1, matrix=Matrix.Translation(vb))

    bm_suit = bmesh.new()
    # Torso crouched cleanly from Cagiva seat (y=+0.36, z=0.88) toward clip-ons (y=-0.04, z=1.24)
    add_limb(bm_suit, (0.0, 0.36, 0.90), (0.0, -0.02, 1.24), 0.138, 0.162, 12)
    bmesh.ops.create_uvsphere(bm_suit, u_segments=12, v_segments=8, radius=0.11,
                              matrix=Matrix.Translation((0.0, 0.14, 1.18)) @ Matrix.Diagonal((1.05, 1.45, 0.72, 1.0)))
    for side in (-1.0, 1.0):
        # Shoulder -> elbow -> clip-on grip (x=±0.28, y=-0.46, z=0.90)
        add_limb(bm_suit, (side * 0.17, -0.02, 1.22), (side * 0.24, -0.22, 1.04), 0.058, 0.048)
        add_limb(bm_suit, (side * 0.24, -0.22, 1.04), (side * 0.28, -0.45, 0.90), 0.048, 0.038)
        # Hip -> knee gripping tank -> boot on rearset footpeg (x=±0.19, y=+0.20, z=0.38)
        add_limb(bm_suit, (side * 0.12, 0.34, 0.86), (side * 0.21, -0.02, 0.68), 0.078, 0.062)
        add_limb(bm_suit, (side * 0.21, -0.02, 0.68), (side * 0.19, 0.21, 0.40), 0.058, 0.046)
        add_limb(bm_suit, (side * 0.19, 0.22, 0.39), (side * 0.19, 0.08, 0.37), 0.050, 0.042)
    m_suit = bpy.data.meshes.new("RiderSuit")
    bm_suit.to_mesh(m_suit)
    bm_suit.free()
    clean_mesh_normals(m_suit, recalc=True)
    o_suit = bpy.data.objects.new("RiderSuit", m_suit)
    bpy.context.collection.objects.link(o_suit)

    bm_helm = bmesh.new()
    bmesh.ops.create_uvsphere(bm_helm, u_segments=18, v_segments=12, radius=0.130,
                              matrix=Matrix.Translation((0.0, -0.14, 1.37)) @ Matrix.Diagonal((0.96, 1.15, 1.02, 1.0)))
    m_helm = bpy.data.meshes.new("RiderHelmet")
    bm_helm.to_mesh(m_helm)
    bm_helm.free()
    clean_mesh_normals(m_helm, recalc=True)
    o_helm = bpy.data.objects.new("RiderHelmet", m_helm)
    bpy.context.collection.objects.link(o_helm)

    bm_vis = bmesh.new()
    bmesh.ops.create_uvsphere(bm_vis, u_segments=16, v_segments=8, radius=0.134,
                              matrix=Matrix.Translation((0.0, -0.165, 1.37)) @ Matrix.Diagonal((0.93, 0.92, 0.60, 1.0)))
    bmesh.ops.delete(bm_vis, geom=[f for f in bm_vis.faces if f.calc_center_median().y > -0.19], context='FACES')
    m_vis = bpy.data.meshes.new("RiderVisor")
    bm_vis.to_mesh(m_vis)
    bm_vis.free()
    clean_mesh_normals(m_vis, recalc=True)
    o_vis = bpy.data.objects.new("RiderVisor", m_vis)
    bpy.context.collection.objects.link(o_vis)

    merge_objs_into(paint_objs, p + "Body_paint", mats["paint"], root)
    merge_objs_into([o_helm], p + "Body_paint2", mats["paint2"], root)
    merge_objs_into(chrome_objs, p + "Body_chrome", mats["chrome"], root)
    merge_objs_into(grey_objs, p + "Body_grey", mats["grey"], root)
    merge_objs_into(black_objs + [o_suit], p + "Body_black", mats["black"], root)
    merge_objs_into(glass_objs + [o_vis], p + "Body_glass", mats["glass"], root)

    # Exact front & rear wheel axles (open 3-spoke rims + rotors + separate tires!)
    wheel_r_list = []
    for axle_name, rub_list, rim_list in [("Axle_F", wf_rub, wf_rim), ("Axle_R", wr_rub, wr_rim)]:
        if not rub_list and not rim_list:
            continue
        wpts = [Vector(c) for o in (rub_list + rim_list) for c in o.bound_box]
        ay = (min(p0.y for p0 in wpts) + max(p0.y for p0 in wpts)) * 0.5
        az = (min(p0.z for p0 in wpts) + max(p0.z for p0 in wpts)) * 0.5
        ar = (max(p0.z for p0 in wpts) - min(p0.z for p0 in wpts)) * 0.5
        wheel_r_list.append(ar)
        axle_empty = bpy.data.objects.new(p + axle_name, None)
        bpy.context.collection.objects.link(axle_empty)
        axle_empty.parent = root
        axle_empty.location = Vector((0.0, ay, az))
        shift = Matrix.Translation(Vector((0.0, -ay, -az)))
        for o in rub_list + rim_list:
            o.data.transform(shift)
            o.data.update()
        if rub_list:
            merge_objs_into(rub_list, p + axle_name + "__Rubber", mats["rubber"], axle_empty)
        if rim_list:
            merge_objs_into(rim_list, p + axle_name + "__Rim", mats["rim"], axle_empty)

    wheel_r = sum(wheel_r_list) / max(1, len(wheel_r_list))
    total_tris = sum(
        sum(max(1, len(pl.vertices) - 2) for pl in o.data.polygons)
        for o in bpy.data.objects if o.type == 'MESH' and (o.parent == root or (o.parent and o.parent.parent == root))
    )
    meta = {
        "length": 2.15,
        "width": 0.85,
        "height": round(max(1.52, z_top), 3),
        "wheelR": round(wheel_r, 3),
        "headGlow": [0.0, 0.72, 0.96],
        "tris": total_tris,
    }
    print(f"BUILT {'moto':8s}: tris={total_tris:5d} L={meta['length']:.2f}m W={meta['width']:.2f}m R={meta['wheelR']:.2f}m")
    return root, meta


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = ensure_shared_mats()
    manifest = {}

    specs = [
        ("sedan",   "tozzo98-ccby.glb",        4.55, {"dec_paint": 0.78, "dec_black": 0.42, "dec_wheel": 0.68}),
        ("classic", "kiri86-ccby.glb",         4.35, {"dec_paint": 0.78, "dec_black": 0.40, "dec_wheel": 0.68}),
        ("van",     "shvan92-ccby.glb",        4.68, {"dec_paint": 0.72, "dec_black": 0.36, "dec_wheel": 0.72}),
        ("kedr",    "urban10-ccby.glb",        4.32, {"dec_paint": 0.80, "dec_black": 0.42, "dec_wheel": 0.70}),
        ("limo",    "carter98-ccby.glb",       4.75, {"stretch_limo": 1.45, "dec_paint": 0.76, "dec_black": 0.40, "dec_wheel": 0.65}),
        ("truck",   "lct3000-07-ccby.glb",     6.05, {"dec_paint": 0.80, "dec_paint2": 0.90, "dec_black": 0.42, "dec_wheel": 0.70}),
        ("tow",     "lightbody90-tow-ccby.glb", 6.00, {"dec_paint": 0.80, "dec_black": 0.32, "dec_grey": 0.55, "dec_wheel": 0.70}),
    ]

    for kind, fname, target_len, opts in specs:
        _, meta = build_zhabotinsky_vehicle(kind, fname, target_len, mats, opts)
        manifest[kind] = meta

    _, moto_meta = build_moto_vehicle(mats)
    manifest["moto"] = moto_meta

    # Purge ALL unused images & source materials so GLB has zero bloated textures!
    used_mats = {m for o in bpy.data.objects if o.type == 'MESH' for m in o.data.materials if m}
    for m in list(bpy.data.materials):
        if m not in used_mats:
            bpy.data.materials.remove(m)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
    )
    size_kb = os.path.getsize(OUT_GLB) / 1024.0
    total_tris = sum(m["tris"] for m in manifest.values())
    with open(OUT_META, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"EXPORTED TRAFFIC PACK: {OUT_GLB} ({size_kb:.1f} KB, 8 vehicles, total_tris={total_tris})")


if __name__ == "__main__":
    main()
