class_name Juice
extends Node
## Game feel in one static API - no autoload needed. The first call adds a helper node "JuiceKit" under
## the SceneTree root (process ALWAYS, runs late); it survives scene changes and owns every timed effect.
##
##   Juice.shake(0.4)                         trauma 0..1 (Eiserloh): offset = max * trauma^2 * noise
##   Juice.hitstop(6)                         frames at 60 FPS; Engine.time_scale is ALWAYS restored
##   Juice.flash($Sprite, Color.WHITE, 0.1)   hit flash (shader param / material_overlay), <= 3 per s
##   Juice.spawn("hit_spark", global_pos)     res://vfx/<name>.tscn (or <name>_2d for 2D positions)
##   Juice.hit(enemy, "medium", fx, at, from) preset: flash (+ knockback away from `from`) (+ shake/hitstop if heavy)
##   Juice.number(25, at, "crit") · Juice.screen_flash(c) · Juice.shockwave(at) · Juice.punch_scale(n)
##   Juice.squash(n) · Juice.knockback(n, dir, dist) · Juice.slow_mo(0.3, 0.5) · Juice.dissolve(n)
## Every call respects JuiceSettings (shake_scale, flash_scale, reduce_motion) and JuiceConfig.
## Contract used by other skills (godot-cutscenes): shake(trauma), hitstop(frames), flash(target, color,
## duration), spawn(effect, at) -> Node. Detect with ProjectSettings.get_global_class_list().

signal time_scale_restored(value: float)

const NODE_NAME := "JuiceKit"
const SHADER_DIR := "res://addons/juice_kit/shaders/"

static var _node: Juice = null
## Camera to shake when it is not the root viewport's current camera (e.g. a SubViewport pixel-art setup).
static var camera: Node = null

# ---- shake state
var trauma := 0.0
var _noise := FastNoiseLite.new()
var _t := 0.0
var _last_us := 0
var _cam_id := 0
var _cam_written: Variant = null   # what we wrote last frame (Transform3D / Transform2D / Vector2)
var _cam_base: Variant = null      # the camera's own value under our offset
var _cam_kind := ""
var _last_offset := Vector3.ZERO   # x, y (px or deg), roll deg - for tests and debugging

# ---- time scale state
var _ts_active := false
var _ts_saved := 1.0
var _ts_written := 1.0
var _hitstop_until := 0
var _slowmo_until := 0
var _slowmo_scale := 1.0
var _slowmo_ease := 0.15

# ---- flash / pool bookkeeping
var _flash_starts := {}            # instance_id -> Array[int usec]
var _pool := {}                    # scene path -> Array[Node]
## Effect scenes stay loaded once used or warmed (0.2.2): Godot's resource cache drops a PackedScene as soon as
## nothing references it, so after VfxWarmup freed its instances the first real spawn loaded the .tscn from disk
## again - 38 ms on the first hit of a fight (Wanderer, fx pacing spikes).
var _scenes := {}                  # scene path -> PackedScene
var _screen_flash: CanvasLayer = null
## hit flashes actually started (rate limit and flash_scale applied) - for tests and debugging
var flashes_started := 0


# ------------------------------------------------------------------ static entry points
## The helper node (created on first use, added to the root deferred - safe from any _ready()).
static func instance() -> Juice:
	if is_instance_valid(_node) and not _node.is_queued_for_deletion():
		return _node
	var t := Engine.get_main_loop() as SceneTree
	if t == null or t.root == null:
		return null
	var existing := t.root.get_node_or_null(NODE_NAME)
	if existing is Juice and not existing.is_queued_for_deletion():
		_node = existing
		return _node
	_node = Juice.new()
	_node.name = NODE_NAME
	t.root.add_child.call_deferred(_node)
	return _node


static func tree() -> SceneTree:
	return Engine.get_main_loop() as SceneTree


static func config() -> JuiceConfig:
	return JuiceConfig.get_config()


## Add trauma (0..1, clamped). The shake decays linearly; strength = trauma ^ exponent.
## Call it once per ACTION (a swing, a slam), not once per enemy struck: stacking turns combat into constant
## shaking (`fx budget` counts adds per frame from JuiceFrameLog).
static func shake(amount: float) -> void:
	var j := instance()
	if j:
		j.trauma = clampf(j.trauma + amount, 0.0, 1.0)
		JuiceFrameLog.note_shake(amount)


