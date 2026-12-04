import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler, Matrix

SRC = os.path.abspath("scripts/sources/dps-officer-ccby.glb")
OUT = os.path.abspath("public/models/dps-officer.glb")
PREVIEW_FRONT = os.path.abspath(
    r"C:\Users\snigi\.gemini\antigravity\brain\ba361ba5-2178-4748-aef0-bc743acd2fd7\scratch\officer_blender_preview.png"
)
PREVIEW_BACK = os.path.abspath(
    r"C:\Users\snigi\.gemini\antigravity\brain\ba361ba5-2178-4748-aef0-bc743acd2fd7\scratch\officer_blender_preview_back.png"
)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

# Remove helper Icosphere if present
for o in list(bpy.data.objects):
    if o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o, do_unlink=True)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")


def rot_bone(name, rx_deg, ry_deg, rz_deg):
    pb = arm.pose.bones.get(name)
    if not pb:
        return
    pb.rotation_mode = "XYZ"
    e = pb.rotation_euler.copy()
    e.x += math.radians(rx_deg)
    e.y += math.radians(ry_deg)
    e.z += math.radians(rz_deg)
    pb.rotation_euler = e


def aim_bone_world(bone_name, target_world_dir):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    bpy.context.view_layer.update()
    cur_vec = (arm.matrix_world @ pb.tail) - (arm.matrix_world @ pb.head)
    q_world = cur_vec.normalized().rotation_difference(Vector(target_world_dir).normalized())
    M_arm = arm.matrix_world
    M_pose = M_arm @ pb.matrix
    head_w = M_pose.translation.copy()
    M_new_w = Matrix.Translation(head_w) @ q_world.to_matrix().to_4x4() @ Matrix.Translation(-head_w) @ M_pose
    pb.matrix = M_arm.inverted() @ M_new_w
    bpy.context.view_layer.update()


# Natural authoritative Russian DPS inspector pose (exact world-space aim — ZERO Euler guesswork!):
# Right upper arm goes naturally outward (-X), slightly forward (-Y), and down (-Z) to a relaxed elbow;
# Right forearm bends forward (-Y) and UPWARD (+Z) to hold the striped DPS baton cleanly at shoulder height!
aim_bone_world("mixamorig:RightArm_033", (-0.52, -0.42, -0.74))
aim_bone_world("mixamorig:RightForeArm_034", (-0.22, -0.46, 0.86))
aim_bone_world("mixamorig:RightHand_035", (-0.18, -0.40, 0.90))

# Close right fingers into a firm natural grip around the baton handle
for finger in ["Index", "Middle", "Ring", "Pinky"]:
    for seg_i, ang in [(1, 75), (2, 82), (3, 58)]:
        for pb in arm.pose.bones:
            if f"RightHand{finger}{seg_i}_" in pb.name:
                pb.rotation_mode = "XYZ"
                e = pb.rotation_euler.copy()
                e.x += math.radians(ang)
                pb.rotation_euler = e

# Gently tuck thumb toward the index knuckle so it wraps cleanly against the baton handle
bpy.context.view_layer.update()
idx_knuckle = arm.matrix_world @ arm.pose.bones["mixamorig:RightHandIndex2_041"].head
thumb1_head = arm.matrix_world @ arm.pose.bones["mixamorig:RightHandThumb1_036"].head
aim_bone_world("mixamorig:RightHandThumb1_036", idx_knuckle - thumb1_head)
thumb2_head = arm.matrix_world @ arm.pose.bones["mixamorig:RightHandThumb2_037"].head
idx_mid = arm.matrix_world @ arm.pose.bones["mixamorig:RightHandMiddle2_045"].head
aim_bone_world("mixamorig:RightHandThumb2_037", idx_mid - thumb2_head)

# Level the head forward so he looks calmly & directly at the driver (not chin-up)
rot_bone("mixamorig:Neck_05", 6, 0, 0)
rot_bone("mixamorig:Head_06", 10, -4, -5)

bpy.context.view_layer.update()

