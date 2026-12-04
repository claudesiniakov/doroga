class_name JuiceKitBuilder
extends RefCounted
## Builds an effect scene from a recipe dictionary (templates/recipes/*.json, palette already resolved
## by fx.mjs). 3D: VfxEffect3D root + GPUParticles3D layers (QuadMesh + StandardMaterial3D, billboard or
## velocity-aligned) + optional OmniLight3D flash. 2D: VfxEffect2D root + GPUParticles2D layers
## (CanvasItemMaterial) + optional additive glow sprite. Units in recipes are metres and seconds; 2D
## multiplies by px_per_m. visibility_aabb / visibility_rect are computed from the motion (no culling pops).

const RUNTIME := "res://addons/juice_kit/runtime/"

var dim := "3d"
var ppm := 64.0
var view := "side"
var renderer := "forward_plus"
var tex_dir := "res://vfx/textures"
var pixel := false
var warnings: PackedStringArray = []
var _ldr_noted := false
var report := {}


func build(recipe_in: Dictionary) -> Node:
	warnings = PackedStringArray()
	# per-dimension overrides: {"2d": {...}} / {"3d": {...}} at recipe and layer level
	var recipe := recipe_in.duplicate(true)
	if recipe.get(dim, null) is Dictionary:
		recipe.merge(recipe[dim], true)
	var kind := String(recipe.get("kind", "one_shot"))
	var looping := kind == "loop"
	var root: Node
	if dim == "3d":
		root = Node3D.new()
		root.set_script(load(RUNTIME + "vfx_effect_3d.gd"))
	else:
		root = Node2D.new()
		root.set_script(load(RUNTIME + "vfx_effect_2d.gd"))
	root.name = _pascal(String(recipe.get("name", "Effect")))
	var layers: Array = []
	for l in recipe.get("layers", []):
		var ld: Dictionary = (l as Dictionary).duplicate(true)
		if ld.get(dim, null) is Dictionary:
			ld.merge(ld[dim], true)
		var dims: Array = ld.get("dims", ["3d", "2d"])
		if dims.has(dim):
			layers.append(ld)
	var nodes := {}
	var delays := {}
	var sub_names := PackedStringArray()
	var per_layer := []
	var union_box := AABB()
	var union_rect := Rect2()
	var first := true
	var longest := 0.0
	var tail := 0.0
	var total := 0
	# sub-emitter targets first (their names are referenced by parents)
	for l in layers:
		var se: Variant = l.get("sub_emitter", null)
		if se is Dictionary and se.has("layer"):
			sub_names.append(String(se.layer))
	for l in layers:
		var lname := String(l.get("name", "layer%d" % per_layer.size()))
		var is_sub := sub_names.has(lname)
		var p := _particles_3d(l, looping, is_sub) if dim == "3d" else _particles_2d(l, looping, is_sub)
		p.name = lname
		root.add_child(p)
		nodes[lname] = p
		var d := float(l.get("delay", 0.0))
		if d > 0.0:
			delays[lname] = d
		var life := _range(l.get("lifetime", 1.0))
		if is_sub:
			tail = maxf(tail, life.y)
		else:
			longest = maxf(longest, d + life.y)
		total += int(l.get("amount", 8))
		var info := {"name": lname, "amount": int(l.get("amount", 8)), "lifetime": life.y, "delay": d, "texture": String(l.get("texture", "soft_circle")),
			"blend": String(l.get("blend", "add")), "align": String(l.get("align", "billboard")), "sub": is_sub}
		if dim == "3d":
			var b := _bounds_3d(l)
			info["aabb"] = JuiceKitTool.aabb_json(b)
			union_box = b if first else union_box.merge(b)
		else:
			var r := _bounds_2d(l)
			info["rect"] = JuiceKitTool.rect_json(r)
			union_rect = r if first else union_rect.merge(r)
		first = false
		per_layer.append(info)
	# sub-emitters: the fed layer can be anywhere the parent's particles go, plus its own travel
	for l in layers:
		var se: Variant = l.get("sub_emitter", null)
		if not (se is Dictionary) or not nodes.has(String(se.get("layer", ""))):
			continue
		var parent: Node = nodes[String(l.get("name", ""))]
		var child: Node = nodes[String(se.layer)]
		parent.set("sub_emitter", parent.get_path_to(child))
		var pm: ParticleProcessMaterial = parent.get("process_material")
		var mode := String(se.get("mode", "constant"))
		pm.sub_emitter_mode = {"constant": ParticleProcessMaterial.SUB_EMITTER_CONSTANT, "at_end": ParticleProcessMaterial.SUB_EMITTER_AT_END,
			"at_collision": ParticleProcessMaterial.SUB_EMITTER_AT_COLLISION, "at_start": ParticleProcessMaterial.SUB_EMITTER_AT_START}.get(mode, ParticleProcessMaterial.SUB_EMITTER_CONSTANT)
		pm.sub_emitter_frequency = float(se.get("frequency", 20.0))
		pm.sub_emitter_amount_at_end = int(se.get("amount", 2))
		pm.sub_emitter_amount_at_collision = int(se.get("amount", 2))
		pm.sub_emitter_amount_at_start = int(se.get("amount", 2))
		pm.sub_emitter_keep_velocity = bool(se.get("keep_velocity", false))
	if dim == "3d":
		var grow := union_box.size.length() * 0.05 + 0.1
		union_box = union_box.grow(grow)
		for p in nodes.values():
			(p as GPUParticles3D).visibility_aabb = union_box
	else:
		union_rect = union_rect.grow(union_rect.size.length() * 0.05 + 8.0)
		for p in nodes.values():
			(p as GPUParticles2D).visibility_rect = union_rect
	# flash light / glow
	var light: Variant = recipe.get("light", null)
	var light_energy := 0.0
	var light_duration := 0.0
	if light is Dictionary:
		light_energy = float(light.get("energy", 3.0))
		light_duration = float(light.get("duration", 0.12))
		root.set("light_delay", float(light.get("delay", 0.0)))
		if dim == "3d":
			var ol := OmniLight3D.new()
			ol.name = "Flash"
			ol.light_color = _color(light.get("color", "#ffd9a0"))
			ol.omni_range = float(light.get("range", 3.0))
			ol.omni_attenuation = 1.5
			ol.light_energy = 0.0
			ol.shadow_enabled = false
			ol.position = Vector3(0, float(light.get("height", 0.3)), 0)
			root.add_child(ol)
		else:
			var g := Sprite2D.new()
			g.name = "Flash"
			g.texture = _tex("glow")
			var cm := CanvasItemMaterial.new()
			cm.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
			g.material = cm
			var px := float(light.get("range", 3.0)) * ppm * 0.6
			g.scale = Vector2.ONE * px / 128.0
			var c := _color(light.get("color", "#ffd9a0"))
			g.self_modulate = c
			g.modulate.a = 0.0
			root.add_child(g)
			light_energy = clampf(light_energy / 4.0, 0.2, 1.0)
	root.set("looping", looping)
	root.set("auto_free", not looping)
	root.set("delays", delays)
	root.set("sub_layers", sub_names)
	root.set("tail", tail)
	root.set("max_life", longest + tail + light_duration + 1.0)
	root.set("light_energy", light_energy)
	root.set("light_duration", light_duration)
	root.set("recipe", String(recipe.get("name", "")))
	if recipe.has("numbers"):
		root.set("numbers", recipe.numbers)
	if recipe.has("demo"):
		root.set("demo", String(recipe.demo))
		root.set("demo_params", recipe.get("demo_params", {}))
	var nominal := float(recipe.get("duration", 0.0))
	if nominal > longest + tail:
		longest = nominal - tail
		root.set("max_life", longest + tail + light_duration + 1.0)
	for c in root.get_children():
		c.owner = root
	report = {"dim": dim, "layers": per_layer, "particles_total": total, "layer_count": per_layer.size(), "duration": longest + tail,
		"looping": looping, "draw_passes": per_layer.size(), "warnings": warnings}
	if dim == "3d":
		report["visibility_aabb"] = JuiceKitTool.aabb_json(union_box)
	else:
		report["visibility_rect"] = JuiceKitTool.rect_json(union_rect)
	return root


