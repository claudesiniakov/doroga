extends SceneTree
## Test stand for juice (headless, real time): shake curve, hitstop timing and time_scale restoration
## (overlap, pause, scene change, a game that changes time_scale itself), accessibility scales, hit flash
## install/restore and its rate limit. Optionally tests the project's OWN hitstop function.
##   --preset light|medium|heavy (from JuiceConfig.presets)  [--trauma 0.4 --frames 6]  [--2d]
##   [--hitstop-fn res://path.gd:method [--fn-arg 6]]   call it (static, or on an instance) and check restore
##   --out <dir>   writes juice_test.json (curves) for the chart
## Every check prints "FX CHECK PASS|WARN|FAIL id: msg".

var fails := 0
var warns := 0
var checks := []


func _initialize() -> void:
	_run.call_deferred()


func check(level: String, id: String, msg: String) -> void:
	print("FX CHECK %s %s: %s" % [level, id, msg])
	checks.append({"level": level, "id": id, "msg": msg})
	if level == "FAIL":
		fails += 1
	elif level == "WARN":
		warns += 1


func frame() -> void:
	await process_frame


func wait_ms(ms: float) -> void:
	var end := Time.get_ticks_usec() + int(ms * 1000.0)
	while Time.get_ticks_usec() < end:
		await process_frame