# Record posed right-hand palm grip center & torso pelvis center BEFORE removing armature!
pb_hand = arm.pose.bones["mixamorig:RightHand_035"]
pb_mid1 = arm.pose.bones["mixamorig:RightHandMiddle1_044"]
pb_mid2 = arm.pose.bones["mixamorig:RightHandMiddle2_045"]
pb_ring1 = arm.pose.bones["mixamorig:RightHandRing1_048"]
pb_idx1 = arm.pose.bones["mixamorig:RightHandIndex1_040"]
pb_hips = arm.pose.bones["mixamorig:Hips_01"]

# Grip point sits inside the curled palm right between index/middle/ring bases and mid-joints
palm_base = (arm.matrix_world @ pb_mid1.head).lerp(arm.matrix_world @ pb_ring1.head, 0.35)
palm_curl = (arm.matrix_world @ pb_mid2.head).lerp(arm.matrix_world @ pb_mid2.tail, 0.25)
grip_world = palm_base.lerp(palm_curl, 0.55)

# Baton direction along the natural fist axis (pinky -> index knuckle, tilted slightly upward/forward)
knuckle_axis = (arm.matrix_world @ pb_idx1.head) - (arm.matrix_world @ pb_ring1.head)
hips_world = arm.matrix_world @ pb_hips.head

bpy.ops.object.mode_set(mode="OBJECT")

# Apply armature deformation into clean static meshes
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for o in meshes:
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for mod in list(o.modifiers):
        if mod.type == "ARMATURE":
            bpy.ops.object.modifier_apply(modifier=mod.name)
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw

# Remove armature and actions
bpy.data.objects.remove(arm, do_unlink=True)
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act)

# Normalize scale to real-world 1.82 m height, grounded at Z = 0, centered in X/Y by HIPS (true body axis!)
min_z = 1e9
max_z = -1e9
for o in meshes:
    for c in o.bound_box:
        wc = o.matrix_world @ Vector(c)
        min_z = min(min_z, wc.z)
        max_z = max(max_z, wc.z)

cur_h = max_z - min_z
scale_f = 1.82 / cur_h
cx = hips_world.x
cy = hips_world.y
cz = min_z

norm_mat = Matrix.Scale(scale_f, 4) @ Matrix.Translation(Vector((-cx, -cy, -cz)))
for o in meshes:
    o.matrix_world = norm_mat @ o.matrix_world
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

grip_pos = norm_mat @ grip_world
# Slightly refine grip axis to point upward-forward-outward while remaining seated inside the closed fist
knuckle_dir = knuckle_axis.normalized()
baton_dir = (knuckle_dir * 0.45 + Vector((-0.18, -0.25, 0.95))).normalized()
print(
    "Normalized officer height=1.82m, grip at:",
    [round(v, 3) for v in grip_pos],
    "baton_dir:",
    [round(v, 3) for v in baton_dir],
)

# Identify parts by material name
def find_by_mat(substr):
    for o in meshes:
        for m in o.data.materials:
            if m and substr.lower() in m.name.lower():
                return o
    return None


top_obj = find_by_mat("material")
hat_obj = find_by_mat("material_3")
body_obj = find_by_mat("Body")
bottom_obj = find_by_mat("Bottom")

if top_obj and hat_obj:
    top_z = sum((Vector(c).z for c in top_obj.bound_box)) / 8.0
    hat_z = sum((Vector(c).z for c in hat_obj.bound_box)) / 8.0
    if top_z > hat_z:
        top_obj, hat_obj = hat_obj, top_obj
print("Identified Top:", top_obj.name if top_obj else None, "Hat:", hat_obj.name if hat_obj else None)