# ------------------------------------------------------------------ 3D layer
func _particles_3d(l: Dictionary, looping: bool, is_sub: bool) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	_common(p, l, looping, is_sub)
	var pm := _process_material(l)
	p.process_material = pm
	var align := String(l.get("align", "billboard"))
	if align == "velocity":
		p.transform_align = GPUParticles3D.TRANSFORM_ALIGN_Z_BILLBOARD_Y_TO_VELOCITY
	var tex_name := String(l.get("texture", "soft_circle"))
	var tex := _tex(tex_name)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_PER_PIXEL if bool(l.get("lit", false)) else BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.vertex_color_use_as_albedo = true
	mat.albedo_texture = tex
	var blend := String(l.get("blend", "add"))
	if blend == "opaque":
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
		mat.alpha_scissor_threshold = 0.5
	else:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = {"add": BaseMaterial3D.BLEND_MODE_ADD, "mix": BaseMaterial3D.BLEND_MODE_MIX, "premul": BaseMaterial3D.BLEND_MODE_PREMULT_ALPHA}.get(blend, BaseMaterial3D.BLEND_MODE_ADD)
		mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mat.disable_receive_shadows = true
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST if pixel else BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	if align == "billboard":
		mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
		mat.billboard_keep_scale = true
	var fb: Array = l.get("flipbook", [])
	if fb.size() == 2:
		mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
		mat.billboard_keep_scale = true
		mat.particles_anim_h_frames = int(fb[0])
		mat.particles_anim_v_frames = int(fb[1])
		mat.particles_anim_loop = bool(l.get("flipbook_loop", false))
		if align != "billboard":
			warnings.append("%s: flipbook needs billboard alignment; using billboard" % l.get("name", "?"))
	if bool(l.get("soft", false)):
		if renderer == "gl_compatibility":
			warnings.append("%s: soft particles (proximity fade) skipped on Compatibility" % l.get("name", "?"))
		else:
			mat.proximity_fade_enabled = true
			mat.proximity_fade_distance = float(l.get("soft_distance", 0.4))
	var size := float(l.get("size", 0.3))
	var aspect := float(l.get("aspect", (float(tex.get_width()) / float(tex.get_height())) if tex else 1.0))
	var quad := QuadMesh.new()
	quad.size = Vector2(size * aspect, size)
	if align == "ground":
		quad.orientation = PlaneMesh.FACE_Y
	quad.material = mat
	p.draw_pass_1 = quad
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if bool(l.get("trail", false)):
		if renderer == "gl_compatibility":
			warnings.append("%s: trails are not supported on Compatibility; layer emits without a trail" % l.get("name", "?"))
		else:
			p.trail_enabled = true
			p.trail_lifetime = float(l.get("trail_lifetime", 0.15))
	return p