## Current trauma without creating the helper node (0 when there is none).
static func current_trauma() -> float:
	return _node.trauma if is_instance_valid(_node) else 0.0


## Freeze the game for `frames` frames at 60 FPS (real time, independent of the frame rate).
## Overlapping calls extend to the latest end; Engine.time_scale returns to its previous value.
## At a 30 fps cap 2 such frames are ONE frozen frame - it reads as a dropped frame, not as impact: keep hitstop
## for heavy hits (crit, kill, boss) and >= 2 frames at the cap (`fx budget`).
static func hitstop(frames: int) -> void:
	freeze_frame(frames / 60.0)


## Hitstop in seconds. Off when the player turned shake off or chose reduce motion: a freeze is motion too.
static func freeze_frame(seconds: float) -> void:
	var j := instance()
	if j == null or seconds <= 0.0:
		return
	if JuiceSettings.get_reduce_motion() or JuiceSettings.get_shake_scale() <= 0.0:
		return
	seconds = minf(seconds, config().hitstop_max_ms / 1000.0)
	j._begin_time_effect()
	j._hitstop_until = maxi(j._hitstop_until, Time.get_ticks_usec() + int(seconds * 1000000.0))
	j._apply_time_scale()


## Slow motion: time_scale * scale for `seconds` real seconds, easing back over ease_out. Off with reduce_motion.
static func slow_mo(scale: float, seconds: float, ease_out := 0.15) -> void:
	var j := instance()
	if j == null or seconds <= 0.0 or JuiceSettings.get_reduce_motion():
		return
	j._begin_time_effect()
	j._slowmo_scale = clampf(scale, 0.01, 1.0)
	j._slowmo_ease = maxf(ease_out, 0.0)
	j._slowmo_until = maxi(j._slowmo_until, Time.get_ticks_usec() + int(seconds * 1000000.0))
	j._apply_time_scale()


## True while a hitstop or slow-mo of juice_kit holds Engine.time_scale.
static func is_time_held() -> bool:
	return is_instance_valid(_node) and _node._ts_active


## Hit flash: the target (and its sprite / mesh descendants) flash to `color`, hold, then fade.
## CanvasItem: juice_kit hit_flash shader (or its own ShaderMaterial with a flash_amount uniform).
## GeometryInstance3D: a temporary material_overlay. Scaled by flash_scale; at most flash_max_per_s per target.
static func flash(target: Node, color: Color = Color.WHITE, duration: float = 0.1) -> void:
	var j := instance()
	if j == null or not is_instance_valid(target):
		return
	j._flash(target, color, duration)


## Spawn an effect scene at a position (Vector2 / Vector3) or at a node's global position.
## effect: "res://..." or a name in JuiceConfig.effects_dir ("hit_spark" -> res://vfx/hit_spark.tscn;
## for a 2D position res://vfx/hit_spark_2d.tscn is tried first). Returns the effect node (it frees
## itself or returns to the pool when done) or null.
static func spawn(effect: String, at: Variant) -> Node:
	var j := instance()
	if j == null:
		return null
	return j._spawn(effect, at)


## One call for a hit, from a preset (light | medium | heavy | custom name in JuiceConfig.presets): flash on the
## target, knockback away from `from` (a Vector2/Vector3 or a Node: the attacker) when the preset has one, shake and
## hitstop only when the preset has them (defaults: light/medium have none - routine hits in 8/8 profitable games have
## 0 shake and 0 hitstop), plus an optional effect at `at` (defaults to the target's position).
static func hit(target: Node, preset := "medium", effect := "", at: Variant = null, from: Variant = null) -> void:
	var p: Dictionary = config().presets.get(preset, config().presets.get("medium", {}))
	JuiceFrameLog.note_hit(preset)
	if is_instance_valid(target) and bool(p.get("flash", true)):
		flash(target, Color.WHITE, float(p.get("flash_duration", 0.35)))
	if is_instance_valid(target) and from != null:
		_knock_from(target, from, p)
	if float(p.get("trauma", 0.0)) > 0.0:
		shake(float(p.get("trauma", 0.0)))
	if int(p.get("hitstop_frames", 0)) > 0:
		hitstop(int(p.get("hitstop_frames", 0)))
	if effect != "":
		spawn(effect, at if at != null else target)