func _run() -> void:
	Engine.max_fps = 240
	var a := JuiceKitTool.args()
	var out := String(a.get("out", "user://juice_test"))
	var two_d := a.has("2d")
	var cfg := JuiceConfig.get_config()
	JuiceSettings.set_shake_scale(1.0, false)
	JuiceSettings.set_flash_scale(1.0, false)
	JuiceSettings.set_reduce_motion(false, false)
	var preset_name := String(a.get("preset", "medium"))
	var preset: Dictionary = cfg.presets.get(preset_name, {})
	var trauma := float(a.get("trauma", preset.get("trauma", 0.4)))
	var frames := int(a.get("frames", preset.get("hitstop_frames", 6)))
	print("FX PRESET %s trauma=%.2f hitstop=%d frames (%.0f ms at 60 FPS) time_scale_during=%.2f shake: %s" % [preset_name, trauma, frames, frames / 60.0 * 1000.0, cfg.hitstop_time_scale,
		"%.0f px at trauma 1 (720p), exp %.1f, decay %.2f/s, %.0f Hz" % [cfg.shake_max_offset_px, cfg.shake_exponent, cfg.shake_decay, cfg.shake_frequency] if two_d else "%.1f deg yaw/pitch + %.1f deg roll at trauma 1, exp %.1f, decay %.2f/s, %.0f Hz" % [cfg.shake_max_angle_deg, cfg.shake_max_roll_deg, cfg.shake_exponent, cfg.shake_decay, cfg.shake_frequency]])

	if a.has("hitstop-fn"):
		await _test_custom(String(a["hitstop-fn"]), a.get("fn-arg", frames))
		_finish(out, {})
		return

	# ---- scene with a camera
	var scene := _make_scene(two_d)
	root.add_child(scene)
	current_scene = scene
	var j := Juice.instance()
	await frame()
	await frame()
	if not is_instance_valid(j) or not j.is_inside_tree():
		check("FAIL", "runtime", "Juice helper node was not added under the root")
		_finish(out, {})
		return
	check("PASS", "runtime", "Juice works without an autoload (helper %s, process ALWAYS, priority %d)" % [j.get_path(), j.process_priority])

	# ---- shake curve
	var cam: Node = scene.get_node("Cam")
	var base_xf: Variant = (cam as Camera3D).transform if not two_d else (cam as Camera2D).offset
	var curve := {"t": [], "x": [], "y": [], "roll": [], "trauma": [], "time_scale": []}
	var t0 := Time.get_ticks_usec()
	Juice.shake(trauma)
	Juice.hitstop(frames)
	var hs_start := Time.get_ticks_usec()
	var hs_ms := -1.0
	var ts_during := -1.0
	var peak := Vector3.ZERO
	var last_nonzero := 0.0
	var last_sample := -1.0
	while true:
		await frame()
		var t := (Time.get_ticks_usec() - t0) / 1000000.0
		var off := j.current_offset()
		peak = Vector3(maxf(peak.x, absf(off.x)), maxf(peak.y, absf(off.y)), maxf(peak.z, absf(off.z)))
		if off.length() > 0.0001:
			last_nonzero = t
		if ts_during < 0.0 and Engine.time_scale < 0.999:
			ts_during = Engine.time_scale
		if hs_ms < 0.0 and is_equal_approx(Engine.time_scale, 1.0) and Time.get_ticks_usec() > hs_start + 1000:
			hs_ms = (Time.get_ticks_usec() - hs_start) / 1000.0
		if t - last_sample >= 0.008:
			last_sample = t
			curve.t.append(JuiceKitTool.r3(t))
			curve.x.append(JuiceKitTool.r3(off.x))
			curve.y.append(JuiceKitTool.r3(off.y))
			curve.roll.append(JuiceKitTool.r3(off.z))
			curve.trauma.append(JuiceKitTool.r3(j.trauma))
			curve.time_scale.append(JuiceKitTool.r3(Engine.time_scale))
		if t > maxf(trauma / maxf(cfg.shake_decay, 0.01) + 0.3, frames / 60.0 + 0.3):
			break
	var s := pow(trauma, cfg.shake_exponent)
	var expect_ms := frames / 60.0 * 1000.0
	if two_d:
		var view_h := (cam as Camera2D).get_viewport_rect().size.y
		var lim := cfg.shake_max_offset_px * (view_h / 720.0) * s
		check("PASS" if peak.x <= lim + 0.01 and peak.y <= lim + 0.01 else "FAIL", "shake.peak", "peak offset %.1f / %.1f px (limit %.1f px = max %.0f px x trauma^%.0f %.2f x view %.0f/720)" % [peak.x, peak.y, lim, cfg.shake_max_offset_px, cfg.shake_exponent, s, view_h])
	else:
		var lim3 := cfg.shake_max_angle_deg * s
		check("PASS" if peak.x <= lim3 + 0.001 and peak.y <= lim3 + 0.001 else "FAIL", "shake.peak", "peak yaw %.2f deg, pitch %.2f deg, roll %.2f deg (limits %.2f / %.2f deg = max x trauma^%.0f %.2f)" % [peak.x, peak.y, peak.z, lim3, cfg.shake_max_roll_deg * s, cfg.shake_exponent, s])
	if s > 0.02:
		check("PASS" if peak.length() > 0.0 else "FAIL", "shake.visible", "the camera moved" if peak.length() > 0.0 else "no camera movement at trauma %.2f" % trauma)
	var decay_expect := trauma / maxf(cfg.shake_decay, 0.01)
	check("PASS" if absf(last_nonzero - decay_expect) < 0.12 else "WARN", "shake.decay", "shake ended after %.2f s (trauma %.2f / decay %.2f per s = %.2f s)" % [last_nonzero, trauma, cfg.shake_decay, decay_expect])
	var restored: bool = (cam as Camera3D).transform.is_equal_approx(base_xf) if not two_d else (cam as Camera2D).offset.is_equal_approx(base_xf)
	check("PASS" if restored else "FAIL", "shake.restore", "camera back to its own transform/offset after the shake" if restored else "camera left offset after the shake")
	if frames <= 0:
		check("PASS", "hitstop.scale", "preset has no hitstop (routine hits: 0 hitstop in 8/8 profitable games)")
	else:
		check("PASS" if absf(ts_during - cfg.hitstop_time_scale) < 0.001 else "FAIL", "hitstop.scale", "time_scale during hitstop %.3f (config %.3f)" % [ts_during, cfg.hitstop_time_scale])
	var tol := 1000.0 / 60.0 + 6.0
	if frames > 0:
		check("PASS" if hs_ms >= expect_ms - 1.0 and hs_ms <= expect_ms + tol else "WARN", "hitstop.duration", "%.1f ms measured for %d frames (%.1f ms expected, +1 frame tolerance)" % [hs_ms, frames, expect_ms])
	check("PASS" if is_equal_approx(Engine.time_scale, 1.0) else "FAIL", "time_scale.restore", "Engine.time_scale = %.3f after the hitstop" % Engine.time_scale)

	# ---- overlap: second, longer hitstop during the first
	Juice.hitstop(6)
	await wait_ms(40)
	Juice.hitstop(12)
	var ov0 := Time.get_ticks_usec()
	while Engine.time_scale < 0.999 and Time.get_ticks_usec() - ov0 < 2000000:
		await frame()
	var ov_ms := (Time.get_ticks_usec() - ov0) / 1000.0
	check("PASS" if is_equal_approx(Engine.time_scale, 1.0) and absf(ov_ms - 200.0) < 25.0 else "FAIL", "hitstop.overlap", "hitstop(6) then hitstop(12) 40 ms later: freeze lasted %.0f ms after the 2nd call (expected ~200), time_scale %.3f" % [ov_ms, Engine.time_scale])

	# ---- pause during hitstop
	Juice.hitstop(10)
	await frame()
	paused = true
	await wait_ms(260)
	var ts_paused := Engine.time_scale
	paused = false
	check("PASS" if is_equal_approx(ts_paused, 1.0) else "FAIL", "hitstop.paused", "SceneTree paused during a hitstop: time_scale %.3f afterwards" % ts_paused)

	# ---- scene change during hitstop
	Juice.hitstop(10)
	await frame()
	var other := PackedScene.new()
	var n2 := Node3D.new() if not two_d else Node2D.new()
	other.pack(n2)
	n2.free()
	change_scene_to_packed(other)
	await wait_ms(260)
	check("PASS" if is_equal_approx(Engine.time_scale, 1.0) and is_instance_valid(j) else "FAIL", "hitstop.scene_change", "scene changed during a hitstop: time_scale %.3f, helper %s" % [Engine.time_scale, "alive" if is_instance_valid(j) and j.is_inside_tree() else "GONE"])

	# ---- the game changes time_scale itself during a hitstop: Juice must not fight it
	Juice.hitstop(10)
	await frame()
	Engine.time_scale = 0.5
	await wait_ms(260)
	var ext := Engine.time_scale
	Engine.time_scale = 1.0
	check("PASS" if is_equal_approx(ext, 0.5) else "FAIL", "hitstop.external", "game set time_scale 0.5 during a hitstop: it stayed %.3f (Juice does not overwrite a value it did not write)" % ext)

	# ---- accessibility
	var scene2 := _make_scene(two_d)
	root.add_child(scene2)
	JuiceSettings.set_shake_scale(0.0, false)
	Juice.shake(1.0)
	var mx := 0.0
	for i in 30:
		await frame()
		mx = maxf(mx, j.current_offset().length())
	check("PASS" if mx == 0.0 else "FAIL", "a11y.shake_scale", "shake_scale 0 -> max offset %.3f" % mx)
	JuiceSettings.set_shake_scale(1.0, false)
	JuiceSettings.set_reduce_motion(true, false)
	j.trauma = 0.0
	Juice.shake(1.0)
	mx = 0.0
	for i in 30:
		await frame()
		mx = maxf(mx, j.current_offset().length())
	check("PASS" if mx == 0.0 else "FAIL", "a11y.reduce_motion", "reduce_motion -> max offset %.3f" % mx)
	JuiceSettings.set_reduce_motion(false, false)
	j.trauma = 0.0
	await wait_ms(50)

	# ---- flash: install, fade, restore; rate limit
	var target: Node = scene2.get_node("Target")
	var part: Node = target if two_d else target
	Juice.flash(target, Color.WHITE, 0.1)
	await frame()
	var during: Variant = (part as CanvasItem).material if two_d else (part as GeometryInstance3D).material_overlay
	var amt: float = float((during as ShaderMaterial).get_shader_parameter("flash_amount")) if during is ShaderMaterial else 0.0
	await wait_ms(180)
	var after: Variant = (part as CanvasItem).material if two_d else (part as GeometryInstance3D).material_overlay
	check("PASS" if during is ShaderMaterial and amt > 0.5 and after == null else "FAIL", "flash.restore", "flash material installed (amount %.2f) and removed after the fade (%s)" % [amt, "ok" if after == null else "still set"])
	JuiceSettings.set_flash_scale(0.0, false)
	Juice.flash(target, Color.WHITE, 0.1)
	await frame()
	var off_mat: Variant = (part as CanvasItem).material if two_d else (part as GeometryInstance3D).material_overlay
	check("PASS" if off_mat == null else "FAIL", "a11y.flash_scale", "flash_scale 0 -> no flash")
	JuiceSettings.set_flash_scale(1.0, false)
	await wait_ms(1100)
	var starts := 0
	for i in 6:
		var before := j.flashes_started
		Juice.flash(target, Color.WHITE, 0.05)
		if j.flashes_started > before:
			starts += 1
		await wait_ms(60)
	check("PASS" if starts <= cfg.flash_max_per_s else "FAIL", "flash.rate_limit", "6 flash calls in 0.36 s -> %d flashes started (limit %d per second, WCAG 2.3.1)" % [starts, cfg.flash_max_per_s])
	await wait_ms(200)
	check("PASS" if is_equal_approx(Engine.time_scale, 1.0) else "FAIL", "time_scale.final", "Engine.time_scale = %.3f at the end of the test" % Engine.time_scale)
	_finish(out, curve)