def make_mat(name, color, rough=0.65, metal=0.0, emis=None, emis_str=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emis:
        bsdf.inputs["Emission Color"].default_value = (*emis, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emis_str
    return m


# Authentic Russian DPS reflective safety vest materials (matte hi-vis fabric + retro-reflective silver tape)
mat_vest = make_mat("DPS_Vest_Neon", (0.64, 0.85, 0.07), rough=0.76, metal=0.0, emis=(0.20, 0.28, 0.02), emis_str=0.14)
mat_refl = make_mat("DPS_Reflective", (0.84, 0.88, 0.92), rough=0.34, metal=0.45, emis=(0.30, 0.35, 0.42), emis_str=0.18)
mat_trim = make_mat("DPS_VestTrim", (0.04, 0.06, 0.11), rough=0.78, metal=0.04)
mat_white = make_mat("DPS_BatonWhite", (0.94, 0.96, 0.98), rough=0.32, metal=0.04)
mat_black = make_mat("DPS_BatonBlack", (0.025, 0.03, 0.04), rough=0.48, metal=0.08)

# 1. Tailor-cut Russian DPS High-Vis Reflective Vest using exact bmesh.ops.bisect_plane cuts (ZERO sawtooth edges!)
if top_obj:
    # Measure true chest X/Y center from torso verts (z between 1.02 and 1.38, |x| < 0.22)
    torso_pts = [v.co for v in top_obj.data.vertices if 1.02 <= v.co.z <= 1.38 and abs(v.co.x) < 0.22]
    tx = sum(p.x for p in torso_pts) / len(torso_pts)
    ty = sum(p.y for p in torso_pts) / len(torso_pts)
    print(f"Torso center: tx={tx:.3f}, ty={ty:.3f}")

    vest_obj = top_obj.copy()
    vest_obj.data = top_obj.data.copy()
    vest_obj.name = "DPS_TrafficVest"
    bpy.context.collection.objects.link(vest_obj)

    bm = bmesh.new()
    bm.from_mesh(vest_obj.data)

    def bisect_cut(co, no, clear_outer=False, clear_inner=False):
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.bisect_plane(
            bm,
            geom=geom,
            plane_co=co,
            plane_no=Vector(no).normalized(),
            clear_outer=clear_outer,
            clear_inner=clear_inner,
        )

    # First cleanly crop the vest silhouette strictly to the sleeveless torso (full shoulder coverage!):
    # - Bottom waist hem just above the duty belt (Z = 0.990)
    bisect_cut((tx, ty, 0.990), (0, 0, -1), clear_outer=True)
    # - Top shoulder/collar line (Z = 1.495 so straps go all the way over the shoulders!)
    bisect_cut((tx, ty, 1.495), (0, 0, 1), clear_outer=True)
    # - Clean neck cutout (collar stays dark navy!)
    neck_del = [f for f in bm.faces if f.calc_center_median().z > 1.445 and abs(f.calc_center_median().x - tx) < 0.068]
    if neck_del:
        bmesh.ops.delete(bm, geom=neck_del, context="FACES")
    # - Left sleeve armhole (+X side, angled slightly inward toward shoulder)
    bisect_cut((tx + 0.180, ty, 1.24), (0.97, 0, 0.24), clear_outer=True)
    # - Right sleeve armhole (-X side)
    bisect_cut((tx - 0.175, ty, 1.24), (-0.97, 0, 0.24), clear_outer=True)

    # Keep only the largest connected component (the torso!)
    visited = set()
    components = []
    for v in bm.verts:
        if v in visited:
            continue
        comp = []
        stack = [v]
        visited.add(v)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb not in visited:
                    visited.add(nb)
                    stack.append(nb)
        components.append(comp)
    components.sort(key=len, reverse=True)
    if len(components) > 1:
        drop_verts = [v for comp in components[1:] for v in comp]
        bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")

    # Clean front V-neck cutout so the dark navy collar + upper tie show crisply!
    front_faces = [f for f in bm.faces if f.calc_center_median().y < ty - 0.01]
    front_geom = list(
        set(front_faces)
        | set(e for f in front_faces for e in f.edges)
        | set(v for f in front_faces for v in f.verts)
    )
    bmesh.ops.bisect_plane(
        bm, geom=front_geom, plane_co=(tx, ty - 0.12, 1.315), plane_no=Vector((-0.80, 0.0, 0.60)).normalized()
    )
    front_faces = [f for f in bm.faces if f.calc_center_median().y < ty - 0.01]
    front_geom = list(
        set(front_faces)
        | set(e for f in front_faces for e in f.edges)
        | set(v for f in front_faces for v in f.verts)
    )
    bmesh.ops.bisect_plane(
        bm, geom=front_geom, plane_co=(tx, ty - 0.12, 1.315), plane_no=Vector((0.80, 0.0, 0.60)).normalized()
    )
    vneck_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y < ty - 0.005 and c.z > 1.295 + abs(c.x - tx) * 1.15:
            vneck_del.append(f)
    if vneck_del:
        bmesh.ops.delete(bm, geom=vneck_del, context="FACES")

    # Clean any tiny disconnected collar specks after V-neck cut
    visited = set()
    components = []
    for v in bm.verts:
        if v in visited:
            continue
        comp = []
        stack = [v]
        visited.add(v)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.link_edges:
                nb = e.other_vert(cur)
                if nb not in visited:
                    visited.add(nb)
                    stack.append(nb)
        components.append(comp)
    components.sort(key=len, reverse=True)
    if len(components) > 1:
        drop_verts = [v for comp in components[1:] for v in comp]
        bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")

    # Smoothly push front-center vest verts outward along -Y by 1.2 cm so the tie NEVER pokes through the vest!
    for v in bm.verts:
        if v.co.y < ty - 0.02 and v.co.z < 1.33 and abs(v.co.x - tx) < 0.095:
            falloff = max(0.0, 1.0 - abs(v.co.x - tx) / 0.095)
            v.co.y -= 0.016 * falloff

    # Knife-cut RAZOR-STRAIGHT reflective stripe boundaries across the vest!
    # 1. Two crisp horizontal 360-degree reflective bands (with bright lime fabric cleanly visible above/between/below!)
    for z_cut in [1.055, 1.096, 1.172, 1.213]:
        bisect_cut((tx, ty, z_cut), (0, 0, 1))
    # 2. Two vertical shoulder reflective stripes (front & back up over the shoulders)
    for x_cut in [tx - 0.122, tx - 0.078, tx + 0.078, tx + 0.122]:
        bisect_cut((x_cut, ty, 1.25), (1, 0, 0))
    # 3. Clean front center zipper strip
    for x_cut in [tx - 0.007, tx + 0.007]:
        bisect_cut((x_cut, ty, 1.15), (1, 0, 0))
    # 4. Crisp bottom dark trim hem
    bisect_cut((tx, ty, 1.006), (0, 0, 1))

    # Assign clean materials per face
    vest_obj.data.materials.clear()
    vest_obj.data.materials.append(mat_vest)   # slot 0: matte neon-lime vest
    vest_obj.data.materials.append(mat_refl)   # slot 1: silver reflective tape
    vest_obj.data.materials.append(mat_trim)   # slot 2: navy zipper & hem trim

    for f in bm.faces:
        c = f.calc_center_median()
        is_zip = (c.y < ty) and (abs(c.x - tx) <= 0.0072)
        is_hem = c.z <= 1.0065
        in_band1 = 1.055 <= c.z <= 1.096
        in_band2 = 1.172 <= c.z <= 1.213
        in_strap = (0.078 <= abs(c.x - tx) <= 0.122) and (c.z >= 1.213)
        if is_zip or is_hem:
            f.material_index = 2
        elif in_band1 or in_band2 or in_strap:
            f.material_index = 1
        else:
            f.material_index = 0

    bm.normal_update()
    bm.to_mesh(vest_obj.data)
    bm.free()

    # Solidify slightly outward so vest wraps smoothly over the shirt with zero z-fighting
    bpy.ops.object.select_all(action="DESELECT")
    vest_obj.select_set(True)
    bpy.context.view_layer.objects.active = vest_obj
    sol = vest_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.015
    sol.offset = 1.0
    bpy.ops.object.modifier_apply(modifier=sol.name)
    bpy.ops.object.shade_smooth()
    meshes.append(vest_obj)

# 2. Build detailed black-and-white striped Russian DPS baton seated cleanly inside his closed right fist!
baton_parts = []
rot_q = Vector((0, 0, 1)).rotation_difference(baton_dir)
# Center the black rubber handle grip right inside grip_pos
baton_base = grip_pos - baton_dir * 0.075

# Black rubber handle grip
bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.0155, depth=0.14)
grip = bpy.context.active_object
grip.location = baton_base + baton_dir * 0.07
grip.rotation_mode = "QUATERNION"
grip.rotation_quaternion = rot_q
grip.data.materials.append(mat_black)
baton_parts.append(grip)

# 6 crisp alternating white/black reflective baton segments (total ~0.46 m)
seg_len = 0.054
for bi in range(6):
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.0175, depth=seg_len)
    seg = bpy.context.active_object
    seg.location = baton_base + baton_dir * (0.14 + (bi + 0.5) * seg_len)
    seg.rotation_mode = "QUATERNION"
    seg.rotation_quaternion = rot_q
    seg.data.materials.append(mat_white if bi % 2 == 0 else mat_black)
    baton_parts.append(seg)