## Knockback of a preset: knockback_px (2D, at a 720 px tall view, scaled like the shake) or knockback_m (3D).
static func _knock_from(target: Node, from: Variant, p: Dictionary) -> void:
	var src: Variant = (from as Node).get("global_position") if from is Node else from
	if target is Node2D and src is Vector2:
		var px := float(p.get("knockback_px", 0.0)) * (target as Node2D).get_viewport_rect().size.y / 720.0
		if px > 0.0:
			knockback(target, (target as Node2D).global_position - src, px, 0.12)
	elif target is Node3D and src is Vector3:
		var dir: Vector3 = (target as Node3D).global_position - src
		dir.y = 0.0
		if float(p.get("knockback_m", 0.0)) > 0.0 and dir.length() > 0.001:
			knockback(target, dir, float(p.get("knockback_m", 0.0)), 0.12)


## Floating number (damage, heal, xp). kind: normal | crit | heal | player | xp (colours in JuiceConfig).
static func number(value: Variant, at: Variant, kind := "normal") -> Node:
	var j := instance()
	if j == null:
		return null
	return DamageNumber.create(j, str(value), at, kind)


## Full-screen flash, limited for safety: alpha <= screen_flash_max_alpha * flash_scale, <= flash_max_per_s,
## saturated red capped (WCAG 2.3.1 red flash). Prefer local flashes; use this for rare big moments.
static func screen_flash(color: Color = Color.WHITE, duration: float = 0.12, alpha: float = 0.5) -> void:
	var j := instance()
	if j == null:
		return
	ScreenFlash.flash(j, color, duration, alpha)


## Screen-space shockwave ring centred on a world position (Vector2/Vector3/Node). Off with reduce_motion.
static func shockwave(at: Variant, strength := 0.035, duration := 0.45, max_radius := 0.45) -> void:
	var j := instance()
	if j == null or JuiceSettings.get_reduce_motion():
		return
	j._shockwave(at, strength, duration, max_radius)


## Scale pop: scale jumps to (1 + amount) and springs back. Safe to call repeatedly.
static func punch_scale(node: Node, amount := 0.25, duration := 0.2) -> void:
	_scale_fx(node, amount, duration, false)


## Squash and stretch: wide-and-short then back (2D: x/y, 3D: xz/y). Use on landing / impact.
static func squash(node: Node, amount := 0.25, duration := 0.22) -> void:
	_scale_fx(node, amount, duration, true)


## Push a node by `distance` along `direction` over `duration` (ease out). CharacterBody2D/3D move with
## move_and_collide so walls stop them; other nodes slide.
static func knockback(node: Node, direction: Variant, distance := 0.5, duration := 0.15) -> void:
	if not is_instance_valid(node) or not (node is Node2D or node is Node3D):
		return
	var dir: Variant = direction.normalized() if (direction is Vector2 or direction is Vector3) else null
	if dir == null:
		return
	var moved := [0.0]
	var step_fn := func(f: float) -> void:
		if not is_instance_valid(node):
			return
		var step: float = f * distance - moved[0]
		moved[0] = f * distance
		var d: Variant = dir * step
		if node is CharacterBody3D or node is CharacterBody2D:
			node.move_and_collide(d)
		else:
			node.position += d
	var tw := node.create_tween()
	tw.tween_method(step_fn, 0.0, 1.0, duration).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)


## Dissolve a sprite or mesh over `duration` with a glowing edge, then optionally free it.
static func dissolve(target: Node, duration := 0.6, edge_color := Color(1.0, 0.55, 0.15), free_after := true) -> void:
	var j := instance()
	if j == null or not is_instance_valid(target):
		return
	j._dissolve(target, duration, edge_color, free_after)


# ------------------------------------------------------------------ lifecycle
func _init() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = 1000  # after game code, so the camera offset lands on this frame's camera
	_noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	_noise.frequency = 1.0
	_noise.seed = 1337


func _enter_tree() -> void:
	if _node == null or not is_instance_valid(_node):
		_node = self


func _exit_tree() -> void:
	_restore_time_scale(true)
	_clear_camera()


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE:
		if _ts_active and is_equal_approx(Engine.time_scale, _ts_written):
			Engine.time_scale = _ts_saved
		for list in _pool.values():
			for n in list:
				if is_instance_valid(n) and not n.is_inside_tree():
					n.free()