# ------------------------------------------------------------------ 2D layer
func _particles_2d(l: Dictionary, looping: bool, is_sub: bool) -> GPUParticles2D:
	var p := GPUParticles2D.new()
	_common(p, l, looping, is_sub)
	var pm := _process_material(l)
	pm.particle_flag_disable_z = true
	if String(l.get("align", "billboard")) == "velocity":
		pm.particle_flag_align_y = true
	p.process_material = pm
	var tex := _tex(String(l.get("texture", "soft_circle")))
	p.texture = tex
	var cm := CanvasItemMaterial.new()
	var blend := String(l.get("blend", "add"))
	cm.blend_mode = {"add": CanvasItemMaterial.BLEND_MODE_ADD, "mix": CanvasItemMaterial.BLEND_MODE_MIX, "premul": CanvasItemMaterial.BLEND_MODE_PREMULT_ALPHA}.get(blend, CanvasItemMaterial.BLEND_MODE_MIX)
	var fb: Array = l.get("flipbook", [])
	if fb.size() == 2:
		cm.particles_animation = true
		cm.particles_anim_h_frames = int(fb[0])
		cm.particles_anim_v_frames = int(fb[1])
		cm.particles_anim_loop = bool(l.get("flipbook_loop", false))
	p.material = cm
	p.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST if pixel else CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	# scale: size (m) * ppm = on-screen height in px; textures are scaled from their frame height
	var frame_h := float(tex.get_height()) / (float(fb[1]) if fb.size() == 2 else 1.0) if tex else 64.0
	var s := _range(l.get("scale", [1.0, 1.0]))
	var k := float(l.get("size", 0.3)) * ppm / maxf(frame_h, 1.0)
	pm.scale_min = s.x * k
	pm.scale_max = s.y * k
	if bool(l.get("trail", false)):
		if renderer == "gl_compatibility":
			warnings.append("%s: trails are not supported on Compatibility" % l.get("name", "?"))
		else:
			p.trail_enabled = true
			p.trail_lifetime = float(l.get("trail_lifetime", 0.15))
	return p


