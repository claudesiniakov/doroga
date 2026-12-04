"""
Build sculpted stylized painterly roadside environment kit (public/models/env-kit.glb) in Blender 4.5 (headless).

All props share ONE painted trim-sheet texture (public/env/arch-trim-sheet.webp) + linear vertex color tint/AO
(COLOR_0.rgb = tint/AO, COLOR_0.a = window glow emissive mask [>0.5] or snow-cap mask [0.0..0.49]):
- villa       : Sunlit Mediterranean white stucco villa with terracotta roof, shutters, balcony & deep slope plinth (Concept #1)
- cabin       : Cozy Alpine timber log chalet with thick snow-laden roof, chimney & warm glowing golden windows (Concept #3)
- stoneWall   : Terraced Mediterranean dry-stone retaining wall with coping stones & slope skirt (Concept #1)
- rock / rockLo / redRock : Smooth stylized multi-boulder coastal & forest rock clusters (Concepts #1, #2, #3)
- pergola     : Rustic beach timber shade pergola (Concept #1)
- lifeguard   : Iconic crimson coastal lifeguard tower on stilts with wooden stairs (Concept #1)
- lighthouse  : Rocky headland promontory with striped coastal lighthouse & warm glowing lantern (Concepts #1 & #3)
"""
import bpy
import math
import os
import random
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models", "env-kit.glb"))
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)

# Exact measured Blender UV bands for public/env/arch-trim-sheet.webp (v=1 top, v=0 bottom; flipY=false in Three.js)
UV_ROOF     = (0.02, 0.822, 0.98, 0.990)   # Band 1: Terracotta clay roof tiles
UV_STUCCO   = (0.02, 0.642, 0.98, 0.804)   # Band 2: Warm Mediterranean cream-white stucco
UV_LOGS     = (0.02, 0.452, 0.98, 0.618)   # Band 3: Alpine warm brown timber cabin logs
UV_STONE    = (0.02, 0.264, 0.98, 0.430)   # Band 4: Mediterranean dry-stone masonry
UV_WIN_MED  = (0.010, 0.022, 0.240, 0.230) # Band 5.1: Shuttered Mediterranean window
UV_WIN_GLOW = (0.260, 0.024, 0.490, 0.228) # Band 5.2: Warm glowing 4-pane winter cabin window
UV_ROCK     = (0.510, 0.018, 0.740, 0.238) # Band 5.3: Smooth stylized granite rock
UV_WOOD     = (0.760, 0.018, 0.990, 0.238) # Band 5.4: Warm stylized timber/bark
UV_SOLID    = (0.50, 0.72, 0.52, 0.74)     # Clean solid warm-white patch inside stucco band for tinted metal/snow/red paint


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h, mul=1.0, alpha=0.0):
    r = srgb_to_lin(((h >> 16) & 255) / 255.0) * mul
    g = srgb_to_lin(((h >> 8) & 255) / 255.0) * mul
    b = srgb_to_lin((h & 255) / 255.0) * mul
    return (min(2.0, r), min(2.0, g), min(2.0, b), alpha)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_shared_mat():
    m = bpy.data.materials.new(name="EnvTrimMat")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.84
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


