"""
Build stylized painterly bent-normal foliage kit (public/models/foliage-kit.glb) in Blender 4.5 (headless).

Every tree/bush combines:
1) Tapered, slightly organic sculpted trunk & branches mapped to the 16x16 white swatch at UV (0.008, 0.992)
   and painted via linear vertex colors (COLOR_0) — including striped white-and-charcoal birch bark!
2) Layered painterly foliage cards mapped to public/env/foliage-atlas.webp quadrants (TL=Mediterranean Stone Pine,
   TR=Alpine Spruce, BL=Birch/Oak Leaves, BR=Flowering Coastal Shrub & Beach Grass) with CUSTOM BENT NORMALS
   radiating smoothly from each canopy volume center so sunlight wraps like a Ghibli/Firewatch painting!

Single shared material & 1 InstancedMesh draw call per species in Three.js!
"""
import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_PATH = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models", "foliage-kit.glb"))
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)

# Blender UV quadrants (v=1 is top of image, exported to glTF with v'=1-v so Three.js flipY=false matches 1:1!)
UV_WHITE = (0.008, 0.992)
UV_PINE  = (0.022, 0.515, 0.482, 0.968)   # Top-Left: Mediterranean umbrella stone-pine puff
UV_SPRUCE = (0.515, 0.520, 0.982, 0.975)  # Top-Right: Ruffled alpine spruce silhouette
UV_LEAF  = (0.032, 0.032, 0.472, 0.472)   # Bottom-Left: Airy birch/oak leaf cluster
UV_BUSH  = (0.512, 0.032, 0.975, 0.468)   # Bottom-Right: Coastal flowering shrub & grass
UV_GRASS = (0.515, 0.035, 0.960, 0.295)   # Lower half of BR: curved coastal grass blades


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h, mul=1.0):
    r = srgb_to_lin(((h >> 16) & 255) / 255.0) * mul
    g = srgb_to_lin(((h >> 8) & 255) / 255.0) * mul
    b = srgb_to_lin((h & 255) / 255.0) * mul
    return (min(2.0, r), min(2.0, g), min(2.0, b), 1.0)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def create_shared_mat():
    m = bpy.data.materials.new(name="FoliageSharedMat")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


