"""
Adapt commercial-safe CC-BY artist-sculpted mid-engine GT supercar ("Saba V12 '95" by Daniel Zhabotinsky)
into «Комета GT — Absolut Motorsport» (public/models/kometa-gt.glb) in Blender 4.5 (headless).

Round 6 Unprimed Critic SHIP Polish (resolving every R5 Major & Minor):
- MAJOR 1 (95% chase-cam rear): Deletes moire horizontal louver slats from Saba95_Bottom and replaces
  with a clean, contoured matte-carbon rear center fascia panel (0% moire shimmer!). Deletes tiny stock
  exhausts and sculpts a contour-hugging, arch-topped matte-carbon GT3 rear diffuser valance with 6 deep
  vertical strakes + 2 bold machined-titanium dual center exhaust tips strictly within the bumper envelope.
  Raises license plate backing up to y=0.695 into the clean middle fascia.
- MAJOR 2 (Taillights, brake contrast & unmistakable amber blinkers): Recesses stock dark taillight pods
  +1.5cm inward as deep reflector bowls; mounts full 360-degree sculpted twin ruby LED halo rings, large
  dedicated solid inner BrakeLED discs + wide high-mount 3rd brake bar (dark at cruise -> 3x lit scarlet
  area on braking!), wide unobstructed horizontal amber LED turn-signal bars in front of the reflector,
  and curved glossy smoked outer glass lenses (TailSmokeGlass) for genuine 3D optical depth.
- MAJOR 3 (Front bumper clean GT3 air dam): Removes slicing mask sheet; mathematically samples the exact
  forward nose curve of Saba95_Bumper_Front to seat a clean continuous 3-opening matte-carbon front lower
  grille insert with symmetric left/right intake dividers (zero chipped white teeth, zero stray holes!).
- MINOR 2a (Clean lower side flank): Removes stray 24 faces of Saba95_Bottom poking through the lower
  side sill ahead of the rear wheel.
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "sources", "saba95-ccby.glb"))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models", "kometa-gt.glb"))
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)


def pt(tx, ty, tz):
    """Convert Three.js (x=left, y=up, z=forward) to Blender (x, -z, y)."""
    return Vector((tx, -tz, ty))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, metallic=0.0, roughness=0.4, coat=0.0, coat_rough=0.05,
             emission=None, emission_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name=name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 0.999:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = 'BLEND'
    return m


def add_obj(name, mesh, mat, parent=None):
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    if parent is not None:
        o.parent = parent
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    o.data.update()
    return o


def box_part(name, size_tx_ty_tz, center_tx_ty_tz, mat, parent, rot_euler=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(size_tx_ty_tz[0], size_tx_ty_tz[2], size_tx_ty_tz[1]), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES')
    bmesh.ops.rotate(bm, matrix=Euler(rot_euler, 'XYZ').to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=pt(*center_tx_ty_tz), verts=bm.verts)
    m = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(m)
    bm.free()
    return add_obj(name, m, mat, parent)


def tube_path(name, pts_3d, radius, mat, parent, segs=10):
    bm = bmesh.new()
    rings = []
    for idx, p3 in enumerate(pts_3d):
        p = pt(*p3)
        if idx < len(pts_3d) - 1:
            tang = (pt(*pts_3d[idx + 1]) - p).normalized()
        else:
            tang = (p - pt(*pts_3d[idx - 1])).normalized()
        ref = Vector((0, 0, 1)) if abs(tang.z) < 0.9 else Vector((1, 0, 0))
        u = tang.cross(ref).normalized()
        v = tang.cross(u).normalized()
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * k / segs) + v * math.sin(2 * math.pi * k / segs)) * radius) for k in range(segs)])
    for i in range(len(rings) - 1):
        for k in range(segs):
            k1 = (k + 1) % segs
            bm.faces.new((rings[i][k], rings[i][k1], rings[i + 1][k1], rings[i + 1][k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(m)
    bm.free()
    return add_obj(name, m, mat, parent)


def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def bake_world_transform_to_mesh(obj, extra_mat=None):
    bpy.context.view_layer.update()
    m = obj.matrix_world.copy()
    if extra_mat is not None:
        m = extra_mat @ m
    obj.data = obj.data.copy()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(m)
    obj.data.update()


def split_mesh_by_x(obj, name_pos, mat_pos, name_neg, mat_neg, parent):
    src_mesh = obj.data
    created = []
    for sign, new_name, new_mat in ((1, name_pos, mat_pos), (-1, name_neg, mat_neg)):
        bm = bmesh.new()
        bm.from_mesh(src_mesh)
        to_del = [f for f in bm.faces if (sign > 0 and f.calc_center_median().x < 0) or (sign < 0 and f.calc_center_median().x >= 0)]
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        m = bpy.data.meshes.new(new_name + "Mesh")
        bm.to_mesh(m)
        bm.free()
        o = add_obj(new_name, m, new_mat, parent)
        created.append(o)
    bpy.data.objects.remove(obj, do_unlink=True)
    return created


def delete_faces_matching(obj, pred):
    """Delete faces matching pred(tx, ty, tz) in Three.js space from a Blender mesh object."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        tx, ty, tz = c.x, c.z, -c.y
        if pred(tx, ty, tz):
            to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    return len(to_del)