func _process(_delta: float) -> void:
	var now := Time.get_ticks_usec()
	var dt := 0.0 if _last_us == 0 else clampf((now - _last_us) / 1000000.0, 0.0, 0.1)
	_last_us = now
	_update_time_scale(now)
	_update_shake(dt)


# ------------------------------------------------------------------ time scale
func _begin_time_effect() -> void:
	if not _ts_active:
		_ts_saved = Engine.time_scale
		if _ts_saved < 0.001:
			push_warning("Juice: Engine.time_scale was %.3f before a hitstop; it will be restored to 1.0" % _ts_saved)
			_ts_saved = 1.0
		_ts_active = true


func _target_scale(now: int) -> float:
	var s := 1.0
	if now < _hitstop_until:
		s = config().hitstop_time_scale
	elif now < _slowmo_until + int(_slowmo_ease * 1000000.0):
		var k := 1.0
		if now >= _slowmo_until and _slowmo_ease > 0.0:
			k = 1.0 - float(now - _slowmo_until) / (_slowmo_ease * 1000000.0)
		s = lerpf(1.0, _slowmo_scale, clampf(k, 0.0, 1.0))
	return s


func _apply_time_scale() -> void:
	_ts_written = _ts_saved * _target_scale(Time.get_ticks_usec())
	Engine.time_scale = _ts_written


func _update_time_scale(now: int) -> void:
	if not _ts_active:
		return
	if not is_equal_approx(Engine.time_scale, _ts_written):
		# the game changed time_scale itself (menu, its own slow-mo): it owns it now - never fight it
		_ts_active = false
		_hitstop_until = 0
		_slowmo_until = 0
		return
	if now >= _hitstop_until and now >= _slowmo_until + int(_slowmo_ease * 1000000.0):
		_restore_time_scale(false)
		return
	_apply_time_scale()


func _restore_time_scale(_forced: bool) -> void:
	if not _ts_active:
		return
	if is_equal_approx(Engine.time_scale, _ts_written):
		Engine.time_scale = _ts_saved
	_ts_active = false
	_hitstop_until = 0
	_slowmo_until = 0
	time_scale_restored.emit(Engine.time_scale)


# ------------------------------------------------------------------ shake
func _find_camera() -> Node:
	if is_instance_valid(camera):
		return camera
	var vp: Viewport = tree().root
	if vp == null:
		return null
	var c3 := vp.get_camera_3d()
	if c3:
		return c3
	return vp.get_camera_2d()


func _update_shake(dt: float) -> void:
	var cfg := config()
	_t += dt
	var s := pow(trauma, cfg.shake_exponent) * JuiceSettings.get_shake_scale()
	trauma = maxf(trauma - cfg.shake_decay * dt, 0.0)
	var cam := _find_camera()
	if s <= 0.0001:
		_last_offset = Vector3.ZERO
		if _cam_id != 0:
			_clear_camera()
		return
	var t := _t * cfg.shake_frequency
	var nx := clampf(_noise.get_noise_2d(17.0, t) * 1.6, -1.0, 1.0)
	var ny := clampf(_noise.get_noise_2d(71.0, t) * 1.6, -1.0, 1.0)
	var nr := clampf(_noise.get_noise_2d(137.0, t) * 1.6, -1.0, 1.0)
	if cam is Camera3D:
		_shake_3d(cam, cfg, s, nx, ny, nr)
	elif cam is Camera2D:
		_shake_2d(cam, cfg, s, nx, ny, nr)
	else:
		_shake_canvas(cfg, s, nx, ny, nr)


func _take_camera(cam: Object, kind: String, current: Variant) -> Variant:
	# Returns the base value under our offset. If the game moved the camera since our last write, its new
	# value is the base; otherwise the base we saved stays (so offsets never accumulate).
	if cam != null and cam.get_instance_id() != _cam_id:
		_clear_camera()
	if _cam_id != 0 and _cam_written != null and _same(current, _cam_written):
		return _cam_base
	_cam_id = cam.get_instance_id() if cam != null else -1
	_cam_kind = kind
	_cam_base = current
	return current


static func _same(a: Variant, b: Variant) -> bool:
	if typeof(a) != typeof(b):
		return false
	return a.is_equal_approx(b)