class TrimMeshBuilder:
    """Builds clean UV-mapped trim-sheet geometry in Blender Z-up space (exported Y-up to Three.js)."""
    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.uvs = []
        self.colors = []
        self.smooth = []

    def add_quad(self, p0, p1, p2, p3, uv_rect, col=(1.0, 1.0, 1.0, 0.0), smooth=False,
                 u_rep=1.0, v_rep=1.0, rot_uv=False):
        u0, v0, u1, v1 = uv_rect
        # Clamp tiling safely within the trim band by subdividing or clamping u/v
        # Note: horizontal bands can safely wrap U? No, atlas has 5 bands, so clamp within [u0, u1]!
        u_hi = u0 + (u1 - u0) * min(1.0, u_rep)
        v_hi = v0 + (v1 - v0) * min(1.0, v_rep)
        uv_q = [(u0, v0), (u_hi, v0), (u_hi, v_hi), (u0, v_hi)]
        if rot_uv:
            uv_q = [uv_q[1], uv_q[2], uv_q[3], uv_q[0]]
        base = len(self.verts)
        for p in (p0, p1, p2, p3):
            self.verts.append(Vector(p))
            self.colors.append(col)
        self.faces.append((base, base + 1, base + 2, base + 3))
        self.uvs.append(tuple(uv_q))
        self.smooth.append(smooth)

    def add_tri(self, p0, p1, p2, uv_rect, col=(1.0, 1.0, 1.0, 0.0), smooth=False):
        u0, v0, u1, v1 = uv_rect
        base = len(self.verts)
        for p in (p0, p1, p2):
            self.verts.append(Vector(p))
            self.colors.append(col)
        self.faces.append((base, base + 1, base + 2))
        self.uvs.append(((u0, v0), (u1, v0), ((u0 + u1) * 0.5, v1)))
        self.smooth.append(smooth)

    def add_box(self, cx, cy, cz, sx, sy, sz, uv_side, uv_top=None,
                col=(1.0, 1.0, 1.0, 0.0), col_top=None, rot_z=0.0, rot_x=0.0, rot_y=0.0,
                skip_bottom=False, u_scale=1.0):
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        mat = Matrix.Translation((cx, cy, cz)) @ Euler((rot_x, rot_y, rot_z), 'XYZ').to_matrix().to_4x4()
        def pt(x, y, z): return mat @ Vector((x, y, z))
        c_top = col_top if col_top is not None else col
        u_top = uv_top if uv_top is not None else uv_side

        # Front (-Y), Back (+Y), Right (+X), Left (-X)
        self.add_quad(pt(-hx, -hy, -hz), pt(hx, -hy, -hz), pt(hx, -hy, hz), pt(-hx, -hy, hz), uv_side, col, u_rep=u_scale)
        self.add_quad(pt(hx, hy, -hz), pt(-hx, hy, -hz), pt(-hx, hy, hz), pt(hx, hy, hz), uv_side, col, u_rep=u_scale)
        self.add_quad(pt(hx, -hy, -hz), pt(hx, hy, -hz), pt(hx, hy, hz), pt(hx, -hy, hz), uv_side, col, u_rep=u_scale)
        self.add_quad(pt(-hx, hy, -hz), pt(-hx, -hy, -hz), pt(-hx, -hy, hz), pt(-hx, hy, hz), uv_side, col, u_rep=u_scale)
        # Top (+Z)
        self.add_quad(pt(-hx, -hy, hz), pt(hx, -hy, hz), pt(hx, hy, hz), pt(-hx, hy, hz), u_top, c_top)
        if not skip_bottom:
            self.add_quad(pt(-hx, hy, -hz), pt(hx, hy, -hz), pt(hx, -hy, -hz), pt(-hx, -hy, -hz), uv_side, col)

    def add_cylinder(self, cx, cy, z0, z1, r0, r1, segs, uv_rect, col=(1.0, 1.0, 1.0, 0.0), cap_top=True, smooth=True):
        u0, v0, u1, v1 = uv_rect
        for s in range(segs):
            a0 = (s / segs) * math.tau
            a1 = ((s + 1) / segs) * math.tau
            p00 = (cx + math.cos(a0) * r0, cy + math.sin(a0) * r0, z0)
            p10 = (cx + math.cos(a1) * r0, cy + math.sin(a1) * r0, z0)
            p11 = (cx + math.cos(a1) * r1, cy + math.sin(a1) * r1, z1)
            p01 = (cx + math.cos(a0) * r1, cy + math.sin(a0) * r1, z1)
            fa0, fa1 = s / segs, (s + 1) / segs
            sub_uv = (u0 + (u1 - u0) * fa0, v0, u0 + (u1 - u0) * fa1, v1)
            self.add_quad(p00, p10, p11, p01, sub_uv, col, smooth=smooth)
            if cap_top and r1 > 1e-4:
                self.add_tri(p01, p11, (cx, cy, z1), uv_rect, col, smooth=False)

    def add_gable_roof(self, cx, cy, z_base, width_x, depth_y, ridge_h, over_x, over_y,
                       uv_roof, uv_gable, col_roof, col_gable, snow_thick=0.0):
        """Pitched gabled roof along X axis with generous Mediterranean/Alpine overhangs."""
        hx = width_x * 0.5 + over_x
        hy = depth_y * 0.5 + over_y
        g_hx = width_x * 0.5
        g_hy = depth_y * 0.5
        t = 0.22  # roof slab thickness
        zt = z_base + ridge_h

        # Left (-Y) & Right (+Y) roof slopes (top faces)
        self.add_quad(
            (cx - hx, cy - hy, z_base), (cx + hx, cy - hy, z_base),
            (cx + hx, cy, zt), (cx - hx, cy, zt),
            uv_roof, col_roof
        )
        self.add_quad(
            (cx + hx, cy + hy, z_base), (cx - hx, cy + hy, z_base),
            (cx - hx, cy, zt), (cx + hx, cy, zt),
            uv_roof, col_roof
        )
        # Underside soffits so eaves look solid from low chase camera
        self.add_quad(
            (cx + hx, cy - hy, z_base - t), (cx - hx, cy - hy, z_base - t),
            (cx - hx, cy, zt - t), (cx + hx, cy, zt - t),
            UV_WOOD, hex_lin(0x6b4e38)
        )
        self.add_quad(
            (cx - hx, cy + hy, z_base - t), (cx + hx, cy + hy, z_base - t),
            (cx + hx, cy, zt - t), (cx - hx, cy, zt - t),
            UV_WOOD, hex_lin(0x6b4e38)
        )
        # Fascia edge trim along front/back eaves
        self.add_quad((cx - hx, cy - hy, z_base - t), (cx + hx, cy - hy, z_base - t), (cx + hx, cy - hy, z_base), (cx - hx, cy - hy, z_base), UV_WOOD, hex_lin(0x7c5a40))
        self.add_quad((cx + hx, cy + hy, z_base - t), (cx - hx, cy + hy, z_base - t), (cx - hx, cy + hy, z_base), (cx + hx, cy + hy, z_base), UV_WOOD, hex_lin(0x7c5a40))
        # Gable end triangles (wall infill)
        self.add_tri((cx - g_hx, cy - g_hy, z_base), (cx - g_hx, cy + g_hy, z_base), (cx - g_hx, cy, zt - 0.05), uv_gable, col_gable)
        self.add_tri((cx + g_hx, cy + g_hy, z_base), (cx + g_hx, cy - g_hy, z_base), (cx + g_hx, cy, zt - 0.05), uv_gable, col_gable)

        # Optional thick sculpted alpine snow cap on roof (for winter cabins!)
        if snow_thick > 0.01:
            sc = (0.95, 0.98, 1.03, 0.0)
            s_hx, s_hy = hx + 0.14, hy + 0.14
            self.add_quad(
                (cx - s_hx, cy - s_hy, z_base + snow_thick), (cx + s_hx, cy - s_hy, z_base + snow_thick),
                (cx + s_hx, cy, zt + snow_thick * 1.15), (cx - s_hx, cy, zt + snow_thick * 1.15),
                UV_SOLID, sc
            )
            self.add_quad(
                (cx + s_hx, cy + s_hy, z_base + snow_thick), (cx - s_hx, cy + s_hy, z_base + snow_thick),
                (cx - s_hx, cy, zt + snow_thick * 1.15), (cx + s_hx, cy, zt + snow_thick * 1.15),
                UV_SOLID, sc
            )
            # Thick snowy lip along eaves
            self.add_quad((cx - s_hx, cy - s_hy, z_base - 0.06), (cx + s_hx, cy - s_hy, z_base - 0.06), (cx + s_hx, cy - s_hy, z_base + snow_thick), (cx - s_hx, cy - s_hy, z_base + snow_thick), UV_SOLID, sc)
            self.add_quad((cx + s_hx, cy + s_hy, z_base - 0.06), (cx - s_hx, cy + s_hy, z_base - 0.06), (cx - s_hx, cy + s_hy, z_base + snow_thick), (cx + s_hx, cy + s_hy, z_base + snow_thick), UV_SOLID, sc)

    def add_stylized_boulder(self, cx, cy, cz, rx, ry, rz, seed=1, col=(1.0, 1.0, 1.0, 0.35), uv_rect=UV_ROCK, seg_u=8, seg_v=5):
        """Smooth stylized coastal/forest boulder with natural flattened bottom & crisp sculpted planes."""
        rng = random.Random(seed)
        # Generate smooth displaced UV-sphere rings
        u0, v0, u1, v1 = uv_rect
        rings = []
        for iv in range(seg_v + 1):
            phi = (iv / seg_v) * math.pi
            row = []
            for iu in range(seg_u + 1):
                theta = (iu / seg_u) * math.tau
                nx = math.sin(phi) * math.cos(theta)
                ny = math.sin(phi) * math.sin(theta)
                nz = math.cos(phi)
                # Deterministic low-frequency rock sculpting (no spiky noise!)
                bump = 1.0 + 0.16 * math.sin(nx * 2.6 + seed) * math.cos(ny * 2.3 - seed * 0.7) + 0.10 * math.cos(nz * 3.1 + nx * 1.9)
                px = cx + nx * rx * bump
                py = cy + ny * ry * bump
                pz = cz + nz * rz * bump
                # Flatten underside softly so boulder sits heavily in sand/soil
                if nz < -0.2:
                    pz = cz + (-0.2 + (nz + 0.2) * 0.45) * rz
                # Pack snowMask in alpha [0..0.45] for upward faces
                snow_a = max(0.0, min(0.45, (nz - 0.22) * 0.65)) if col[3] > 0.01 else 0.0
                shade = 0.84 + 0.20 * max(0.0, nz)
                c = (col[0] * shade, col[1] * shade, col[2] * shade, snow_a)
                uv = (u0 + (u1 - u0) * (iu / seg_u), v0 + (v1 - v0) * (iv / seg_v))
                row.append((Vector((px, py, pz)), uv, c))
            rings.append(row)

        for iv in range(seg_v):
            for iu in range(seg_u):
                p00, uv00, c00 = rings[iv][iu]
                p10, uv10, c10 = rings[iv][iu + 1]
                p11, uv11, c11 = rings[iv + 1][iu + 1]
                p01, uv01, c01 = rings[iv + 1][iu]
                base = len(self.verts)
                for p, c in ((p00, c00), (p01, c01), (p11, c11), (p10, c10)):
                    self.verts.append(p)
                    self.colors.append(c)
                self.faces.append((base, base + 1, base + 2, base + 3))
                self.uvs.append((uv00, uv01, uv11, uv10))
                self.smooth.append(True)

    def build_object(self, mat):
        mesh = bpy.data.meshes.new(self.name + "Mesh")
        mesh.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        mesh.update()

        uv_layer = mesh.uv_layers.new(name="UVMap")
        for poly, poly_uvs in zip(mesh.polygons, self.uvs):
            for loop_idx, uv in zip(poly.loop_indices, poly_uvs):
                uv_layer.data[loop_idx].uv = uv

        col_attr = mesh.color_attributes.new(name="Color", type='FLOAT_COLOR', domain='CORNER')
        for poly in mesh.polygons:
            for loop_idx in poly.loop_indices:
                v_idx = mesh.loops[loop_idx].vertex_index
                col_attr.data[loop_idx].color = self.colors[v_idx]

        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.update()

        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(mat)
        return obj