class FoliageMeshBuilder:
    """Accumulates trunk geometry + bent-normal foliage cards into one clean Blender mesh."""
    def __init__(self, name):
        self.name = name
        self.verts = []     # list of Vector (Blender coords: X=right, Y=depth, Z=up)
        self.normals = []   # custom per-vertex normals
        self.faces = []     # list of tuples of 3 or 4 vertex indices
        self.uvs = []       # per-face list of (u, v) tuples
        self.colors = []    # per-vertex RGBA linear color (A stores snowMask: 0=trunk, 0.3..1.0=canopy snow!)

    def _add_v(self, pos, normal, col):
        idx = len(self.verts)
        self.verts.append(Vector(pos))
        n = Vector(normal)
        if n.length_squared < 1e-8:
            n = Vector((0, 0, 1))
        else:
            n.normalize()
        self.normals.append(n)
        self.colors.append(col)
        return idx

    def add_trunk_segment(self, p0, p1, r0, r1, segs=6, color_fn=None):
        """Tapered cylinder segment between p0 and p1 in Blender Z-up space."""
        p0, p1 = Vector(p0), Vector(p1)
        axis = p1 - p0
        length = axis.length
        if length < 1e-4:
            return
        z_dir = axis.normalized()
        ref = Vector((1, 0, 0)) if abs(z_dir.x) < 0.9 else Vector((0, 1, 0))
        x_dir = z_dir.cross(ref).normalized()
        y_dir = z_dir.cross(x_dir).normalized()

        ring0, ring1 = [], []
        for s in range(segs):
            ang = (s / segs) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            radial = x_dir * ca + y_dir * sa
            v0 = p0 + radial * r0
            v1 = p1 + radial * r1
            c0 = color_fn(v0, 0.0, s) if color_fn else hex_lin(0x6e4d37)
            c1 = color_fn(v1, 1.0, s) if color_fn else hex_lin(0x7c5840)
            # Store snowMask = 0.0 in color alpha for trunks!
            ring0.append(self._add_v(v0, radial, (c0[0], c0[1], c0[2], 0.0)))
            ring1.append(self._add_v(v1, radial, (c1[0], c1[1], c1[2], 0.0)))

        for s in range(segs):
            sn = (s + 1) % segs
            self.faces.append((ring0[s], ring0[sn], ring1[sn], ring1[s]))
            self.uvs.append((UV_WHITE, UV_WHITE, UV_WHITE, UV_WHITE))

    def add_curved_trunk(self, pts_radii, segs=6, color_fn=None):
        """Multi-ring organic curved trunk from list of (Vector, radius)."""
        rings = []
        n_pts = len(pts_radii)
        for idx, (pt, rad) in enumerate(pts_radii):
            pt = Vector(pt)
            if idx == 0:
                t = (Vector(pts_radii[1][0]) - pt).normalized()
            elif idx == n_pts - 1:
                t = (pt - Vector(pts_radii[idx - 1][0])).normalized()
            else:
                t = (Vector(pts_radii[idx + 1][0]) - Vector(pts_radii[idx - 1][0])).normalized()
            ref = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
            x_dir = t.cross(ref).normalized()
            y_dir = t.cross(x_dir).normalized()
            frac = idx / max(1, n_pts - 1)
            ring = []
            for s in range(segs):
                ang = (s / segs) * math.tau
                radial = x_dir * math.cos(ang) + y_dir * math.sin(ang)
                v = pt + radial * rad
                c = color_fn(v, frac, s) if color_fn else hex_lin(0x75523b)
                ring.append(self._add_v(v, radial, (c[0], c[1], c[2], 0.0)))
            rings.append(ring)

        for r_i in range(n_pts - 1):
            r0, r1 = rings[r_i], rings[r_i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                self.faces.append((r0[s], r0[sn], r1[sn], r1[s]))
                self.uvs.append((UV_WHITE, UV_WHITE, UV_WHITE, UV_WHITE))

    def add_card(self, center, width, height, rot_euler, uv_rect, normal_center,
                 dome=0.0, tint=(1.0, 1.0, 1.0), ao_bottom=0.78, ao_top=1.08,
                 snow_weight=1.0, normal_up_bias=0.45, flip_u=False):
        """
        Adds a slightly domed (optional 2x2) or flat quad foliage card with CUSTOM BENT NORMALS
        pointing radially from normal_center + upward bias for painterly Ghibli/Firewatch lighting!
        """
        u0, v0, u1, v1 = uv_rect
        if flip_u:
            u0, u1 = u1, u0
        mat = Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
        c_vec = Vector(center)
        n_cen = Vector(normal_center)

        if abs(dome) > 1e-4:
            # 3x3 gentle curved leaf card (4 quads) — never looks razor-flat from side angles!
            grid = []
            for iy in range(3):
                fy = iy / 2.0
                row = []
                for ix in range(3):
                    fx = ix / 2.0
                    lx = (fx - 0.5) * width
                    lz = (fy - 0.5) * height
                    # Parabolic cup bulge along local +Y
                    r2 = ((fx - 0.5) * 2.0) ** 2 + ((fy - 0.5) * 2.0) ** 2
                    ly = dome * max(0.0, 1.0 - 0.5 * r2)
                    wp = c_vec + (mat @ Vector((lx, ly, lz)))
                    n = (wp - n_cen)
                    if n.length_squared < 1e-6:
                        n = Vector((0, 0, 1))
                    else:
                        n.normalize()
                    n = (n + Vector((0, 0, normal_up_bias))).normalized()
                    ao = ao_bottom + (ao_top - ao_bottom) * fy
                    # Snow clings mostly to upper-facing parts of cards
                    sn = max(0.0, min(1.0, (n.z * 0.85 + fy * 0.35 - 0.12) * snow_weight))
                    col = (tint[0] * ao, tint[1] * ao, tint[2] * ao, sn)
                    row.append((self._add_v(wp, n, col), (u0 + (u1 - u0) * fx, v0 + (v1 - v0) * fy)))
                grid.append(row)
            for iy in range(2):
                for ix in range(2):
                    v00, uv00 = grid[iy][ix]
                    v10, uv10 = grid[iy][ix + 1]
                    v11, uv11 = grid[iy + 1][ix + 1]
                    v01, uv01 = grid[iy + 1][ix]
                    self.faces.append((v00, v10, v11, v01))
                    self.uvs.append((uv00, uv10, uv11, uv01))
        else:
            # Lightweight 1-quad card (2 triangles)
            corners = [(-0.5, 0.0), (0.5, 0.0), (0.5, 1.0), (-0.5, 1.0)]
            uv_c = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            idxs = []
            for (fx, fy) in corners:
                lx = fx * width
                lz = (fy - 0.5) * height
                wp = c_vec + (mat @ Vector((lx, 0.0, lz)))
                n = (wp - n_cen)
                if n.length_squared < 1e-6:
                    n = Vector((0, 0, 1))
                else:
                    n.normalize()
                n = (n + Vector((0, 0, normal_up_bias))).normalized()
                ao = ao_bottom + (ao_top - ao_bottom) * fy
                sn = max(0.0, min(1.0, (n.z * 0.85 + fy * 0.35 - 0.12) * snow_weight))
                col = (tint[0] * ao, tint[1] * ao, tint[2] * ao, sn)
                idxs.append(self._add_v(wp, n, col))
            self.faces.append(tuple(idxs))
            self.uvs.append(tuple(uv_c))

    def build_object(self, shared_mat):
        mesh = bpy.data.meshes.new(self.name + "Mesh")
        mesh.from_pydata([tuple(v) for v in self.verts], [], self.faces)
        mesh.update()

        # UV layer
        uv_layer = mesh.uv_layers.new(name="UVMap")
        for poly, poly_uvs in zip(mesh.polygons, self.uvs):
            for loop_idx, uv in zip(poly.loop_indices, poly_uvs):
                uv_layer.data[loop_idx].uv = uv

        # Color attribute (RGBA float — R,G,B = tint/AO/bark; A = snowMask!)
        col_attr = mesh.color_attributes.new(name="Color", type='FLOAT_COLOR', domain='CORNER')
        for poly in mesh.polygons:
            for loop_idx in poly.loop_indices:
                v_idx = mesh.loops[loop_idx].vertex_index
                col_attr.data[loop_idx].color = self.colors[v_idx]

        # Custom bent normals per loop (preserved cleanly by Blender 4.5 glTF exporter!)
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        loop_normals = [self.normals[loop.vertex_index] for loop in mesh.loops]
        mesh.normals_split_custom_set(loop_normals)
        mesh.update()

        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(shared_mat)
        return obj


def build_med_pine(mat, lo=False):
    """Iconic Mediterranean Umbrella Stone Pine (Solnechnaya Bukhta Concept #1)."""
    b = FoliageMeshBuilder("pineLo" if lo else "pine")
    rng = random.Random(101)

    def pine_bark(v, frac, s):
        return hex_lin(0x835a3d, 0.78 + 0.35 * frac + (s % 2) * 0.05)

    # Gently curved tall trunk (0m -> 6.8m)
    b.add_curved_trunk([
        ((0.0, 0.0, -0.25), 0.30),
        ((0.10, -0.05, 2.2), 0.22),
        ((0.18, 0.08, 4.7), 0.16),
        ((0.08, 0.04, 6.7), 0.11),
    ], segs=5 if lo else 7, color_fn=pine_bark)

    if not lo:
        # 4 graceful spreading upper branches supporting the umbrella canopy
        for i in range(4):
            a = i * (math.tau / 4.0) + 0.35
            b.add_trunk_segment(
                (0.08, 0.04, 5.75),
                (0.08 + math.cos(a) * 1.95, 0.04 + math.sin(a) * 1.95, 7.25 + (i % 2) * 0.25),
                0.095, 0.045, segs=5, color_fn=pine_bark
            )

    # Broad sculpted umbrella crown (flat layered painterly puffs, NOT a ball!)
    n_cen = (0.08, 0.04, 6.55)
    ring_count = 4 if lo else 8
    for i in range(ring_count):
        a = (i / ring_count) * math.tau + 0.22
        r = 1.65 + (i % 2) * 0.55
        cx = 0.08 + math.cos(a) * r
        cy = 0.04 + math.sin(a) * r
        cz = 7.45 + (i % 2) * 0.38
        w = 3.55 if lo else 3.25 + rng.uniform(-0.25, 0.35)
        h = 2.05 if lo else 1.95 + rng.uniform(-0.15, 0.22)
        # Cards tilt slightly outward like an umbrella rim
        b.add_card(
            (cx, cy, cz), w, h,
            (math.radians(18), math.radians(rng.uniform(-8, 8)), a + math.pi * 0.5),
            UV_PINE, n_cen, dome=0.0 if lo else 0.42,
            tint=(1.04, 1.03, 0.96), ao_bottom=0.76, ao_top=1.10,
            snow_weight=0.85, normal_up_bias=0.65, flip_u=(i % 2 == 1)
        )
    # Central upper crown cap cards (gives lush silhouette from highway chase cam AND slightly above)
    cap_angles = [0.0, math.pi / 2.0] if lo else [0.1, 1.15, 2.25]
    for i, a in enumerate(cap_angles):
        b.add_card(
            (0.08 + math.cos(a) * 0.35, 0.04 + math.sin(a) * 0.35, 8.25 + i * 0.18),
            4.3, 2.25,
            (math.radians(28), 0.0, a),
            UV_PINE, n_cen, dome=0.0 if lo else 0.50,
            tint=(1.08, 1.06, 0.95), ao_bottom=0.84, ao_top=1.14,
            snow_weight=1.0, normal_up_bias=0.85, flip_u=(i % 2 == 1)
        )
    if not lo:
        # Horizontal umbrella top-cap so canopy never looks hollow from raised road slopes
        b.add_card(
            (0.08, 0.04, 8.65), 4.6, 4.2,
            (math.radians(82), 0.0, 0.4),
            UV_PINE, n_cen, dome=0.45,
            tint=(1.10, 1.08, 0.94), ao_bottom=0.92, ao_top=1.14,
            snow_weight=1.0, normal_up_bias=1.0
        )
    return b.build_object(mat)


def build_alpine_spruce(mat, lo=False):
    """Lush layered feathery Alpine/Forest Spruce (Concepts #2 & #3 — ZERO geometric cones!)."""
    b = FoliageMeshBuilder("spruceLo" if lo else "spruce")

    def spruce_bark(v, frac, s):
        return hex_lin(0x523928, 0.8 + 0.25 * frac)

    # Sturdy lower trunk peeking below the lowest boughs
    b.add_curved_trunk([
        ((0.0, 0.0, -0.3), 0.28),
        ((0.0, 0.0, 2.5), 0.18),
        ((0.0, 0.0, 7.2), 0.08),
    ], segs=5 if lo else 6, color_fn=spruce_bark)

    n_cen = (0.0, 0.0, 4.2)
    # Primary crossed vertical ruffled-spruce silhouette planes (3 planes at 0/60/120 deg; 2 for Lo)
    planes = 2 if lo else 3
    for i in range(planes):
        ang = (i / planes) * math.pi + 0.18
        b.add_card(
            (0.0, 0.0, 6.2), 6.2, 9.6,
            (0.0, 0.0, ang),
            UV_SPRUCE, n_cen, dome=0.0 if lo else 0.28,
            tint=(0.98, 1.02, 0.96), ao_bottom=0.72, ao_top=1.12,
            snow_weight=1.15, normal_up_bias=0.60, flip_u=(i % 2 == 1)
        )

    if not lo:
        # 2 rings of gently drooping 3D bough-skirt cards for lush cylindrical parallax & snowy ledges in winter!
        for tier_idx, (tz, rad, cw, ch, tilt) in enumerate([
            (2.8, 1.45, 3.6, 3.2, 34),
            (5.5, 1.05, 2.9, 2.7, 30),
            (7.8, 0.62, 2.1, 2.1, 26),
        ]):
            cnt = 5 if tier_idx < 2 else 4
            for k in range(cnt):
                a = (k / cnt) * math.tau + tier_idx * 0.62
                b.add_card(
                    (math.cos(a) * rad, math.sin(a) * rad, tz), cw, ch,
                    (math.radians(tilt), 0.0, a + math.pi * 0.5),
                    UV_SPRUCE, (0.0, 0.0, tz - 0.9), dome=0.22,
                    tint=(0.96, 1.01, 0.95), ao_bottom=0.74, ao_top=1.10,
                    snow_weight=1.2, normal_up_bias=0.75, flip_u=(k % 2 == 1)
                )
    return b.build_object(mat)


def build_cypress(mat):
    """Slender Mediterranean Cypress (Concept #1)."""
    b = FoliageMeshBuilder("cypress")

    def bark(v, frac, s):
        return hex_lin(0x57402e, 0.85 + 0.2 * frac)

    b.add_trunk_segment((0, 0, -0.25), (0, 0, 2.0), 0.14, 0.09, segs=6, color_fn=bark)

    # Tall narrow emerald-olive column from stacked sculpted pine-puff cards
    tiers = [
        (2.4, 1.75, 2.4),
        (4.1, 1.95, 2.6),
        (5.9, 1.65, 2.5),
        (7.5, 1.25, 2.2),
        (8.9, 0.80, 1.7),
    ]
    n_cen = (0.0, 0.0, 4.8)
    for ti, (cz, w, h) in enumerate(tiers):
        for k in range(2):
            ang = k * (math.pi / 2.0) + ti * 0.55
            # Deep lush Mediterranean cypress emerald tint
            b.add_card(
                (0.0, 0.0, cz), w, h,
                (0.0, 0.0, ang),
                UV_PINE, n_cen, dome=0.18,
                tint=(0.64, 0.84, 0.62), ao_bottom=0.74, ao_top=1.08,
                snow_weight=0.9, normal_up_bias=0.45, flip_u=(k == 1)
            )
    return b.build_object(mat)


def build_birch(mat, lo=False):
    """Iconic White-Bark Forest Birch with horizontal charcoal lenticels & airy sunlit crown (Concept #2)."""
    b = FoliageMeshBuilder("birchLo" if lo else "birch")
    rng = random.Random(303)

    def birch_bark(v, frac, s):
        # Crisp bright silver-white birch bark with dark horizontal stripes & dark base
        if frac < 0.09:
            return hex_lin(0x3a342e)
        band = math.sin(v.z * 9.5 + s * 1.4) + math.sin(v.z * 21.0 - s * 2.1) * 0.65
        if band > 1.05:
            return hex_lin(0x2d2926)
        return hex_lin(0xf0ece3, 0.92 + 0.08 * frac)

    # Graceful tall slender white trunk (0m -> 9.4m)
    b.add_curved_trunk([
        ((0.0, 0.0, -0.25), 0.19),
        ((0.06, 0.02, 2.2), 0.145),
        ((0.12, -0.04, 4.8), 0.11),
        ((0.05, -0.02, 7.3), 0.07),
        ((0.0, 0.0, 9.3), 0.03),
    ], segs=5 if lo else 7, color_fn=birch_bark)

    if not lo:
        for i in range(4):
            a = i * 1.65 + 0.4
            bz = 4.6 + i * 0.85
            b.add_trunk_segment(
                (0.08, -0.02, bz),
                (math.cos(a) * 1.35, math.sin(a) * 1.35, bz + 1.45),
                0.048, 0.018, segs=4, color_fn=birch_bark
            )

    n_cen = (0.06, 0.0, 6.6)
    cards = 5 if lo else 12
    for i in range(cards):
        a = i * 2.39996  # golden angle
        frac = i / max(1, cards - 1)
        rad = (1.35 - 0.65 * frac) * (0.75 + (i % 2) * 0.32)
        cz = 4.9 + frac * 4.4
        cw = 2.9 if lo else 2.6 + rng.uniform(-0.2, 0.35)
        ch = 2.6 if lo else 2.4 + rng.uniform(-0.2, 0.35)
        b.add_card(
            (math.cos(a) * rad, math.sin(a) * rad, cz), cw, ch,
            (math.radians(rng.uniform(-22, 22)), math.radians(rng.uniform(-16, 16)), a + math.pi * 0.5),
            UV_LEAF, n_cen, dome=0.0 if lo else 0.26,
            tint=(1.08, 1.12, 0.90), ao_bottom=0.80, ao_top=1.14,
            snow_weight=0.0, normal_up_bias=0.55, flip_u=(i % 2 == 1)
        )
    return b.build_object(mat)


def build_oak(mat, lo=False):
    """Full sunlit Broadleaf Oak/Deciduous Tree."""
    b = FoliageMeshBuilder("oakLo" if lo else "oak")
    rng = random.Random(404)

    def oak_bark(v, frac, s):
        return hex_lin(0x5b4431, 0.78 + 0.25 * frac)

    b.add_curved_trunk([
        ((0.0, 0.0, -0.25), 0.32),
        ((0.05, 0.0, 1.8), 0.24),
        ((0.0, 0.04, 3.6), 0.18),
    ], segs=5 if lo else 7, color_fn=oak_bark)

    if not lo:
        for i in range(3):
            a = i * (math.tau / 3.0) + 0.5
            b.add_trunk_segment((0, 0.04, 3.2), (math.cos(a) * 1.5, math.sin(a) * 1.5, 4.8), 0.12, 0.06, segs=5, color_fn=oak_bark)

    n_cen = (0.0, 0.0, 5.1)
    cards = 5 if lo else 12
    for i in range(cards):
        a = i * 2.39996
        frac = i / max(1, cards - 1)
        rad = (1.65 * math.sin(0.35 + frac * 2.2))
        cz = 4.1 + frac * 2.8
        cw = 3.2 if lo else 2.85 + rng.uniform(-0.2, 0.35)
        ch = 2.7 if lo else 2.5 + rng.uniform(-0.2, 0.3)
        b.add_card(
            (math.cos(a) * rad, math.sin(a) * rad, cz), cw, ch,
            (math.radians(rng.uniform(-24, 24)), math.radians(rng.uniform(-14, 14)), a + math.pi * 0.5),
            UV_LEAF, n_cen, dome=0.0 if lo else 0.34,
            tint=(0.92, 1.02, 0.85), ao_bottom=0.74, ao_top=1.12,
            snow_weight=0.0, normal_up_bias=0.60, flip_u=(i % 2 == 1)
        )
    return b.build_object(mat)


def build_bush(mat, name, tint, scale=1.0, uv_rect=UV_BUSH):
    """Coastal flowering shrub / forest fern & bush cluster (Concept #1 & #2)."""
    b = FoliageMeshBuilder(name)
    n_cen = (0.0, 0.0, 0.45 * scale)
    for i in range(3):
        a = (i / 3.0) * math.pi + 0.25
        b.add_card(
            (0.0, 0.0, 0.68 * scale), 1.95 * scale, 1.55 * scale,
            (math.radians(10), 0.0, a),
            uv_rect, n_cen, dome=0.14 * scale,
            tint=tint, ao_bottom=0.78, ao_top=1.10,
            snow_weight=0.7, normal_up_bias=0.75, flip_u=(i % 2 == 1)
        )
    return b.build_object(mat)


def build_grass_tuft(mat):
    """Graceful arching pointed coastal beach-grass & dune sedge clump (Concept #1 — zero clipped quad edges!)."""
    b = FoliageMeshBuilder("grassTuft")
    rng = random.Random(707)
    n_cen = (0.0, 0.0, 0.1)
    blades = 11
    for i in range(blades):
        a = (i / blades) * math.tau + rng.uniform(-0.22, 0.22)
        h = rng.uniform(0.62, 1.18)
        w = rng.uniform(0.065, 0.105)
        lean = rng.uniform(0.28, 0.72)
        dx, dy = math.cos(a), math.sin(a)
        px, py = -dy, dx  # blade width perpendicular
        r0 = rng.uniform(0.04, 0.22)
        bx, by = dx * r0, dy * r0

        # 3-segment gracefully arching tapered grass blade ending in a crisp needle tip
        col_bot = hex_lin(0x6e6c36, rng.uniform(0.88, 1.05))
        col_mid = hex_lin(0xa89b4a, rng.uniform(0.92, 1.08))
        col_tip = hex_lin(0xd9c26b, rng.uniform(0.95, 1.12))

        p0_l = (bx - px * w, by - py * w, -0.06)
        p0_r = (bx + px * w, by + py * w, -0.06)
        p1_l = (bx + dx * lean * 0.38 - px * w * 0.68, by + dy * lean * 0.38 - py * w * 0.68, h * 0.52)
        p1_r = (bx + dx * lean * 0.38 + px * w * 0.68, by + dy * lean * 0.38 + py * w * 0.68, h * 0.52)
        p2   = (bx + dx * lean, by + dy * lean, h)

        n0 = Vector((dx * 0.3, dy * 0.3, 0.95)).normalized()
        n1 = Vector((dx * 0.5, dy * 0.5, 0.86)).normalized()
        v0l = b._add_v(p0_l, n0, (col_bot[0], col_bot[1], col_bot[2], 0.15))
        v0r = b._add_v(p0_r, n0, (col_bot[0], col_bot[1], col_bot[2], 0.15))
        v1l = b._add_v(p1_l, n1, (col_mid[0], col_mid[1], col_mid[2], 0.55))
        v1r = b._add_v(p1_r, n1, (col_mid[0], col_mid[1], col_mid[2], 0.55))
        v2  = b._add_v(p2,   n1, (col_tip[0], col_tip[1], col_tip[2], 0.85))

        b.faces.append((v0l, v0r, v1r, v1l))
        b.uvs.append((UV_WHITE, UV_WHITE, UV_WHITE, UV_WHITE))
        b.faces.append((v1l, v1r, v2))
        b.uvs.append((UV_WHITE, UV_WHITE, UV_WHITE))
    return b.build_object(mat)


def main():
    clear_scene()
    shared_mat = create_shared_mat()

    objs = [
        build_med_pine(shared_mat, lo=False),
        build_med_pine(shared_mat, lo=True),
        build_alpine_spruce(shared_mat, lo=False),
        build_alpine_spruce(shared_mat, lo=True),
        build_cypress(shared_mat),
        build_birch(shared_mat, lo=False),
        build_birch(shared_mat, lo=True),
        build_oak(shared_mat, lo=False),
        build_oak(shared_mat, lo=True),
        build_bush(shared_mat, "bush", tint=(1.04, 1.04, 0.98), scale=1.08, uv_rect=UV_BUSH),
        build_bush(shared_mat, "dryBush", tint=(1.12, 0.96, 0.72), scale=0.82, uv_rect=UV_BUSH),
        build_grass_tuft(shared_mat),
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