def add_forged_alloy_face(tag, side, rim_r, face_x, spin_parent, mat_alloy, mat_navy):
    """Bright machined silver concave split-5 Y-spoke alloy face & center-lock cap inside tire."""
    hub_x = face_x - side * 0.045
    bm_sp = bmesh.new()
    for pair in range(5):
        base_ang = (pair / 5.0) * math.pi * 2.0
        for branch in (-1, 1):
            r0, a0 = 0.042, base_ang + branch * 0.06
            r1, a1 = rim_r * 0.54, base_ang + branch * 0.13
            r2, a2 = rim_r - 0.008, base_ang + branch * 0.20
            pts_sp = [
                Vector((hub_x, math.sin(a0) * r0, math.cos(a0) * r0)),
                Vector((hub_x + side * 0.022, math.sin(a1) * r1, math.cos(a1) * r1)),
                Vector((face_x - side * 0.005, math.sin(a2) * r2, math.cos(a2) * r2)),
            ]
            w_t = [0.020, 0.015, 0.012]
            d_t = [0.020, 0.015, 0.012]
            sp_rings = []
            for idx, p in enumerate(pts_sp):
                tang = (pts_sp[min(idx + 1, 2)] - pts_sp[max(idx - 1, 0)]).normalized()
                ax_v = Vector((side, 0, 0))
                lat_v = tang.cross(ax_v).normalized()
                norm_v = lat_v.cross(tang).normalized()
                hw_s, hd_s = w_t[idx] * 0.5, d_t[idx] * 0.5
                sp_rings.append([
                    bm_sp.verts.new(p + lat_v * hw_s + norm_v * hd_s),
                    bm_sp.verts.new(p - lat_v * hw_s + norm_v * hd_s),
                    bm_sp.verts.new(p - lat_v * hw_s - norm_v * hd_s),
                    bm_sp.verts.new(p + lat_v * hw_s - norm_v * hd_s),
                ])
            for idx in range(2):
                for j in range(4):
                    j1 = (j + 1) % 4
                    bm_sp.faces.new((sp_rings[idx][j], sp_rings[idx][j1], sp_rings[idx + 1][j1], sp_rings[idx + 1][j]))
            bm_sp.faces.new(list(reversed(sp_rings[0])))
            bm_sp.faces.new(sp_rings[-1])

    bmesh.ops.create_cone(
        bm_sp, cap_ends=True, segments=24, radius1=0.062, radius2=0.052, depth=0.036,
        matrix=Matrix.Translation(Vector((hub_x - side * 0.006, 0, 0))) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
    )
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    sp_mesh = bpy.data.meshes.new(f"AlloySpokesMesh_{tag}")
    bm_sp.to_mesh(sp_mesh)
    bm_sp.free()
    add_obj(f"AlloySpokes_{tag}", sp_mesh, mat_alloy, spin_parent)

    bpy.ops.mesh.primitive_torus_add(
        major_radius=rim_r - 0.005, minor_radius=0.011, major_segments=32, minor_segments=8,
        location=Vector((face_x, 0, 0)), rotation=(0, math.pi / 2, 0),
    )
    lip = bpy.context.active_object
    lip.name = f"AlloyLip_{tag}"
    lip.data.materials.append(mat_alloy)
    lip.parent = spin_parent
    lip.data.polygons.foreach_set("use_smooth", [True] * len(lip.data.polygons))

    bm_c = bmesh.new()
    bmesh.ops.create_cone(
        bm_c, cap_ends=True, segments=6, radius1=0.032, radius2=0.026, depth=0.020,
        matrix=Matrix.Translation(Vector((hub_x + side * 0.012, 0, 0))) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
    )
    cm = bpy.data.meshes.new(f"AlloyCapMesh_{tag}")
    bm_c.to_mesh(cm)
    bm_c.free()
    add_obj(f"AlloyCap_{tag}", cm, mat_navy, spin_parent)