def build_med_villa(mat):
    """Warm white Mediterranean coastal villa with terracotta tiled roofs, shutters & deep slope plinth (Concept #1)."""
    b = TrimMeshBuilder("villa")
    stucco = (1.03, 1.01, 0.97, 0.0)
    roof_c = (1.04, 0.98, 0.94, 0.0)
    stone_c = (1.02, 0.99, 0.94, 0.0)
    win_c = (1.0, 1.0, 1.0, 0.0)

    # Deep dry-stone plinth foundation (-2.2m -> +0.65m) so villa NEVER floats on coastal hills!
    b.add_box(0.0, 0.0, -0.78, 10.6, 7.6, 2.86, UV_STONE, UV_STONE, stone_c, skip_bottom=True)

    # Main 2-story white stucco block (left/center)
    b.add_box(-1.1, 0.0, 3.35, 7.2, 6.4, 5.4, UV_STUCCO, UV_STUCCO, stucco, skip_bottom=True)
    b.add_gable_roof(-1.1, 0.0, 6.05, 7.2, 6.4, 1.95, 0.55, 0.55, UV_ROOF, UV_STUCCO, roof_c, stucco)

    # Stepped 1-story side wing with terrace (right) — iconic Mediterranean asymmetric massing!
    b.add_box(3.5, 0.35, 2.15, 3.4, 5.2, 3.0, UV_STUCCO, UV_STUCCO, stucco, skip_bottom=True)
    b.add_gable_roof(3.5, 0.35, 3.65, 3.4, 5.2, 1.25, 0.45, 0.45, UV_ROOF, UV_STUCCO, roof_c, stucco)

    # Warm terracotta chimney
    b.add_box(-2.8, 1.2, 7.45, 0.72, 0.72, 1.9, UV_STUCCO, UV_ROOF, (0.98, 0.94, 0.88, 0.0))

    # Shuttered Mediterranean windows on BOTH road-facing sides (-Y & +Y) and ends (-X & +X)
    def win_on_y(wx, wy, wz, face_sign, ww=1.45, wh=1.55):
        y = wy + face_sign * 0.04
        hw, hh = ww * 0.5, wh * 0.5
        if face_sign < 0:
            b.add_quad((wx - hw, y, wz - hh), (wx + hw, y, wz - hh), (wx + hw, y, wz + hh), (wx - hw, y, wz + hh), UV_WIN_MED, win_c)
        else:
            b.add_quad((wx + hw, y, wz - hh), (wx - hw, y, wz - hh), (wx - hw, y, wz + hh), (wx + hw, y, wz + hh), UV_WIN_MED, win_c)

    for s in (-1, 1):
        wy = s * 3.2
        win_on_y(-2.8, wy, 4.45, s)
        win_on_y(-0.2, wy, 4.45, s)
        win_on_y(-2.8, wy, 2.05, s)
        win_on_y(3.5, 0.35 + s * 2.6, 2.15, s, 1.35, 1.45)

    # End-wall windows (+X and -X)
    for sx, x_pos in ((-1, -4.74), (1, 5.24)):
        y_off = 0.0 if sx < 0 else 0.35
        wz = 4.35 if sx < 0 else 2.15
        hw, hh = 0.68, 0.75
        if sx < 0:
            b.add_quad((x_pos, y_off + hw, wz - hh), (x_pos, y_off - hw, wz - hh), (x_pos, y_off - hw, wz + hh), (x_pos, y_off + hw, wz + hh), UV_WIN_MED, win_c)
        else:
            b.add_quad((x_pos, y_off - hw, wz - hh), (x_pos, y_off + hw, wz - hh), (x_pos, y_off + hw, wz + hh), (x_pos, y_off - hw, wz + hh), UV_WIN_MED, win_c)

    # Cozy timber door on front
    b.add_box(-0.2, -3.22, 1.68, 1.15, 0.08, 2.1, UV_WOOD, UV_WOOD, hex_lin(0x885c3e))
    return b.build_object(mat)