# Rounded tip cap
bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.0175)
tip = bpy.context.active_object
tip.location = baton_base + baton_dir * (0.14 + 6 * seg_len)
tip.data.materials.append(mat_black)
baton_parts.append(tip)

bpy.ops.object.select_all(action="DESELECT")
for bp in baton_parts:
    bp.select_set(True)
bpy.context.view_layer.objects.active = baton_parts[0]
bpy.ops.object.join()
baton_obj = bpy.context.active_object
baton_obj.name = "DPS_Baton"
bpy.ops.object.shade_smooth()
meshes.append(baton_obj)

# 3. Optimize geometry (decimate overly dense Body 13k -> ~4.2k) and downscale textures to 512px
if body_obj and len(body_obj.data.polygons) > 5000:
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    dec = body_obj.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.34
    bpy.ops.object.modifier_apply(modifier=dec.name)

for o in [top_obj, bottom_obj, hat_obj]:
    if not o:
        continue
    for m in o.data.materials:
        if m and m.use_nodes:
            bsdf = m.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.72

for img in bpy.data.images:
    w, h = img.size
    if max(w, h) > 512:
        s = 512.0 / max(w, h)
        img.scale(max(1, int(w * s)), max(1, int(h * s)))
        img.pack()

total_polys = sum(len(o.data.polygons) for o in meshes if o.type == "MESH")
print("TOTAL OFFICER POLYS:", total_polys, "MESHES:", len(meshes))

