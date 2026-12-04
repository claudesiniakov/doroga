"""
Adapt commercial-safe CC-BY artist-sculpted police cruiser ("Illinois '90 Police cruiser" by Daniel Zhabotinsky)
into a sleek Russian ДПС patrol cruiser (public/models/dps-patrol.glb) in Blender 4.5 (headless).

Features:
- Clean glossy white body paint with cobalt-blue Russian ДПС side stripes & roof/hood accents
- Split red/blue LED roof lightbar (PoliceRed / PoliceBlue materials wired in Three.js for live flashing!)
- Clean smoked glass, glowing headlights & ruby taillights, matte-black bullbar, forged wheels
- Merged static meshes by material for ultra-low draw calls (~10 draw calls total!)
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "sources", "dps-cruiser-ccby.glb"))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models", "dps-patrol.glb"))
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)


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


def world_bbox(obj):
    pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def bake_world_transform_to_mesh(obj):
    bpy.context.view_layer.update()
    m = obj.matrix_world.copy()
    obj.data = obj.data.copy()
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    obj.data.transform(m)
    obj.data.update()


def add_obj(name, mesh, mat, parent=None):
    o = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)
    if parent is not None:
        o.parent = parent
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    o.data.update()
    return o


def split_lightbar_by_x(obj, mat_red, mat_blue, mat_dark, parent):
    """Split lightbar into left RED, right BLUE, and center dark speaker housing."""
    src = obj.data
    buckets = [
        ("LightbarRed", mat_red, lambda cx: cx > 0.10),
        ("LightbarBlue", mat_blue, lambda cx: cx < -0.10),
        ("LightbarCenter", mat_dark, lambda cx: -0.10 <= cx <= 0.10),
    ]
    for name, mat, pred in buckets:
        bm = bmesh.new()
        bm.from_mesh(src)
        to_del = [f for f in bm.faces if not pred(f.calc_center_median().x)]
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        if len(bm.faces) > 0:
            m = bpy.data.meshes.new(name + "Mesh")
            bm.to_mesh(m)
            add_obj(name, m, mat, parent)
        bm.free()
    bpy.data.objects.remove(obj, do_unlink=True)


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

    # Remove US badges & US numberplates (we add Russian ДПС stripes & blue plates in Three.js)
    for o in list(meshes):
        if any(k in o.name for k in ("Badges", "Numberplate")):
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']

    # Orient (+Z forward in Three.js, +X left, +Y up), scale to realistic ~4.95 m sedan length, ground tires to y=0
    rot_z = Matrix.Rotation(-math.pi / 2.0, 4, 'Z')
    norm_mat = Matrix.Scale(0.95, 4) @ rot_z
    for o in meshes:
        o.data.transform(norm_mat)
        o.data.update()
    bpy.context.view_layer.update()

    wheel_objs = [o for o in meshes if "WheelStock_" in o.name]
    min_z = min(world_bbox(w)[0].z for w in wheel_objs)
    body_obj = next(o for o in meshes if "Illinois90_Body_Illinois90" in o.name)
    b_min, b_max = world_bbox(body_obj)
    ground_mat = Matrix.Translation(Vector((-(b_min.x + b_max.x) * 0.5, -(b_min.y + b_max.y) * 0.5, -min_z)))
    for o in meshes:
        o.data.transform(ground_mat)
        o.data.update()
    bpy.context.view_layer.update()

    # Print final Three.js dimensions for exact decal/plate placement
    all_pts = [Vector(c) for o in meshes for c in o.bound_box]
    print(f"DPS_BOUNDS_3JS: X=[{min(p.x for p in all_pts):.3f},{max(p.x for p in all_pts):.3f}] "
          f"Y=[{min(p.z for p in all_pts):.3f},{max(p.z for p in all_pts):.3f}] "
          f"Z=[{-max(p.y for p in all_pts):.3f},{-min(p.y for p in all_pts):.3f}]")

    # Named PBR materials wired in Three.js traffic-models.ts
    mat_paint = make_mat("PolicePaint", (0.94, 0.96, 0.98), metallic=0.12, roughness=0.18, coat=0.95, coat_rough=0.06)
    mat_glass = make_mat("PoliceGlass", (0.015, 0.025, 0.040), metallic=0.12, roughness=0.03, coat=1.0, alpha=0.88)
    mat_dark = make_mat("PoliceTrim", (0.022, 0.026, 0.032), metallic=0.15, roughness=0.58)
    mat_chrome = make_mat("PoliceChrome", (0.78, 0.82, 0.88), metallic=0.92, roughness=0.16)
    mat_head = make_mat("PoliceHead", (1.0, 0.98, 0.92), emission=(1.0, 0.96, 0.88), emission_strength=2.2)
    mat_tail = make_mat("PoliceTail", (0.55, 0.01, 0.01), emission=(0.95, 0.02, 0.02), emission_strength=1.4)
    mat_red = make_mat("PoliceRed", (0.5, 0.0, 0.0), emission=(1.0, 0.04, 0.02), emission_strength=1.5)
    mat_blue = make_mat("PoliceBlue", (0.0, 0.08, 0.55), emission=(0.08, 0.38, 1.0), emission_strength=1.5)

    root = bpy.data.objects.new("PoliceBody", None)
    bpy.context.collection.objects.link(root)

    for o in list(meshes):
        n = o.name
        if "Lightbar" in n:
            split_lightbar_by_x(o, mat_red, mat_blue, mat_dark, root)
            continue
        o.parent = root
        if any(k in n for k in ("_Body_Illinois", "_Hood_Illinois", "_Trunkdoor_Illinois", "_Bumper_front_Illinois", "_Bumper_rear_Illinois")):
            o.data.materials.clear()
            o.data.materials.append(mat_paint)
        elif any(k in n for k in ("Glass", "Windshield", "Taillights_glass")):
            if "Taillights_glass" in n:
                o.data.materials.clear()
                o.data.materials.append(mat_tail)
            else:
                o.data.materials.clear()
                o.data.materials.append(mat_glass)
        elif "Headlights" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_head)
        elif "Brakelights" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_tail)
        elif "Bullbar" in n or "Bottom" in n or "_inner_" in n or "SUSPENSION" in n or "Interior" in n or "Steering" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_dark)
        elif "Reverse" in n or "Blinkers" in n:
            o.data.materials.clear()
            o.data.materials.append(mat_chrome)
        # Wheels retain their clean tire/rim texture (downscaled to 512px below)

    # Merge static meshes sharing identical material for minimal draw calls!
    groups = {}
    for ch in list(root.children):
        if ch.type != 'MESH' or not ch.data.materials or len(ch.data.materials) != 1:
            continue
        mname = ch.data.materials[0].name
        groups.setdefault(mname, []).append(ch)
    for mname, objs in groups.items():
        if len(objs) < 2:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        objs[0].name = f"DPS_{mname}"

    # Optimize textures to 512px & purge unused materials/images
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
        export_jpeg_quality=82,
    )
    print(f"EXPORTED DPS GLB: {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB, meshes={len([o for o in bpy.data.objects if o.type == 'MESH'])})")


if __name__ == "__main__":
    main()