def build_winter_cabin(mat):
    """Cozy Alpine timber log chalet with thick snowy gabled roof, chimney & warm glowing golden windows (Concept #3)."""
    b = TrimMeshBuilder("cabin")
    logs_c = (1.02, 0.98, 0.94, 0.0)
    stone_c = (0.92, 0.94, 0.98, 0.0)
    # Alpha = 1.0 marks glowing warm golden winter cabin windows in envTrimMat shader!
    glow_c = (1.12, 1.04, 0.92, 1.0)

    # Deep stone foundation (-2.2m -> +0.5m)
    b.add_box(0.0, 0.0, -0.85, 9.4, 7.2, 2.7, UV_STONE, UV_STONE, stone_c, skip_bottom=True)

    # Main warm honey-brown timber log chalet body
    b.add_box(0.0, 0.0, 2.45, 8.8, 6.6, 3.9, UV_LOGS, UV_LOGS, logs_c, skip_bottom=True)

    # Steep alpine roof with thick sculpted snow blanket!
    b.add_gable_roof(0.0, 0.0, 4.40, 8.8, 6.6, 2.55, 0.72, 0.75, UV_ROOF, UV_LOGS, (0.85, 0.80, 0.78, 0.0), logs_c, snow_thick=0.38)

    # Stone chimney rising cleanly through the snow roof
    b.add_box(-2.1, 1.35, 6.45, 0.92, 0.92, 2.4, UV_STONE, UV_SOLID, stone_c, col_top=(0.95, 0.98, 1.02, 0.0))

    # Warm glowing golden 4-pane windows on all sides!
    def glow_win_y(wx, wy, wz, face_sign, ww=1.42, wh=1.32):
        y = wy + face_sign * 0.05
        hw, hh = ww * 0.5, wh * 0.5
        if face_sign < 0:
            b.add_quad((wx - hw, y, wz - hh), (wx + hw, y, wz - hh), (wx + hw, y, wz + hh), (wx - hw, y, wz + hh), UV_WIN_GLOW, glow_c)
        else:
            b.add_quad((wx + hw, y, wz - hh), (wx - hw, y, wz - hh), (wx - hw, y, wz + hh), (wx + hw, y, wz + hh), UV_WIN_GLOW, glow_c)

    for s in (-1, 1):
        wy = s * 3.3
        glow_win_y(-2.4, wy, 2.35, s)
        glow_win_y(2.4, wy, 2.35, s)
        if s > 0:
            glow_win_y(0.0, wy, 2.35, s)
    # Cozy timber door on front
    b.add_box(0.0, -3.33, 1.65, 1.25, 0.10, 2.25, UV_WOOD, UV_WOOD, hex_lin(0x6e472b))
    # Gable end glowing windows (-X and +X)
    for sx, x_pos in ((-1, -4.45), (1, 4.45)):
        for (wy, wz, hw, hh) in ((-1.35, 2.35, 0.65, 0.62), (1.35, 2.35, 0.65, 0.62), (0.0, 5.25, 0.55, 0.52)):
            if sx < 0:
                b.add_quad((x_pos, wy + hw, wz - hh), (x_pos, wy - hw, wz - hh), (x_pos, wy - hw, wz + hh), (x_pos, wy + hw, wz + hh), UV_WIN_GLOW, glow_c)
            else:
                b.add_quad((x_pos, wy - hw, wz - hh), (x_pos, wy + hw, wz - hh), (x_pos, wy + hw, wz + hh), (x_pos, wy - hw, wz + hh), UV_WIN_GLOW, glow_c)

    return b.build_object(mat)