func _common(p: Node, l: Dictionary, looping: bool, is_sub: bool) -> void:
	var life := _range(l.get("lifetime", 1.0))
	p.set("amount", maxi(1, int(l.get("amount", 8))))
	p.set("lifetime", maxf(life.y, 0.01))
	var one_shot: bool = (not looping) and bool(l.get("one_shot", true)) and not is_sub
	p.set("one_shot", one_shot)
	p.set("explosiveness", float(l.get("explosiveness", 1.0 if one_shot else 0.0)))
	p.set("randomness", float(l.get("randomness", 0.0)))
	p.set("emitting", false)
	p.set("local_coords", bool(l.get("local_coords", false)))
	p.set("preprocess", float(l.get("preprocess", 0.0)))
	p.set("fixed_fps", int(l.get("fixed_fps", 60 if life.y < 0.6 else 30)))
	p.set("speed_scale", float(l.get("speed_scale", 1.0)))
	var order := String(l.get("draw_order", "index"))
	p.set("draw_order", {"index": 0, "lifetime": 1, "reverse_lifetime": 2, "view_depth": 3}.get(order, 0))
	if l.has("seed"):
		p.set("use_fixed_seed", true)
		p.set("seed", int(l.seed))


func _process_material(l: Dictionary) -> ParticleProcessMaterial:
	var pm := ParticleProcessMaterial.new()
	var life := _range(l.get("lifetime", 1.0))
	pm.lifetime_randomness = clampf(1.0 - life.x / maxf(life.y, 0.0001), 0.0, 1.0)
	var em: Dictionary = l.get("emission", {})
	var shape := String(em.get("shape", "point"))
	var s := 1.0 if dim == "3d" else ppm
	match shape:
		"sphere":
			pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
			pm.emission_sphere_radius = float(em.get("radius", 0.1)) * s
		"sphere_surface":
			pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE_SURFACE
			pm.emission_sphere_radius = float(em.get("radius", 0.1)) * s
		"box":
			pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
			var e := _vec(em.get("extents", [0.5, 0.5, 0.5]), Vector3.ONE * 0.5)
			pm.emission_box_extents = _abs3(_map(e)) if dim == "2d" else e
		"ring":
			pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_RING
			pm.emission_ring_radius = float(em.get("radius", 0.5)) * s
			pm.emission_ring_inner_radius = float(em.get("inner_radius", 0.0)) * s
			pm.emission_ring_height = float(em.get("height", 0.0)) * s
			pm.emission_ring_axis = _map(_vec(em.get("axis", [0, 1, 0]), Vector3.UP), false).normalized() if dim == "3d" else Vector3(0, 0, 1)
		_:
			pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_POINT
	if em.has("offset"):
		pm.emission_shape_offset = _map(_vec(em.offset, Vector3.ZERO))
	var dir := _vec(l.get("direction", [0, 1, 0]), Vector3.UP)
	var spread := float(l.get("spread", 45.0))
	if dim == "2d" and view == "top" and absf(dir.y) > maxf(absf(dir.x), absf(dir.z)):
		dir = Vector3(1, 0, 0)
		spread = 180.0
	pm.direction = _map(dir, false).normalized() if _map(dir, false).length() > 0.0 else Vector3.RIGHT
	pm.spread = spread
	pm.flatness = float(l.get("flatness", 0.0))
	var v := _range(l.get("speed", 0.0))
	pm.initial_velocity_min = v.x * s
	pm.initial_velocity_max = v.y * s
	var g := _vec(l.get("gravity", [0, 0, 0]), Vector3.ZERO)
	if dim == "2d" and view == "top":
		g = Vector3.ZERO
	pm.gravity = _map(g)
	var dmp := _range(l.get("damping", 0.0))
	pm.damping_min = dmp.x * s
	pm.damping_max = dmp.y * s
	var ra := _range(l.get("radial_accel", 0.0))
	pm.radial_accel_min = ra.x * s
	pm.radial_accel_max = ra.y * s
	var ta := _range(l.get("tangential_accel", 0.0))
	pm.tangential_accel_min = ta.x * s
	pm.tangential_accel_max = ta.y * s
	var la := _range(l.get("linear_accel", 0.0))
	pm.linear_accel_min = la.x * s
	pm.linear_accel_max = la.y * s
	if dim == "2d" and l.has("orbit"):
		var ob := _range(l.orbit)
		pm.orbit_velocity_min = ob.x
		pm.orbit_velocity_max = ob.y
	var ang := _range(l.get("angle", 0.0))
	pm.angle_min = ang.x
	pm.angle_max = ang.y
	var spin := _range(l.get("spin", 0.0))
	pm.angular_velocity_min = spin.x
	pm.angular_velocity_max = spin.y
	if dim == "3d":
		var sc := _range(l.get("scale", [1.0, 1.0]))
		pm.scale_min = sc.x
		pm.scale_max = sc.y
	if l.has("scale_curve"):
		pm.scale_curve = _curve_tex(l.scale_curve)
	if String(l.get("align", "")) == "ground":
		pm.particle_flag_rotate_y = true
	var ramp: Array = l.get("color", [])
	var intensity := float(l.get("intensity", 1.0))
	if intensity > 1.0 and not _hdr():
		# LDR target: multiplying would clamp every hue towards white; keep the colours, note it once
		if not _ldr_noted:
			_ldr_noted = true
			warnings.append("LDR target (%s): intensity > 1 ignored - brightness comes from additive overlap; enable rendering/viewport/hdr_2d (Forward+/Mobile) for glow in 2D" % ("2D without HDR 2D" if dim == "2d" else "Compatibility"))
		intensity = 1.0
	if ramp.size() > 0:
		var grad := Gradient.new()
		var offs := PackedFloat32Array()
		var cols := PackedColorArray()
		for stop in ramp:
			var st: Array = stop
			offs.append(float(st[0]))
			var c := _color(st[1])
			c.a = float(st[2]) if st.size() > 2 else c.a
			if intensity != 1.0:
				c = Color(c.r * intensity, c.g * intensity, c.b * intensity, c.a)
			cols.append(c)
		grad.offsets = offs
		grad.colors = cols
		var gt := GradientTexture1D.new()
		gt.gradient = grad
		gt.use_hdr = intensity > 1.0
		gt.width = 128
		pm.color_ramp = gt
	var hv := _range(l.get("hue_variation", 0.0))
	pm.hue_variation_min = hv.x
	pm.hue_variation_max = hv.y
	var fb: Array = l.get("flipbook", [])
	if fb.size() == 2:
		var fs := _range(l.get("flipbook_speed", 1.0))
		pm.anim_speed_min = fs.x
		pm.anim_speed_max = fs.y
		var fo := _range(l.get("flipbook_offset", 0.0))
		pm.anim_offset_min = fo.x
		pm.anim_offset_max = fo.y
	var tb: Variant = l.get("turbulence", null)
	if tb is Dictionary:
		pm.turbulence_enabled = true
		pm.turbulence_noise_strength = float(tb.get("strength", 1.0))
		pm.turbulence_noise_scale = float(tb.get("scale", 4.0))
		pm.turbulence_noise_speed_random = float(tb.get("speed_random", 0.2))
		var ti := _range(tb.get("influence", [0.05, 0.15]))
		pm.turbulence_influence_min = ti.x
		pm.turbulence_influence_max = ti.y
	return pm