func _shake_3d(cam: Camera3D, cfg: JuiceConfig, s: float, nx: float, ny: float, nr: float) -> void:
	var base: Transform3D = _take_camera(cam, "3d", cam.transform)
	var yaw := deg_to_rad(cfg.shake_max_angle_deg) * s * nx
	var pitch := deg_to_rad(cfg.shake_max_angle_deg) * s * ny
	var roll := deg_to_rad(cfg.shake_max_roll_deg) * s * nr
	var xf := base
	xf.basis = base.basis * Basis.from_euler(Vector3(pitch, yaw, roll))
	if cfg.shake_max_offset_m > 0.0:
		xf.origin = base.origin + base.basis * Vector3(nx, ny, 0.0) * cfg.shake_max_offset_m * s
	cam.transform = xf
	_cam_written = xf
	_last_offset = Vector3(rad_to_deg(yaw), rad_to_deg(pitch), rad_to_deg(roll))


func _shake_2d(cam: Camera2D, cfg: JuiceConfig, s: float, nx: float, ny: float, _nr: float) -> void:
	var base: Vector2 = _take_camera(cam, "2d", cam.offset)
	var view_h := cam.get_viewport_rect().size.y / maxf(cam.zoom.y, 0.001)
	var px := cfg.shake_max_offset_px * (view_h / 720.0) * s
	var off := Vector2(nx, ny) * px
	cam.offset = base + off
	_cam_written = cam.offset
	_last_offset = Vector3(off.x, off.y, 0.0)
	# Camera2D: offset only. Its rotation belongs to the game (and is ignored unless ignore_rotation=false).


func _shake_canvas(cfg: JuiceConfig, s: float, nx: float, ny: float, nr: float) -> void:
	var vp: Viewport = tree().root
	if vp == null:
		return
	var base: Transform2D = _take_camera(vp, "canvas", vp.canvas_transform)
	var px := cfg.shake_max_offset_px * (vp.get_visible_rect().size.y / 720.0) * s
	var off := Vector2(nx, ny) * px
	var roll := deg_to_rad(cfg.shake_max_roll_deg) * s * nr
	var c := vp.get_visible_rect().size * 0.5
	var xf := Transform2D(roll, c) * Transform2D(0.0, -c) * base
	xf.origin += off
	vp.canvas_transform = xf
	_cam_written = xf
	_last_offset = Vector3(off.x, off.y, rad_to_deg(roll))


func _clear_camera() -> void:
	if _cam_id == 0:
		return
	var obj := instance_from_id(_cam_id) if _cam_id > 0 else null
	if is_instance_valid(obj) and _cam_written != null:
		match _cam_kind:
			"3d":
				if _same((obj as Camera3D).transform, _cam_written):
					(obj as Camera3D).transform = _cam_base
			"2d":
				if _same((obj as Camera2D).offset, _cam_written):
					(obj as Camera2D).offset = _cam_base
			"canvas":
				if _same((obj as Viewport).canvas_transform, _cam_written):
					(obj as Viewport).canvas_transform = _cam_base
	_cam_id = 0
	_cam_written = null
	_cam_base = null
	_cam_kind = ""


## Current shake offset (2D: px x, px y, roll deg; 3D: yaw deg, pitch deg, roll deg). For tests.
func current_offset() -> Vector3:
	return _last_offset


# ------------------------------------------------------------------ flash
func _flash_allowed(id: int) -> bool:
	var now := Time.get_ticks_usec()
	var arr: Array = _flash_starts.get(id, [])
	arr = arr.filter(func(t: int) -> bool: return now - t < 1000000)
	if arr.size() >= config().flash_max_per_s:
		_flash_starts[id] = arr
		return false
	arr.append(now)
	_flash_starts[id] = arr
	if _flash_starts.size() > 256:
		_flash_starts.clear()
	return true


func _flash_parts(target: Node) -> Array:
	var parts: Array = []
	var cands: Array = [target]
	cands.append_array(target.find_children("*", "", true, false))
	for n in cands:
		if n is GeometryInstance3D and not (n is GPUParticles3D or n is CPUParticles3D or n is Label3D):
			parts.append(n)
		elif (n is Sprite2D or n is AnimatedSprite2D or n is Polygon2D or n is TextureRect or n is NinePatchRect or n is MeshInstance2D):
			parts.append(n)
		if parts.size() >= 32:
			break
	return parts