def build_stone_wall(mat):
    """Terraced Mediterranean dry-stone retaining wall (Concept #1 — extends along Y in Blender / Z in Three.js!)."""
    b = TrimMeshBuilder("stoneWall")
    # Note: scatter.ts aligns local +Z (Three.js) = local -Y (Blender) along road forward!
    # Main textured limestone wall body with deep slope skirt (-1.2m -> +1.55m)
    b.add_box(0.0, 0.0, 0.18, 0.85, 8.2, 2.75, UV_STONE, UV_STONE, (1.04, 1.01, 0.95, 0.25), skip_bottom=True)
    # Flat warm limestone coping slabs along top
    b.add_box(0.0, 0.0, 1.62, 1.02, 8.32, 0.20, UV_ROCK, UV_ROCK, (1.14, 1.08, 0.96, 0.42))
    # Subtle stone buttress pilasters
    for y in (-3.6, 0.0, 3.6):
        b.add_box(0.0, y, 0.22, 1.04, 0.52, 2.82, UV_STONE, UV_ROCK, (0.98, 0.95, 0.90, 0.28), skip_bottom=True)
    return b.build_object(mat)


def build_rock_cluster(mat, name, tint, seed, lo=False):
    """Sculpted smooth stylized multi-boulder cluster (Concepts #1, #2, #3)."""
    b = TrimMeshBuilder(name)
    su, sv = (6, 4) if lo else (9, 6)
    # Main rounded hero boulder
    b.add_stylized_boulder(0.0, 0.0, 0.48, 1.55, 1.25, 0.92, seed=seed, col=(*tint, 0.40), seg_u=su, seg_v=sv)
    if not lo:
        # Companion nested side stone for natural geological grouping
        b.add_stylized_boulder(1.18, 0.52, 0.28, 0.88, 0.78, 0.58, seed=seed + 17, col=(tint[0] * 0.94, tint[1] * 0.94, tint[2] * 0.95, 0.36), seg_u=7, seg_v=5)
        b.add_stylized_boulder(-1.02, -0.45, 0.22, 0.68, 0.62, 0.44, seed=seed + 31, col=(tint[0] * 1.04, tint[1] * 1.02, tint[2] * 0.98, 0.34), seg_u=6, seg_v=4)
    return b.build_object(mat)