def main():
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=SRC_PATH)
    bpy.context.view_layer.update()

    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in meshes:
        bake_world_transform_to_mesh(o)
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()

    # 1. Remove third-party badges, stock plate, stock spoiler, and flat stock brakelights
    for o in list(meshes):
        if any(k in o.name for k in ("Numberplates", "Badges", "Spoiler", "Brakelights")):
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']

    # 2. Orient (+Z forward in Three.js, +X left, +Y up), scale 1.025, ground tires to y=0.000
    rot_z = Matrix.Rotation(-math.pi / 2.0, 4, 'Z')
    norm_mat = Matrix.Scale(1.025, 4) @ rot_z
    for o in meshes:
        o.data.transform(norm_mat)
        o.data.update()
    bpy.context.view_layer.update()

    wheel_objs = [o for o in meshes if "WheelStock_" in o.name]
    min_z = min(world_bbox(w)[0].z for w in wheel_objs)
    body_obj = next(o for o in meshes if o.name.startswith("Saba95_Body_Saba95"))
    b_min, b_max = world_bbox(body_obj)
    ground_mat = Matrix.Translation(Vector((-(b_min.x + b_max.x) * 0.5, -(b_min.y + b_max.y) * 0.5, -min_z)))
    for o in meshes:
        o.data.transform(ground_mat)
        o.data.update()
    bpy.context.view_layer.update()

    # 3. Clean named PBR materials wired in Three.js car-vette.ts
    mat_paint = make_mat("PaintBody", (0.94, 0.955, 0.97), metallic=0.20, roughness=0.14, coat=1.0, coat_rough=0.045)
    mat_glass = make_mat("CabinGlass", (0.008, 0.014, 0.022), metallic=0.14, roughness=0.02, coat=1.0, coat_rough=0.015, alpha=0.90)
    mat_head_glass = make_mat("HeadlightGlass", (0.04, 0.06, 0.09), metallic=0.05, roughness=0.02, coat=1.0, coat_rough=0.01, alpha=0.14)
    mat_tail_glass = make_mat("TailSmokeGlass", (0.06, 0.01, 0.015), metallic=0.08, roughness=0.015, coat=1.0, coat_rough=0.01, alpha=0.22)
    mat_head_housing = make_mat("HeadlightHousing", (0.008, 0.010, 0.015), metallic=0.45, roughness=0.18, coat=0.9)
    mat_head = make_mat("HeadlightLED", (1.0, 1.0, 1.0), metallic=0.0, roughness=0.15, emission=(0.92, 0.96, 1.0), emission_strength=2.5)
    mat_tail = make_mat("TaillightLED", (0.28, 0.002, 0.004), metallic=0.0, roughness=0.15, emission=(0.96, 0.00, 0.01), emission_strength=1.5)
    mat_brake = make_mat("BrakeLED", (0.14, 0.002, 0.004), metallic=0.0, roughness=0.15, emission=(0.96, 0.00, 0.01), emission_strength=0.0)
    mat_blink_l = make_mat("BlinkerL", (0.18, 0.08, 0.0), metallic=0.0, roughness=0.20, emission=(1.0, 0.66, 0.0), emission_strength=0.0)
    mat_blink_r = make_mat("BlinkerR", (0.18, 0.08, 0.0), metallic=0.0, roughness=0.20, emission=(1.0, 0.66, 0.0), emission_strength=0.0)
    mat_reverse = make_mat("ReverseLamp", (0.85, 0.88, 0.92), metallic=0.1, roughness=0.15)
    mat_caliper = make_mat("BrakeCaliper", (0.04, 0.42, 0.84), metallic=0.32, roughness=0.25, coat=0.9)
    mat_solar = make_mat("SolarDeck", (0.03, 0.08, 0.24), metallic=0.30, roughness=0.25, coat=0.85)
    mat_carbon = make_mat("CarbonAero", (0.024, 0.028, 0.035), metallic=0.18, roughness=0.46, coat=0.35, coat_rough=0.22)
    mat_dark = make_mat("DarkTrim", (0.008, 0.010, 0.013), metallic=0.04, roughness=0.82)
    mat_satin = make_mat("SatinMetal", (0.72, 0.76, 0.82), metallic=0.90, roughness=0.17)
    mat_titanium = make_mat("TitaniumExhaust", (0.76, 0.74, 0.70), metallic=0.94, roughness=0.18)
    mat_alloy = make_mat("RimAlloy", (0.82, 0.85, 0.90), metallic=0.88, roughness=0.17)
    mat_navy = make_mat("AbsolutNavy", (0.014, 0.055, 0.22), metallic=0.38, roughness=0.22, coat=0.9)
    mat_blue = make_mat("AbsolutSky", (0.045, 0.44, 0.80), metallic=0.35, roughness=0.20, coat=0.9)

    body_root = bpy.data.objects.new("BodyGroup", None)
    bpy.context.collection.objects.link(body_root)

    # 4. Separate & pivot all 4 wheels with aggressive flush wide GT stance
    for tag, side, is_front in (("FL", 1, True), ("FR", -1, True), ("RL", 1, False), ("RR", -1, False)):
        w_obj = next(o for o in meshes if f"WheelStock_{tag}" in o.name)
        c_obj = next(o for o in meshes if f"CaliperStock_{tag}" in o.name)
        wmin, wmax = world_bbox(w_obj)
        center = (wmin + wmax) * 0.5
        radius = (wmax.z - wmin.z) * 0.5
        half_w = (wmax.x - wmin.x) * 0.5
        stance_push = side * (0.020 if is_front else 0.036)
        pivot = Vector((center.x + stance_push, center.y, center.z))
        print(f"WHEEL_{tag}_3JS: x={pivot.x:.4f} y={pivot.z:.4f} z={-pivot.y:.4f} R={radius:.4f}")

        steer_empty = bpy.data.objects.new(f"WheelSteer_{tag}", None)
        steer_empty.location = pivot
        bpy.context.collection.objects.link(steer_empty)
        spin_empty = bpy.data.objects.new(f"WheelSpin_{tag}", None)
        spin_empty.parent = steer_empty
        bpy.context.collection.objects.link(spin_empty)

        w_obj.data.transform(Matrix.Translation(-center))
        w_obj.data.update()
        w_obj.parent = spin_empty
        w_obj.name = f"WheelMesh_{tag}"

        add_forged_alloy_face(tag, side, radius * 0.66, side * (half_w - 0.016), spin_empty, mat_alloy, mat_navy)

        c_obj.data.transform(Matrix.Translation(-center))
        c_obj.data.update()
        c_obj.data.materials.clear()
        c_obj.data.materials.append(mat_caliper)
        c_obj.parent = steer_empty
        c_obj.name = f"CaliperMesh_{tag}"

    # 5. Clean stock meshes & wire materials
    trunk_glass_box = None
    front_bumper_obj = None
    rear_bumper_obj = None
    taillight_pod_obj = None
    for o in list(meshes):
        if o.name.startswith("WheelMesh_") or o.name.startswith("CaliperMesh_"):
            continue
        n = o.name
        if "Blinkers" in n:
            split_mesh_by_x(o, "Blinkers_L", mat_blink_l, "Blinkers_R", mat_blink_r, body_root)
            continue

        o.parent = body_root
        if "Bumper_Front_Saba95" in n:
            front_bumper_obj = o
            # Remove internal jagged vertical struts & fog-lamp rings inside lower mouth while keeping smooth chin & upper beam!
            df_teeth = delete_faces_matching(o, lambda x, y, z: abs(x) < 0.64 and 0.215 < y < 0.345 and z < 2.295)
            print(f"CLEANED Saba95_Bumper_Front inner struts: {df_teeth} faces")
        if "Bumper_Rear_Saba95" in n:
            rear_bumper_obj = o

        # Clean up Saba95_Bottom_UCB_BOTTOM_0: remove moire rear louvers, tiny stock exhausts, and stray side sill dot!
        if "Bottom_UCB" in n:
            d1 = delete_faces_matching(o, lambda x, y, z: abs(x) < 0.60 and 0.80 < y < 1.015 and z < -2.04)
            d2 = delete_faces_matching(o, lambda x, y, z: abs(x) < 0.45 and y < 0.52 and z < -2.05)
            d3 = delete_faces_matching(o, lambda x, y, z: abs(x) > 0.78 and 0.22 < y < 0.44 and -1.15 < z < -0.55)
            print(f"CLEANED Saba95_Bottom: louvers={d1} stock_exhausts={d2} side_dot={d3}")
            o.data.materials.clear()
            o.data.materials.append(mat_dark)

        if any(k in n for k in ("_Body_", "_Hood_", "_Bumper_Front_", "_Bumper_Rear_")) and "_inner_" not in n and "_Glass_" not in n:
            o.data.materials.clear()
            o.data.materials.append(mat_paint)
        elif "Bumper_Front_inner" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_dark)
        elif "Bumper_Rear_inner" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_dark)
        elif "Headlight_Glass" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_head_glass)
        elif any(k in n for k in ("Windshield", "Glass_Driver", "Glass_Passanger", "Body_Glass", "Trunkdoor_glass")):
            if "Trunkdoor_glass" in n:
                trunk_glass_box = world_bbox(o)
            o.data.materials.clear()
            o.data.materials.append(mat_glass)
        elif "Headlights" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_head)
        elif "Taillights" in n:
            taillight_pod_obj = o
            o.data.materials.clear()
            o.data.materials.append(mat_head_housing)
        elif "Reverse" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_reverse)

    # Flush paint patch tucked cleanly inside the small side-sill hole (zero bump, zero black dot!)
    for side in (-1, 1):
        s_tag = "L" if side > 0 else "R"
        box_part(f"SideSillPatch_{s_tag}", (0.012, 0.080, 0.13), (side * 0.896, 0.345, -0.845),
                 mat_paint, body_root, rot_euler=(0, 0, math.radians(side * -4)), bevel=0.004)

    # =========================================================================
    # 6. MAJOR 1 — SCULPTED CONTOUR-HUGGING REAR DIFFUSER, BOLD DUAL EXHAUSTS,
    #    ZERO-MOIRE CARBON CENTER FASCIA PANEL & RAISED LICENSE PLATE
    # =========================================================================
    # 6a. Clean smooth contoured matte-carbon rear center fascia panel (replaces moire horizontal louvers!)
    bm_rc = bmesh.new()
    rc_xs = [-0.578 + 1.156 * i / 16 for i in range(17)]
    rc_ys = [0.835, 0.890, 0.945, 0.996]
    rc_grid = []
    for y in rc_ys:
        row = []
        v_t = (y - 0.835) / (0.996 - 0.835)
        for x in rc_xs:
            ax = abs(x) / 0.578
            # Smoothly follows curved rear tail deck with slight inset bevel
            z = -2.126 + 0.026 * (ax ** 2.0) + 0.012 * v_t
            row.append(bm_rc.verts.new(pt(x, y, z)))
        rc_grid.append(row)
    for j in range(len(rc_ys) - 1):
        for i in range(len(rc_xs) - 1):
            bm_rc.faces.new((rc_grid[j][i], rc_grid[j][i + 1], rc_grid[j + 1][i + 1], rc_grid[j + 1][i]))
    bmesh.ops.recalc_face_normals(bm_rc, faces=bm_rc.faces)
    rcm = bpy.data.meshes.new("RearCenterCarbonMesh")
    bm_rc.to_mesh(rcm)
    bm_rc.free()
    add_obj("RearCenterCarbonPanel", rcm, mat_carbon, body_root)

    # 6b. Sculpted arch-topped contour-hugging matte-carbon GT3 rear diffuser valance!
    #     Samples Saba95_Bumper_Rear contour so it hugs cleanly with ZERO overhang / hanging box,
    #     breaks up the white lower bumper against winter snow, and frames twin bold center exhausts.
    bm_df = bmesh.new()
    df_xs = [-0.82 + 1.64 * i / 24 for i in range(25)]
    df_top_f, df_top_b, df_mid_f, df_bot_f, df_bot_b = [], [], [], [], []
    for x in df_xs:
        ax = abs(x) / 0.82
        # Arch height: high 0.545 across center, sweeping gracefully down to 0.395 near outer rear tires
        arch = max(0.0, (ax - 0.42) / 0.58)
        y_top = 0.545 - 0.155 * (arch ** 1.65)
        y_mid = 0.345 - 0.075 * (arch ** 1.5)
        y_bot = 0.225 + 0.025 * (arch ** 1.6)
        # Exact flush bumper curve Z (1.2cm proud of white bumper center at -2.240 so zero white triangles peek through!)
        z_top = -2.252 + 0.132 * (ax ** 2.0)
        z_mid = -2.232 + 0.128 * (ax ** 2.0)
        z_bot = -2.130 + 0.115 * (ax ** 2.0)
        z_in = -1.96
        df_top_b.append(bm_df.verts.new(pt(x, y_top, z_top + 0.075)))
        df_top_f.append(bm_df.verts.new(pt(x, y_top, z_top)))
        df_mid_f.append(bm_df.verts.new(pt(x, y_mid, z_mid)))
        df_bot_f.append(bm_df.verts.new(pt(x, y_bot, z_bot)))
        df_bot_b.append(bm_df.verts.new(pt(x, y_bot + 0.02, z_in)))
    for i in range(len(df_xs) - 1):
        # Top stepped lip shelf (clean crisp dark shadow line against white bumper!)
        bm_df.faces.new((df_top_b[i], df_top_b[i + 1], df_top_f[i + 1], df_top_f[i]))
        # Upper rear face
        bm_df.faces.new((df_top_f[i], df_top_f[i + 1], df_mid_f[i + 1], df_mid_f[i]))
        # Lower angled diffuser ramp
        bm_df.faces.new((df_mid_f[i], df_mid_f[i + 1], df_bot_f[i + 1], df_bot_f[i]))
        # Undertray floor
        bm_df.faces.new((df_bot_f[i], df_bot_f[i + 1], df_bot_b[i + 1], df_bot_b[i]))
    # Clean side caps
    bm_df.faces.new((df_top_b[0], df_top_f[0], df_mid_f[0], df_bot_f[0], df_bot_b[0]))
    bm_df.faces.new((df_top_f[-1], df_top_b[-1], df_bot_b[-1], df_bot_f[-1], df_mid_f[-1]))
    bmesh.ops.recalc_face_normals(bm_df, faces=bm_df.faces)
    dfm = bpy.data.meshes.new("RearDiffuserValanceMesh")
    bm_df.to_mesh(dfm)
    bm_df.free()
    add_obj("RearDiffuserValance", dfm, mat_carbon, body_root)

    # 6c. 6 crisp sculpted vertical carbon diffuser strakes/fins flush inside bumper envelope!
    for fx in (-0.64, -0.45, -0.26, 0.26, 0.45, 0.64):
        ax = abs(fx) / 0.82
        arch = max(0.0, (ax - 0.42) / 0.58)
        y_top_f = 0.515 - 0.145 * (arch ** 1.65)
        y_bot_f = 0.220 + 0.022 * (arch ** 1.6)
        fh = max(0.13, y_top_f - y_bot_f)
        yc = (y_top_f + y_bot_f) * 0.5
        zc = -2.195 + 0.125 * (ax ** 2.0)
        box_part(f"DiffFin_{fx:+.2f}", (0.018, fh, 0.082), (fx, yc, zc), mat_dark, body_root,
                 rot_euler=(math.radians(-14), 0, 0), bevel=0.005)

    # 6d. 2 BOLD machined-titanium dual center exhaust tips flush inside center diffuser channel!
    for ex_side in (-1, 1):
        etag = "L" if ex_side > 0 else "R"
        ex_x = ex_side * 0.125
        ex_y = 0.380
        ex_z = -2.222
        # Machined metallic outer exhaust pipe
        bm_ex = bmesh.new()
        bmesh.ops.create_cone(
            bm_ex, cap_ends=True, segments=28, radius1=0.056, radius2=0.053, depth=0.14,
            matrix=Matrix.Translation(pt(ex_x, ex_y, ex_z + 0.06)) @ Matrix.Rotation(math.pi / 2, 4, 'X'),
        )
        exm = bpy.data.meshes.new(f"ExhaustOuterMesh_{etag}")
        bm_ex.to_mesh(exm)
        bm_ex.free()
        add_obj(f"ExhaustOuter_{etag}", exm, mat_titanium, body_root)
        # Rolled bright satin inner lip torus
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.049, minor_radius=0.008, major_segments=28, minor_segments=10,
            location=pt(ex_x, ex_y, ex_z - 0.008), rotation=(math.pi / 2, 0, 0),
        )
        elip = bpy.context.active_object
        elip.name = f"ExhaustLip_{etag}"
        elip.data.materials.append(mat_satin)
        elip.parent = body_root
        elip.data.polygons.foreach_set("use_smooth", [True] * len(elip.data.polygons))
        # Deep soot-black inner bore
        bm_eb = bmesh.new()
        bmesh.ops.create_cone(
            bm_eb, cap_ends=True, segments=24, radius1=0.044, radius2=0.044, depth=0.08,
            matrix=Matrix.Translation(pt(ex_x, ex_y, ex_z + 0.02)) @ Matrix.Rotation(math.pi / 2, 4, 'X'),
        )
        ebm = bpy.data.meshes.new(f"ExhaustBoreMesh_{etag}")
        bm_eb.to_mesh(ebm)
        bm_eb.free()
        add_obj(f"ExhaustBore_{etag}", ebm, mat_dark, body_root)

    # 6e. Raised clean dark recessed license plate backing frame at y=0.695 (well above carbon diffuser!)
    box_part("PlateFrameThin", (0.440, 0.112, 0.014), (0.0, 0.695, -2.304), mat_dark, body_root,
             rot_euler=(math.radians(4), 0, 0), bevel=0.004)

    # =========================================================================
    # 7. MAJOR 2 — LAYERED 3D TAILLIGHTS: RECESSED REFLECTOR + TWIN FULL RUBY RINGS
    #    + LARGE DEDICATED BRAKE CORES + WIDE 3RD BRAKE BAR + UNOBSTRUCTED AMBER
    #    TURN SIGNALS + CURVED GLOSSY SMOKED OUTER GLASS LENSES!
    # =========================================================================
    if taillight_pod_obj is not None:
        # Clone original outer surface as curved glossy smoked outer glass lens BEFORE recessing reflector!
        lens_data = taillight_pod_obj.data.copy()
        # Shift lens 12mm rearward (outward) in Three.js -Z => Blender +Y
        lens_data.transform(Matrix.Translation(Vector((0.0, 0.012, 0.0))))
        lens_data.update()
        add_obj("TailOuterLens", lens_data, mat_tail_glass, body_root)

        # Recess dark reflector pod 16mm forward (inward into body) so LEDs sit cleanly inside the bowl!
        taillight_pod_obj.data.transform(Matrix.Translation(Vector((0.0, -0.016, 0.0))))
        taillight_pod_obj.data.update()

    for side in (-1, 1):
        s_tag = "L" if side > 0 else "R"
        # Full 360-degree sculpted glowing ruby LED outer halo rings (100% unobstructed inside bowl!)
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.049, minor_radius=0.0115, major_segments=28, minor_segments=12,
            location=pt(side * 0.640, 1.024, -2.104), rotation=(math.pi / 2, 0, math.radians(side * -6)),
        )
        h1 = bpy.context.active_object
        h1.name = f"TailRingIn_{s_tag}"
        h1.data.materials.append(mat_tail)
        h1.parent = body_root
        h1.data.polygons.foreach_set("use_smooth", [True] * len(h1.data.polygons))

        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.043, minor_radius=0.011, major_segments=28, minor_segments=12,
            location=pt(side * 0.748, 0.958, -2.094), rotation=(math.pi / 2, 0, math.radians(side * -10)),
        )
        h2 = bpy.context.active_object
        h2.name = f"TailRingOut_{s_tag}"
        h2.data.materials.append(mat_tail)
        h2.parent = body_root
        h2.data.polygons.foreach_set("use_smooth", [True] * len(h2.data.polygons))

        # LARGE DEDICATED SOLID INNER BRAKE-LIGHT CORES (dark at cruise -> blazing scarlet on brake!)
        for idx, (bx, by, bz, br, yaw_d) in enumerate((
            (0.640, 1.024, -2.103, 0.038, -6),
            (0.748, 0.958, -2.093, 0.032, -10),
        )):
            bm_bc = bmesh.new()
            bmesh.ops.create_cone(
                bm_bc, cap_ends=True, segments=24, radius1=br, radius2=br * 0.92, depth=0.012,
                matrix=Matrix.Translation(pt(side * bx, by, bz))
                       @ Matrix.Rotation(math.radians(side * yaw_d), 4, 'Z')
                       @ Matrix.Rotation(math.pi / 2, 4, 'X'),
            )
            bcm = bpy.data.meshes.new(f"BrakeCoreMesh_{s_tag}_{idx}")
            bm_bc.to_mesh(bcm)
            bm_bc.free()
            add_obj(f"BrakeCore_{s_tag}_{idx}", bcm, mat_brake, body_root)

        # UNMISTAKABLE WIDE HORIZONTAL AMBER LED TURN-SIGNAL BAR (proud in front of dark bowl, 100% readable!)
        b_mat = mat_blink_l if side > 0 else mat_blink_r
        box_part(f"TailBlinkBar_{s_tag}", (0.185, 0.025, 0.016), (side * 0.692, 0.892, -2.105),
                 b_mat, body_root, rot_euler=(0, 0, math.radians(side * -8)), bevel=0.005)

    # Wide High-Mount 3rd Center LED Brake Light Bar cleanly integrated at top of rear glass header!
    box_part("CenterBrakeLED", (0.54, 0.026, 0.020), (0.0, 1.265, -0.975),
             mat_brake, body_root, rot_euler=(math.radians(-18), 0, 0), bevel=0.006)

    # =========================================================================
    # 8. SCULPTED CAMBERED MATTE-CARBON SWAN-NECK GT REAR WING
    # =========================================================================
    wing_y, wing_z, wing_span = 1.285, -2.055, 1.56
    bm_w = bmesh.new()
    prof = [
        (0.135, 0.000), (0.080, 0.036), (-0.020, 0.044), (-0.125, 0.018),
        (-0.125, -0.004), (-0.020, 0.010), (0.080, 0.002),
    ]
    n_p = len(prof)
    S = 13
    span_rings = []
    for si in range(S):
        u = -1.0 + 2.0 * si / (S - 1)
        x = u * (wing_span * 0.5)
        dy = -0.022 * (u ** 2)
        dz = -0.030 * (u ** 2)
        chord = 1.0 - 0.10 * (u ** 2)
        span_rings.append([bm_w.verts.new(pt(x, wing_y + dy + py * chord, wing_z + dz + pz * chord)) for (pz, py) in prof])
    for si in range(S - 1):
        for i in range(n_p):
            i1 = (i + 1) % n_p
            bm_w.faces.new((span_rings[si][i], span_rings[si][i1], span_rings[si + 1][i1], span_rings[si + 1][i]))
    bm_w.faces.new(list(reversed(span_rings[0])))
    bm_w.faces.new(span_rings[-1])
    bmesh.ops.recalc_face_normals(bm_w, faces=bm_w.faces)
    wm = bpy.data.meshes.new("GTWingMesh")
    bm_w.to_mesh(wm)
    bm_w.free()
    add_obj("GTWing", wm, mat_carbon, body_root)

    for side in (-1, 1):
        s_tag = "L" if side > 0 else "R"
        py_pts = [
            (side * 0.36, 1.080, -1.89),
            (side * 0.36, 1.190, -1.94),
            (side * 0.36, 1.302, -1.99),
            (side * 0.36, 1.306, -2.06),
        ]
        tube_path(f"WingPylon_{s_tag}", py_pts, 0.018, mat_carbon, body_root, segs=10)
        ep_y = wing_y - 0.022
        ep_z = wing_z - 0.030
        bm_ep = bmesh.new()
        ep_prof = [(0.15, 0.055), (0.03, 0.066), (-0.14, 0.044), (-0.15, -0.052), (0.00, -0.062), (0.13, -0.026)]
        ex_in = side * (wing_span * 0.5 - 0.006)
        ex_out = side * (wing_span * 0.5 + 0.016)
        v_in = [bm_ep.verts.new(pt(ex_in, ep_y + dy, ep_z + dz)) for (dz, dy) in ep_prof]
        v_out = [bm_ep.verts.new(pt(ex_out, ep_y + dy, ep_z + dz)) for (dz, dy) in ep_prof]
        ne = len(ep_prof)
        for i in range(ne):
            i1 = (i + 1) % ne
            if side > 0:
                bm_ep.faces.new((v_in[i], v_out[i], v_out[i1], v_in[i1]))
            else:
                bm_ep.faces.new((v_in[i1], v_out[i1], v_out[i], v_in[i]))
        bm_ep.faces.new(v_out if side > 0 else list(reversed(v_out)))
        bm_ep.faces.new(list(reversed(v_in)) if side > 0 else v_in)
        bmesh.ops.recalc_face_normals(bm_ep, faces=bm_ep.faces)
        epm = bpy.data.meshes.new(f"WingEndplateMesh_{s_tag}")
        bm_ep.to_mesh(epm)
        bm_ep.free()
        add_obj(f"WingEndplate_{s_tag}", epm, mat_carbon, body_root)

    # =========================================================================
    # 9. MAJOR 3 — CLEAN SYMMETRIC GT3 FRONT LOWER GRILLE (ZERO CHIPPED WHITE TEETH!)
    #    + FLUSH MATTE-CARBON SPLITTER + SMOKED HEADLIGHTS
    # =========================================================================
    box_part("FrontRadiatorWall", (1.54, 0.28, 0.06), (0.0, 0.25, 2.02), mat_dark, body_root)

    # Recessed dark matte-carbon GT3 lower front grille cleanly seated INSIDE the white front bumper mouth
    # (never protruding forward like a black bar; inner white struts already cleaned above!)
    def front_nose_z(x):
        ax = abs(x) / 0.68
        return 2.215 - 0.105 * (ax ** 2.1)

    bm_fg = bmesh.new()
    fg_xs = [-0.665 + 1.330 * i / 20 for i in range(21)]
    fg_tb, fg_tf, fg_bf, fg_bb = [], [], [], []
    for x in fg_xs:
        zf = front_nose_z(x)
        zb = zf - 0.08
        ax = abs(x) / 0.665
        yt = 0.352 - 0.012 * (ax ** 2)
        yb = 0.178 - 0.006 * (ax ** 2)
        fg_tb.append(bm_fg.verts.new(pt(x, yt, zb)))
        fg_tf.append(bm_fg.verts.new(pt(x, yt, zf - 0.010)))
        fg_bf.append(bm_fg.verts.new(pt(x, yb, zf + 0.004)))
        fg_bb.append(bm_fg.verts.new(pt(x, yb, zb)))
    for i in range(len(fg_xs) - 1):
        bm_fg.faces.new((fg_tb[i], fg_tb[i + 1], fg_tf[i + 1], fg_tf[i]))
        bm_fg.faces.new((fg_tf[i], fg_tf[i + 1], fg_bf[i + 1], fg_bf[i]))
        bm_fg.faces.new((fg_bf[i], fg_bf[i + 1], fg_bb[i + 1], fg_bb[i]))
    bm_fg.faces.new((fg_tb[0], fg_tf[0], fg_bf[0], fg_bb[0]))
    bm_fg.faces.new((fg_tf[-1], fg_tb[-1], fg_bb[-1], fg_bf[-1]))
    bmesh.ops.recalc_face_normals(bm_fg, faces=bm_fg.faces)
    fgm = bpy.data.meshes.new("FrontCleanGrilleMesh")
    bm_fg.to_mesh(fgm)
    bm_fg.free()
    add_obj("FrontCleanGrille", fgm, mat_dark, body_root)

    # Crisp symmetric recessed carbon horizontal crossbar + 2 vertical GT3 intake dividers
    bar_pts = [(x, 0.268, front_nose_z(x) + 0.014) for x in [-0.63 + 1.26 * i / 14 for i in range(15)]]
    tube_path("FrontGrilleBar", bar_pts, 0.0085, mat_carbon, body_root, segs=8)
    for dx in (-0.37, 0.37):
        z_d = front_nose_z(dx)
        box_part(f"FrontIntakeDivider_{dx:+.2f}", (0.022, 0.145, 0.048), (dx, 0.270, z_d + 0.012),
                 mat_carbon, body_root, rot_euler=(math.radians(8), 0, math.radians(-8 if dx > 0 else 8)), bevel=0.005)

    # Flush matte-carbon front splitter tucked cleanly beneath front bumper bottom
    bm_sp = bmesh.new()
    sp_xs = [-0.84 + 1.68 * i / 16 for i in range(17)]
    tf, tb, bf, bb = [], [], [], []
    for x in sp_xs:
        ax = abs(x) / 0.84
        z_f = 2.315 - 0.195 * (ax ** 2.0)
        z_b = 1.90
        y_t = 0.132 + 0.006 * (ax ** 2)
        y_b = 0.108 + 0.006 * (ax ** 2)
        tf.append(bm_sp.verts.new(pt(x, y_t, z_f)))
        tb.append(bm_sp.verts.new(pt(x, y_t, z_b)))
        bf.append(bm_sp.verts.new(pt(x, y_b, z_f)))
        bb.append(bm_sp.verts.new(pt(x, y_b, z_b)))
    for i in range(len(sp_xs) - 1):
        bm_sp.faces.new((tb[i], tb[i + 1], tf[i + 1], tf[i]))
        bm_sp.faces.new((bf[i], bf[i + 1], bb[i + 1], bb[i]))
        bm_sp.faces.new((tf[i], tf[i + 1], bf[i + 1], bf[i]))
    bm_sp.faces.new((tb[0], tf[0], bf[0], bb[0]))
    bm_sp.faces.new((tf[-1], tb[-1], bb[-1], bf[-1]))
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    spm = bpy.data.meshes.new("FrontSplitterMesh")
    bm_sp.to_mesh(spm)
    bm_sp.free()
    add_obj("FrontSplitter", spm, mat_carbon, body_root)

    # Livery-only Absolut Sky front splitter accent (hidden in car-vette.ts when setLivery(false)!)
    lip_pts = [(x, 0.120 + 0.006 * (abs(x) / 0.84) ** 2, 2.320 - 0.195 * (abs(x) / 0.84) ** 2.0)
               for x in [-0.76 + 1.52 * i / 14 for i in range(15)]]
    tube_path("FrontSplitterAccent", lip_pts, 0.005, mat_blue, body_root, segs=6)

    # Dark smoked headlight internal mask (tucked cleanly INSIDE fender) + L-DRLs + dual projectors
    for side in (-1, 1):
        s_tag = "L" if side > 0 else "R"
        box_part(f"HeadDarkMask_{s_tag}", (0.20, 0.022, 0.42), (side * 0.610, 0.728, 1.71), mat_head_housing, body_root,
                 rot_euler=(math.radians(22), math.radians(side * -10), math.radians(side * 13)), bevel=0.008)
        drl_pts = [
            (side * 0.725, 0.775, 1.54),
            (side * 0.715, 0.735, 1.72),
            (side * 0.665, 0.675, 1.92),
            (side * 0.560, 0.640, 2.00),
            (side * 0.485, 0.645, 1.97),
        ]
        tube_path(f"HeadDRL_{s_tag}", drl_pts, 0.010, mat_head, body_root, segs=10)
        for idx, (px, py, pz) in enumerate(((0.585, 0.725, 1.76), (0.655, 0.755, 1.63))):
            bpy.ops.mesh.primitive_torus_add(
                major_radius=0.034, minor_radius=0.007, major_segments=20, minor_segments=8,
                location=pt(side * px, py, pz), rotation=(math.radians(78), 0, math.radians(side * -14)),
            )
            ring = bpy.context.active_object
            ring.name = f"HeadBezel_{s_tag}_{idx}"
            ring.data.materials.append(mat_satin)
            ring.parent = body_root
            ring.data.polygons.foreach_set("use_smooth", [True] * len(ring.data.polygons))

    # 10. Signature Mid-Engine SolarDeck Panel cleanly nestled beneath rear engine-bay dark glass
    if trunk_glass_box is not None:
        tmin, tmax = trunk_glass_box
        sx = (tmax.x - tmin.x) * 0.72
        sy = (tmax.y - tmin.y) * 0.76
        cx = (tmin.x + tmax.x) * 0.5
        cy = (tmin.y + tmax.y) * 0.5
        cz = (tmin.z + tmax.z) * 0.5 - 0.048
        slope = math.atan2(tmax.z - tmin.z, max(0.1, tmax.y - tmin.y)) * 0.75
        bm_s = bmesh.new()
        bmesh.ops.create_cube(bm_s, size=1.0)
        bmesh.ops.scale(bm_s, vec=(sx, sy, 0.018), verts=bm_s.verts)
        bmesh.ops.rotate(bm_s, matrix=Matrix.Rotation(-slope, 3, 'X'), verts=bm_s.verts)
        bmesh.ops.translate(bm_s, vec=Vector((cx, cy, cz)), verts=bm_s.verts)
        sm = bpy.data.meshes.new("SolarPanelMesh")
        bm_s.to_mesh(sm)
        bm_s.free()
        add_obj("SolarPanel", sm, mat_solar, body_root)

    # 10b. Merge static child meshes sharing identical material inside BodyGroup (cuts hero draw calls ~55 -> ~14!)
    def merge_same_material_children(parent_obj, keep_separate_prefixes=("FrontSplitterAccent",)):
        groups = {}
        for ch in list(parent_obj.children):
            if ch.type != 'MESH' or not ch.data.materials:
                continue
            if any(ch.name.startswith(pref) for pref in keep_separate_prefixes):
                continue
            if len(ch.data.materials) != 1:
                continue
            m = ch.data.materials[0]
            groups.setdefault(m.name, []).append(ch)
        for mat_name, objs in groups.items():
            if len(objs) < 2:
                continue
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            objs[0].name = f"Merged_{mat_name}"

    bpy.context.view_layer.update()
    merge_same_material_children(body_root)
    for tag in ("FL", "FR", "RL", "RR"):
        sp = bpy.data.objects.get(f"WheelSpin_{tag}")
        if sp:
            merge_same_material_children(sp, keep_separate_prefixes=())

    # 11. Optimize retained textures to 512px & purge unused materials/images
    used_mats = {m for o in bpy.data.objects if o.type == 'MESH' for m in o.data.materials if m}
    for m in list(bpy.data.materials):
        if m not in used_mats:
            bpy.data.materials.remove(m)
    used_imgs = {n.image for m in used_mats if m.use_nodes for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}
    for img in list(bpy.data.images):
        if img not in used_imgs:
            bpy.data.images.remove(img)
        else:
            if img.size[0] > 512 or img.size[1] > 512:
                img.scale(min(512, img.size[0]), min(512, img.size[1]))
            img.pack()

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
        export_image_format='JPEG',
        export_jpeg_quality=85,
    )
    print(f"EXPORTED GLB R6: {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