func _flash(target: Node, color: Color, duration: float) -> void:
	var amount := clampf(JuiceSettings.get_flash_scale(), 0.0, 1.0)
	if amount <= 0.0 or duration <= 0.0:
		return
	if not _flash_allowed(target.get_instance_id()):
		return
	flashes_started += 1
	var hold := clampf(config().flash_hold, 0.0, 1.0)
	for part in _flash_parts(target):
		var mat := _flash_material(part)
		if mat == null:
			# a CanvasItem with a foreign material: brighten with self_modulate instead
			if part is CanvasItem:
				var ci := part as CanvasItem
				var base: Color = ci.get_meta("_juice_mod", ci.self_modulate)
				ci.set_meta("_juice_mod", base)
				ci.self_modulate = base.lerp(Color(color.r * 3.0, color.g * 3.0, color.b * 3.0, base.a), amount)
				var tm := ci.create_tween().set_ignore_time_scale(true)
				tm.tween_interval(duration * hold)
				tm.tween_property(ci, "self_modulate", base, duration * (1.0 - hold))
				tm.finished.connect(ci.remove_meta.bind("_juice_mod"))
			continue
		mat.set_shader_parameter("flash_color", color)
		mat.set_shader_parameter("flash_amount", amount)
		var tw: Tween = (part as Node).create_tween().set_ignore_time_scale(true)
		tw.tween_interval(duration * hold)
		tw.tween_method(func(v: float) -> void: mat.set_shader_parameter("flash_amount", v), amount, 0.0, duration * (1.0 - hold))
		tw.finished.connect(_flash_done.bind(part, mat))


## The ShaderMaterial to drive for one part, installing juice_kit's when needed (restored in _flash_done).
func _flash_material(part: Node) -> ShaderMaterial:
	if part is GeometryInstance3D:
		var gi := part as GeometryInstance3D
		var own: ShaderMaterial = gi.get_meta("_juice_flash_mat") if gi.has_meta("_juice_flash_mat") else null
		if own == null:
			own = ShaderMaterial.new()
			own.shader = load(SHADER_DIR + "hit_flash_3d.gdshader")
			gi.set_meta("_juice_flash_mat", own)
		if gi.material_overlay != own:
			gi.set_meta("_juice_prev_overlay", gi.material_overlay)
			gi.material_overlay = own
		return own
	var ci := part as CanvasItem
	if ci.material is ShaderMaterial and _has_uniform((ci.material as ShaderMaterial).shader, "flash_amount"):
		return ci.material as ShaderMaterial
	if ci.material == null:
		var m: ShaderMaterial = ci.get_meta("_juice_flash_mat") if ci.has_meta("_juice_flash_mat") else null
		if m == null:
			m = ShaderMaterial.new()
			m.shader = load(SHADER_DIR + "hit_flash_2d.gdshader")
			ci.set_meta("_juice_flash_mat", m)
		ci.material = m
		ci.set_meta("_juice_installed", true)
		return m
	return null


func _flash_done(part: Node, mat: ShaderMaterial) -> void:
	if not is_instance_valid(part):
		return
	mat.set_shader_parameter("flash_amount", 0.0)
	if part is GeometryInstance3D:
		var gi := part as GeometryInstance3D
		if gi.material_overlay == mat:
			gi.material_overlay = gi.get_meta("_juice_prev_overlay") if gi.has_meta("_juice_prev_overlay") else null
		if gi.has_meta("_juice_prev_overlay"):
			gi.remove_meta("_juice_prev_overlay")
	elif part.has_meta("_juice_installed"):
		# give the default material back so 2D batching is not broken between hits
		if (part as CanvasItem).material == mat:
			(part as CanvasItem).material = null
		part.remove_meta("_juice_installed")


static func _has_uniform(sh: Shader, name: String) -> bool:
	if sh == null:
		return false
	for u in sh.get_shader_uniform_list():
		if u.name == name:
			return true
	return false


# ------------------------------------------------------------------ spawn + pool
func resolve_effect(effect: String, two_d: bool) -> String:
	if effect.begins_with("res://") or effect.begins_with("uid://"):
		return effect
	var dir := config().effects_dir.trim_suffix("/")
	var cands := ["%s/%s_2d.tscn" % [dir, effect], "%s/%s.tscn" % [dir, effect]] if two_d else ["%s/%s.tscn" % [dir, effect], "%s/%s_3d.tscn" % [dir, effect]]
	for c in cands:
		if ResourceLoader.exists(c):
			return c
	return ""