def build_pergola(mat):
    """Rustic coastal beach timber shade pergola (Concept #1)."""
    b = TrimMeshBuilder("pergola")
    wood = (1.42, 1.20, 0.94, 0.0)
    wood_d = (1.22, 1.02, 0.80, 0.0)
    # 6 sturdy wooden posts embedded cleanly in sand (-0.6m -> +2.85m)
    for x in (-1.45, 1.45):
        for y in (-3.0, 0.0, 3.0):
            b.add_box(x, y, 1.12, 0.18, 0.18, 3.45, UV_WOOD, UV_WOOD, wood_d, skip_bottom=True)
    # Longitudinal top header beams
    for x in (-1.45, 1.45):
        b.add_box(x, 0.0, 2.86, 0.20, 6.7, 0.22, UV_WOOD, UV_WOOD, wood)
    # Transverse rafters creating crisp golden-hour striped shadows on beach sand!
    for i in range(11):
        y = -3.15 + i * 0.63
        b.add_box(0.0, y, 3.02, 3.55, 0.11, 0.14, UV_WOOD, UV_WOOD, wood)
    return b.build_object(mat)


def build_lifeguard(mat):
    """Iconic crimson-red beach lifeguard tower on wooden stilts with stairs (Concept #1)."""
    b = TrimMeshBuilder("lifeguard")
    red = hex_lin(0xc93528)
    red_roof = hex_lin(0xae271c)
    white = hex_lin(0xf4efe4)
    wood = (1.04, 0.94, 0.80, 0.0)
    glass = hex_lin(0x284760)

    # 4 sturdy timber stilts (-0.6m -> +2.4m)
    for x in (-1.0, 1.0):
        for y in (-1.0, 1.0):
            b.add_box(x, y, 0.90, 0.15, 0.15, 3.0, UV_WOOD, UV_WOOD, wood, skip_bottom=True)
    # Cross-bracing struts
    b.add_box(0.0, -1.0, 1.25, 2.2, 0.07, 0.10, UV_WOOD, UV_WOOD, wood, rot_y=0.58)
    b.add_box(0.0, 1.0, 1.25, 2.2, 0.07, 0.10, UV_WOOD, UV_WOOD, wood, rot_y=-0.58)
    # Deck platform & perimeter handrail
    b.add_box(0.0, 0.0, 2.42, 2.75, 2.75, 0.16, UV_WOOD, UV_WOOD, wood)
    for x in (-1.28, 1.28):
        b.add_box(x, 0.0, 3.12, 0.08, 2.65, 0.08, UV_SOLID, UV_SOLID, white)
    b.add_box(0.0, 1.28, 3.12, 2.65, 0.08, 0.08, UV_SOLID, UV_SOLID, white)
    # Red cabin booth with panoramic tinted lookout window
    b.add_box(0.0, -0.15, 3.35, 1.95, 1.85, 1.75, UV_SOLID, UV_SOLID, red)
    b.add_box(0.0, -0.15, 3.62, 2.00, 1.90, 0.62, UV_SOLID, UV_SOLID, glass)
    # Crisp overhanging gable roof
    b.add_gable_roof(0.0, -0.15, 4.24, 2.05, 1.95, 0.72, 0.35, 0.35, UV_SOLID, UV_SOLID, red_roof, red)
    # Wooden access stairs descending cleanly to sand
    for step in range(7):
        t = step / 6.0
        b.add_box(0.0, 1.35 + t * 1.95, 2.30 - t * 2.15, 0.88, 0.24, 0.07, UV_WOOD, UV_WOOD, wood)
    for sx in (-0.44, 0.44):
        b.add_box(sx, 2.32, 1.22, 0.07, 2.95, 0.14, UV_WOOD, UV_WOOD, wood, rot_x=-0.82)
    return b.build_object(mat)