# Export clean GLB
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_materials="EXPORT",
    export_image_format="WEBP",
    export_image_quality=82,
)
print("EXPORTED:", OUT, f"{os.path.getsize(OUT)/1024:.1f} KB")

# Render 2-angle studio preview (Front-3/4 + Back-3/4)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = 768
scene.render.resolution_y = 768

world = bpy.data.worlds.new("Studio")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.45, 0.55, 0.68, 1.0)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
scene.world = world

bpy.ops.object.light_add(type="SUN", location=(2, -3, 4))
sun = bpy.context.active_object
sun.data.energy = 3.2
sun.rotation_euler = (math.radians(48), 0, math.radians(32))

bpy.ops.object.light_add(type="SUN", location=(-2, 3, 3))
rim = bpy.context.active_object
rim.data.energy = 1.6
rim.rotation_euler = (math.radians(55), 0, math.radians(-145))

bpy.ops.object.camera_add(location=(-0.95, -2.65, 1.38))
cam = bpy.context.active_object
scene.camera = cam

# Front-3/4
direction = Vector((-0.05, 0.0, 1.02)) - cam.location
cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
scene.render.filepath = PREVIEW_FRONT
bpy.ops.render.render(write_still=True)

# Back-3/4
cam.location = Vector((1.05, 2.55, 1.38))
direction = Vector((0.0, 0.0, 1.02)) - cam.location
cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
scene.render.filepath = PREVIEW_BACK
bpy.ops.render.render(write_still=True)

print("PREVIEWS RENDERED:", PREVIEW_FRONT, PREVIEW_BACK)