func _spawn(effect: String, at: Variant) -> Node:
	var two_d := at is Vector2 or at is Node2D or at is Control
	var path := resolve_effect(effect, two_d)
	if path == "":
		push_warning("Juice.spawn: no effect '%s' (looked in %s)" % [effect, config().effects_dir])
		return null
	var node := _take_pooled(path)
	if node == null:
		var ps := _scene(path)
		if ps == null:
			push_warning("Juice.spawn: cannot load %s" % path)
			return null
		node = ps.instantiate()
		node.set_meta("_juice_path", path)
	var parent: Node = spawn_parent(at)
	if node.get_parent() != parent:
		if node.get_parent():
			node.get_parent().remove_child(node)
		parent.add_child(node)
	if node is Node3D:
		if at is Vector3:
			(node as Node3D).global_position = at
		elif at is Node3D:
			(node as Node3D).global_position = (at as Node3D).global_position
		elif at != null:
			push_warning("Juice.spawn: %s is a 3D effect but 'at' is not a Vector3/Node3D" % path)
	elif node is Node2D:
		if at is Vector2:
			(node as Node2D).global_position = at
		elif at is Node2D:
			(node as Node2D).global_position = (at as Node2D).global_position
		elif at is Control:
			(node as Node2D).position = (at as Control).size * 0.5
		elif at != null:
			push_warning("Juice.spawn: %s is a 2D effect but 'at' is not a Vector2/Node2D/Control" % path)
	if node.has_method("play"):
		node.call("play")
	return node


## Keep an effect scene loaded (VfxWarmup calls it): spawn() then never reads it from disk mid-game.
static func keep_scene(path: String, ps: PackedScene) -> void:
	var j := instance()
	if j and ps:
		j._scenes[path] = ps


func _scene(path: String) -> PackedScene:
	var ps: PackedScene = _scenes.get(path)
	if ps == null:
		ps = load(path) as PackedScene
		if ps:
			_scenes[path] = ps
	return ps


func _take_pooled(path: String) -> Node:
	var list: Array = _pool.get(path, [])
	while list.size():
		var n: Node = list.pop_back()
		if is_instance_valid(n) and not n.is_queued_for_deletion():
			return n
	return null


## Called by VfxEffect3D/2D when a pooled effect is done. Returns false if the pool is full (caller frees).
func release(node: Node) -> bool:
	var path: String = node.get_meta("_juice_path", "")
	var cap := config().pool_size
	if path == "" or cap <= 0:
		return false
	var list: Array = _pool.get(path, [])
	if list.size() >= cap:
		return false
	if node.get_parent():
		node.get_parent().remove_child(node)
	list.append(node)
	_pool[path] = list
	return true


## Instances currently parked in the pool (all effects). For leak checks in tests.
func pooled_count() -> int:
	var n := 0
	for l in _pool.values():
		n += (l as Array).size()
	return n


# ------------------------------------------------------------------ shockwave / scale / dissolve
## Where spawned things go: the current scene, or - for a node rendered in another viewport (SubViewport
## pixel-art setups, editor previews, the film stage) - that viewport. Controls host their own effects.
static func spawn_parent(at: Variant) -> Node:
	var t := tree()
	if at is Control:
		return at
	var scene: Node = t.current_scene if t.current_scene != null else t.root
	if at is Node and (at as Node).is_inside_tree():
		var vp := (at as Node).get_viewport()
		if vp != t.root and not (scene.is_inside_tree() and scene.get_viewport() == vp):
			return vp
	return scene


func _screen_pos(at: Variant, vp: Viewport) -> Variant:
	if at is Node3D:
		at = (at as Node3D).global_position
	elif at is Node2D:
		at = (at as Node2D).global_position
	if at is Vector3:
		var cam := vp.get_camera_3d()
		if cam == null or cam.is_position_behind(at):
			return null
		return cam.unproject_position(at)
	if at is Vector2:
		return vp.canvas_transform * (at as Vector2)
	return null