def build_lighthouse(mat):
    """Coastal headland promontory + iconic striped red-and-white lighthouse (Concepts #1 & #3)."""
    b = TrimMeshBuilder("lighthouse")
    # Broad natural rocky headland island extending below sea level
    b.add_stylized_boulder(0.0, 0.0, 1.2, 8.8, 7.6, 4.2, seed=808, col=(0.94, 0.90, 0.85, 0.42), seg_u=11, seg_v=6)
    b.add_stylized_boulder(-6.2, 2.4, 0.3, 4.6, 3.8, 2.4, seed=819, col=(0.88, 0.85, 0.82, 0.38), seg_u=8, seg_v=5)
    b.add_stylized_boulder(5.6, -2.1, 0.2, 4.2, 3.5, 2.1, seed=827, col=(0.90, 0.87, 0.83, 0.38), seg_u=8, seg_v=5)

    # Tapered striped lighthouse tower (5 alternating white / crimson-red bands)
    white = hex_lin(0xf5f2eb)
    red = hex_lin(0xc73024)
    dark = hex_lin(0x28323e)
    glow = (1.35, 1.15, 0.72, 1.0)  # warm glowing lantern room!

    base_z = 4.5
    bands = [
        (0.0, 2.8, 2.05, 1.80, white),
        (2.8, 5.4, 1.80, 1.56, red),
        (5.4, 8.0, 1.56, 1.34, white),
        (8.0, 10.6, 1.34, 1.14, red),
        (10.6, 13.0, 1.14, 0.98, white),
    ]
    for z0, z1, r0, r1, c in bands:
        b.add_cylinder(0.0, 0.0, base_z + z0, base_z + z1, r0, r1, 14, UV_SOLID, c, cap_top=False, smooth=True)

    # Gallery deck + warm glowing glass lantern + crimson conical dome
    gz = base_z + 13.0
    b.add_cylinder(0.0, 0.0, gz, gz + 0.38, 1.38, 1.38, 14, UV_SOLID, dark, cap_top=True, smooth=False)
    b.add_cylinder(0.0, 0.0, gz + 0.38, gz + 2.05, 0.88, 0.88, 12, UV_SOLID, glow, cap_top=False, smooth=True)
    b.add_cylinder(0.0, 0.0, gz + 2.05, gz + 3.45, 1.05, 0.04, 12, UV_SOLID, red, cap_top=False, smooth=True)
    return b.build_object(mat)


def main():
    clear_scene()
    mat = create_shared_mat()

    objs = [
        build_med_villa(mat),
        build_winter_cabin(mat),
        build_stone_wall(mat),
        build_rock_cluster(mat, "rock", tint=(0.98, 0.95, 0.90), seed=501, lo=False),
        build_rock_cluster(mat, "rockLo", tint=(0.98, 0.95, 0.90), seed=501, lo=True),
        build_rock_cluster(mat, "redRock", tint=(1.18, 0.72, 0.50), seed=609, lo=False),
        build_pergola(mat),
        build_lifeguard(mat),
        build_lighthouse(mat),
    ]

    for o in objs:
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print(f"  {o.name:12s}: {len(o.data.vertices):4d} verts, {tris:4d} tris")

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format='GLB',
        use_selection=False,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_attributes=True,
        export_materials='NONE',
        export_apply=True,
    )
    print(f"EXPORTED {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