# ------------------------------------------------------------------ bounds
func _travel(l: Dictionary) -> float:
	var life := _range(l.get("lifetime", 1.0)).y
	var v := absf(_range(l.get("speed", 0.0)).y)
	var dmp := _range(l.get("damping", 0.0)).x
	var t := v * life
	if dmp > 0.0:
		# linear damping: stops after v/dmp seconds
		t = v * v / (2.0 * dmp) if v / dmp < life else v * life - 0.5 * dmp * life * life
	var acc := maxf(absf(_range(l.get("radial_accel", 0.0)).y), absf(_range(l.get("radial_accel", 0.0)).x))
	acc += maxf(absf(_range(l.get("tangential_accel", 0.0)).y), absf(_range(l.get("linear_accel", 0.0)).y))
	t += 0.5 * acc * life * life
	if l.get("turbulence", null) is Dictionary:
		t = t * 1.3 + 0.3 * life
	return t


func _extent(l: Dictionary) -> Vector3:
	var em: Dictionary = l.get("emission", {})
	match String(em.get("shape", "point")):
		"sphere", "sphere_surface":
			return Vector3.ONE * float(em.get("radius", 0.1))
		"box":
			return _abs3(_vec(em.get("extents", [0.5, 0.5, 0.5]), Vector3.ONE * 0.5))
		"ring":
			var r := float(em.get("radius", 0.5))
			return Vector3(r, float(em.get("height", 0.0)) * 0.5 + r * 0.05, r)
	return Vector3.ZERO