func _make_scene(two_d: bool) -> Node:
	if two_d:
		var r := Node2D.new()
		var cam := Camera2D.new()
		cam.name = "Cam"
		r.add_child(cam)
		cam.enabled = true
		var spr := Sprite2D.new()
		spr.name = "Target"
		var img := Image.create(32, 32, false, Image.FORMAT_RGBA8)
		img.fill(Color(0.3, 0.4, 0.8))
		spr.texture = ImageTexture.create_from_image(img)
		r.add_child(spr)
		return r
	var r3 := Node3D.new()
	var cam3 := Camera3D.new()
	cam3.name = "Cam"
	cam3.position = Vector3(0, 2, 6)
	r3.add_child(cam3)
	cam3.current = true
	var m := MeshInstance3D.new()
	m.name = "Target"
	m.mesh = CapsuleMesh.new()
	r3.add_child(m)
	return r3


func _test_custom(spec: String, arg: Variant) -> void:
	var path := spec.get_slice(":", 0) if not spec.begins_with("res://") else "res://" + spec.trim_prefix("res://").get_slice(":", 0)
	var method := spec.get_slice(":", spec.count(":"))
	var sc := load(path) as Script
	if sc == null:
		check("FAIL", "custom.load", "cannot load %s" % path)
		return
	var holder := Node.new()
	holder.set_script(sc)
	root.add_child(holder)
	await frame()
	if not holder.has_method(method):
		check("FAIL", "custom.method", "%s has no method %s" % [path, method])
		return
	var ts0 := Engine.time_scale
	var t0 := Time.get_ticks_usec()
	holder.call(method, int(arg))
	var min_ts := Engine.time_scale
	var back_ms := -1.0
	while Time.get_ticks_usec() - t0 < 2000000:
		await frame()
		min_ts = minf(min_ts, Engine.time_scale)
		if back_ms < 0.0 and is_equal_approx(Engine.time_scale, ts0) and min_ts < ts0:
			back_ms = (Time.get_ticks_usec() - t0) / 1000.0
	check("PASS" if min_ts < ts0 else "WARN", "custom.freezes", "%s(%s) lowered time_scale to %.3f" % [method, str(arg), min_ts])
	if is_equal_approx(Engine.time_scale, ts0):
		check("PASS", "time_scale_restore", "time_scale back to %.3f after %.0f ms" % [ts0, back_ms])
	else:
		check("FAIL", "time_scale_restore", "time_scale stuck at %.3f 2000 ms after %s(%s) (a timer scaled by time_scale never fires at ~0: use create_timer(t, true, false, true) or Juice.hitstop)" % [Engine.time_scale, method, str(arg)])
	Engine.time_scale = ts0


func _finish(out: String, curve: Dictionary) -> void:
	JuiceKitTool.save_json(out.path_join("juice_test.json"), {"checks": checks, "curve": curve, "config": {
		"shake_max_offset_px": JuiceConfig.get_config().shake_max_offset_px, "shake_max_angle_deg": JuiceConfig.get_config().shake_max_angle_deg,
		"shake_max_roll_deg": JuiceConfig.get_config().shake_max_roll_deg, "hitstop_time_scale": JuiceConfig.get_config().hitstop_time_scale}})
	JuiceKitTool.say("DATA", out.path_join("juice_test.json"))
	var level := "FAIL" if fails else ("WARN" if warns else "PASS")
	JuiceKitTool.say("RESULT", "%s juice test (%d checks, %d warn, %d fail)" % [level, checks.size(), warns, fails])
	Engine.time_scale = 1.0
	quit(2 if fails else 0)