func _shockwave(at: Variant, strength: float, duration: float, max_radius: float) -> void:
	var vp: Viewport = (at as Node).get_viewport() if at is Node and (at as Node).is_inside_tree() else tree().root
	var sp: Variant = _screen_pos(at, vp)
	if sp == null:
		return
	var size := vp.get_visible_rect().size
	var layer := CanvasLayer.new()
	layer.layer = 90
	var rect := ColorRect.new()
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	var mat := ShaderMaterial.new()
	mat.shader = load(SHADER_DIR + "shockwave.gdshader")
	mat.set_shader_parameter("center", (sp as Vector2) / size)
	mat.set_shader_parameter("aspect", size.x / maxf(size.y, 1.0))
	rect.material = mat
	layer.add_child(rect)
	mat.set_shader_parameter("strength", strength)
	var start := func() -> void:
		var tw := layer.create_tween().set_parallel(true)
		tw.tween_method(func(r: float) -> void: mat.set_shader_parameter("radius", r), 0.0, max_radius, duration).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		tw.tween_method(func(st: float) -> void: mat.set_shader_parameter("strength", st), strength, 0.0, duration).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
		tw.chain().tween_callback(layer.queue_free)
	layer.ready.connect(start)
	vp.add_child.call_deferred(layer)


static func _scale_fx(node: Node, amount: float, duration: float, squash_mode: bool) -> void:
	if not is_instance_valid(node) or not (node is Node2D or node is Node3D or node is Control):
		return
	if JuiceSettings.get_reduce_motion():
		amount *= 0.4
	var base: Variant = node.get_meta("_juice_base_scale", node.get("scale"))
	node.set_meta("_juice_base_scale", base)
	var prev: Tween = node.get_meta("_juice_scale_tween") if node.has_meta("_juice_scale_tween") else null
	if prev and prev.is_valid():
		prev.kill()
	var peak: Variant
	if node is Node3D:
		peak = (base as Vector3) * (Vector3(1.0 + amount, 1.0 - amount, 1.0 + amount) if squash_mode else Vector3.ONE * (1.0 + amount))
	else:
		peak = (base as Vector2) * (Vector2(1.0 + amount, 1.0 - amount) if squash_mode else Vector2.ONE * (1.0 + amount))
	node.set("scale", peak)
	var tw := node.create_tween().set_ignore_time_scale(true)
	tw.tween_property(node, "scale", base, duration).set_trans(Tween.TRANS_BACK if not squash_mode else Tween.TRANS_ELASTIC).set_ease(Tween.EASE_OUT)
	tw.tween_callback(node.remove_meta.bind("_juice_base_scale"))
	tw.tween_callback(node.remove_meta.bind("_juice_scale_tween"))
	node.set_meta("_juice_scale_tween", tw)


func _dissolve(target: Node, duration: float, edge_color: Color, free_after: bool) -> void:
	var noise: Texture2D = null
	var tex_path := config().effects_dir.path_join("textures/noise.png")
	if ResourceLoader.exists(tex_path):
		noise = load(tex_path)
	else:
		var nt := NoiseTexture2D.new()
		nt.noise = FastNoiseLite.new()
		nt.seamless = true
		noise = nt
	var mats: Array[ShaderMaterial] = []
	var parts: Array = _flash_parts(target)
	for part in parts:
		var m := ShaderMaterial.new()
		m.set_shader_parameter("noise_tex", noise)
		m.set_shader_parameter("edge_color", edge_color)
		if part is GeometryInstance3D:
			m.shader = load(SHADER_DIR + "dissolve_3d.gdshader")
			var src: Material = null
			if part is MeshInstance3D and (part as MeshInstance3D).mesh:
				src = (part as MeshInstance3D).get_active_material(0)
			if src is BaseMaterial3D:
				m.set_shader_parameter("albedo", (src as BaseMaterial3D).albedo_color)
				if (src as BaseMaterial3D).albedo_texture:
					m.set_shader_parameter("albedo_tex", (src as BaseMaterial3D).albedo_texture)
			(part as GeometryInstance3D).material_override = m
		else:
			m.shader = load(SHADER_DIR + "dissolve_2d.gdshader")
			(part as CanvasItem).material = m
		mats.append(m)
	if mats.is_empty():
		if free_after:
			target.queue_free()
		return
	var set_p := func(p: float) -> void:
		for m in mats:
			m.set_shader_parameter("progress", p)
	var tw := target.create_tween()
	tw.tween_method(set_p, 0.0, 1.0, duration)
	if free_after:
		tw.tween_callback(target.queue_free)