func _half_size(l: Dictionary) -> float:
	var size := float(l.get("size", 0.3))
	var sc := _range(l.get("scale", [1.0, 1.0])).y
	var cmax := 1.0
	if l.has("scale_curve"):
		for pt in l.scale_curve:
			cmax = maxf(cmax, float(pt[1]))
	return size * sc * cmax * maxf(1.0, float(l.get("aspect", 1.0))) * 0.6


func _bounds_3d(l: Dictionary) -> AABB:
	var life := _range(l.get("lifetime", 1.0)).y
	var r := _extent(l) + Vector3.ONE * (_travel(l) + _half_size(l))
	var off := _vec((l.get("emission", {}) as Dictionary).get("offset", [0, 0, 0]), Vector3.ZERO)
	var box := AABB(off - r, r * 2.0)
	var g := _vec(l.get("gravity", [0, 0, 0]), Vector3.ZERO)
	var gd := 0.5 * g * life * life
	var dmp := _range(l.get("damping", 0.0)).x
	if dmp > 0.0 and g.length() > 0.0:
		gd = gd.limit_length(maxf(g.length() * life * life * 0.5 * 0.6, g.length() / maxf(dmp, 0.001) * life))
	box = box.merge(AABB(box.position + gd, box.size))
	return box


func _bounds_2d(l: Dictionary) -> Rect2:
	var b := _bounds_3d(l)
	var a := _map(b.position)
	var c := _map(b.position + b.size)
	var r := Rect2(Vector2(minf(a.x, c.x), minf(a.y, c.y)), Vector2(absf(c.x - a.x), absf(c.y - a.y)))
	return r


# ------------------------------------------------------------------ helpers
func _hdr() -> bool:
	if renderer == "gl_compatibility":
		return false
	return dim == "3d" or bool(ProjectSettings.get_setting("rendering/viewport/hdr_2d", false))


## Recipe vector (metres, Y up) -> node space. 3D: as is. 2D side view: (x, -y) * ppm; top view: (x, z) * ppm.
func _map(v: Vector3, scale := true) -> Vector3:
	if dim == "3d":
		return v
	var k := ppm if scale else 1.0
	if view == "top":
		return Vector3(v.x, v.z, 0.0) * k
	return Vector3(v.x, -v.y, 0.0) * k


static func _abs3(v: Vector3) -> Vector3:
	return Vector3(absf(v.x), absf(v.y), absf(v.z))


static func _range(v: Variant) -> Vector2:
	if v is Array:
		var a: Array = v
		if a.size() >= 2:
			return Vector2(float(a[0]), float(a[1]))
		if a.size() == 1:
			return Vector2(float(a[0]), float(a[0]))
	return Vector2(float(v), float(v))


static func _vec(v: Variant, d: Vector3) -> Vector3:
	if v is Array and (v as Array).size() >= 3:
		return Vector3(float(v[0]), float(v[1]), float(v[2]))
	if v is Array and (v as Array).size() == 2:
		return Vector3(float(v[0]), float(v[1]), 0.0)
	return d


static func _color(v: Variant) -> Color:
	if v is Color:
		return v
	var s := String(v)
	if s.begins_with("#") or s.is_valid_html_color():
		return Color.html(s)
	return Color.WHITE


static func _curve_tex(points: Array) -> CurveTexture:
	var c := Curve.new()
	var mx := 1.0
	for pt in points:
		mx = maxf(mx, float(pt[1]))
	c.max_value = mx
	for pt in points:
		c.add_point(Vector2(float(pt[0]), float(pt[1])))
	for i in c.point_count:
		c.set_point_left_mode(i, Curve.TANGENT_LINEAR)
		c.set_point_right_mode(i, Curve.TANGENT_LINEAR)
	c.bake()
	var t := CurveTexture.new()
	t.curve = c
	t.width = 128
	return t


func _tex(name: String) -> Texture2D:
	var path := name if name.begins_with("res://") else tex_dir.path_join(name + ".png")
	if ResourceLoader.exists(path):
		return load(path) as Texture2D
	warnings.append("texture %s missing - run fx setup (generates res://vfx/textures)" % path)
	return null


static func _pascal(s: String) -> String:
	var out := ""
	for part in s.split("_", false):
		out += part.capitalize().replace(" ", "")
	return out if out != "" else "Effect"
