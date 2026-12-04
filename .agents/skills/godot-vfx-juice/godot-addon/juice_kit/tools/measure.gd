extends SceneTree
## Measure an effect (windowed, vsync off, run with --fixed-fps): frames for coverage + flash analysis,
## render monitors, first-emission pipeline compilations, lifetime / finished / freed, node leaks,
## visibility box vs the real particle bounds, overdraw (3D debug draw, calibrated), GPU time.
##   --effect res://vfx/x.tscn --out <dir> [--fps 60] [--duration s] [--size 640x360] [--height m]
##   [--context res://level.tscn] [--at x,y,z | --at-node Name] [--leak-wait 1.0] [--no-overdraw]
##   [--repeat n --interval s] [--warm]   (--warm: run VfxWarmup on the effect first, as a loading screen would)
## Writes <out>/f_####.png, od_####.png, od_cal_*.png and <out>/measure.json; fx.mjs analyses them.

const MON := [Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME, Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME, Performance.RENDER_TOTAL_OBJECTS_IN_FRAME]


func _initialize() -> void:
	_run.call_deferred()


func _mon() -> Array:
	return [int(Performance.get_monitor(MON[0])), int(Performance.get_monitor(MON[1])), int(Performance.get_monitor(MON[2]))]


func _run() -> void:
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	# the renderer actually running (a --rendering-method override included)
	var renderer := RenderingServer.get_current_rendering_method()
	# GLES3 particles_get_current_aabb fails in 4.7.1 (buffer size error, empty AABB): no capture there
	var can_capture := renderer != "gl_compatibility"
	var a := JuiceKitTool.args()
	var path := String(a.get("effect", ""))
	var out := String(a.get("out", ""))
	if path == "" or out == "":
		JuiceKitTool.err("usage: --effect res://vfx/x.tscn --out <dir>")
		quit(3)
		return
	var ps := load(path) as PackedScene
	if ps == null:
		JuiceKitTool.err("cannot load %s" % path)
		quit(3)
		return
	DirAccess.make_dir_recursive_absolute(out)
	var probe := ps.instantiate()
	var dim := "3d" if probe is Node3D else "2d"
	var has_root_script := probe.has_signal("finished") and "looping" in probe
	var looping := bool(probe.get("looping")) if "looping" in probe else false
	var one_shot_layers := 0
	var bounds: Variant = null
	var layer_info := []
	for p in JuiceKitTool.particles_in(probe):
		if p.get("one_shot"):
			one_shot_layers += 1
		var b: Variant = p.get("visibility_aabb") if dim == "3d" else p.get("visibility_rect")
		if b != null:
			bounds = b if bounds == null else bounds.merge(b)
		var li := {"name": String(p.name), "class": p.get_class(), "amount": int(p.get("amount")), "lifetime": float(p.get("lifetime")),
			"one_shot": bool(p.get("one_shot")), "preprocess": float(p.get("preprocess")), "trail": bool(p.get("trail_enabled")) if "trail_enabled" in p else false}
		if p is GPUParticles2D and (p as GPUParticles2D).texture:
			var pm := (p as GPUParticles2D).process_material as ParticleProcessMaterial
			var tx := (p as GPUParticles2D).texture
			var sc := pm.scale_max if pm else 1.0
			li["area_px"] = float(tx.get_width() * tx.get_height()) * sc * sc
		layer_info.append(li)
	if not looping and one_shot_layers == 0 and layer_info.size() > 0:
		looping = true  # plain emitting particles without a juice_kit root: treat as continuous
	var max_life := float(probe.get("max_life")) if "max_life" in probe else 0.0
	if max_life <= 0.0:
		for li in layer_info:
			max_life = maxf(max_life, float(li.lifetime))
		max_life += 1.0
	probe.free()
	var fps := float(a.get("fps", 60))
	var duration := float(a.get("duration", 2.0 if looping else minf(max_life, 5.0)))
	var leak_wait := float(a.get("leak-wait", 1.0))
	var repeat := int(a.get("repeat", 1))
	var interval := float(a.get("interval", 0.25))
	var sz := String(a.get("size", "640x360")).split("x")
	var size := Vector2i(int(sz[0]), int(sz[1]))
	var stage := JuiceKitStage.new(self, dim, size)
	var ctx := String(a.get("context", ""))
	if ctx != "":
		var e := stage.use_context(ctx, JuiceKitTool.vec(String(a.at)) if a.has("at") else null, String(a.get("at-node", "")))
		if e != "":
			JuiceKitTool.err(e)
			quit(3)
			return
		await stage.settle_context()
	else:
		stage.neutral(bounds, float(a.get("height", 0.0)), "dark", "gameplay")
	var rid := stage.viewport.get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(rid, true)
	for i in 20:
		await RenderingServer.frame_post_draw
	# ---- baseline
	var base_mon := [0, 0, 0]
	var base_gpu := []
	var frames := []
	var pre := int(round(fps * 0.25))
	for i in pre:
		await RenderingServer.frame_post_draw
		var m := _mon()
		for k in 3:
			base_mon[k] += m[k]
		base_gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(rid))
		var f := "%s/f_%04d.png" % [out, frames.size()]
		stage.capture().save_png(f)
		frames.append({"t": JuiceKitTool.r3((i - pre) / fps), "file": f, "mon": m})
	for k in 3:
		base_mon[k] = int(round(base_mon[k] / float(pre)))
	# the Juice helper is created on first use (effects call it when they dispose): create it before counting
	Juice.instance()
	await process_frame
	var warmed := -1
	if a.has("warm"):
		var w := VfxWarmup.new()
		w.effects = PackedStringArray([path])
		w.nearly_invisible = false
		stage.spawn_parent.add_child(w)
		warmed = await w.done
		w.queue_free()
		for i in 30:
			await RenderingServer.frame_post_draw
	var nodes_before := int(Performance.get_monitor(Performance.OBJECT_NODE_COUNT))
	var comp0 := VfxWarmup.compilations()
	# ---- run 1 (cold): frames, monitors, compilations, finished/freed, bounds overflow
	var st := {"now": 0.0, "finished": -1.0, "freed": -1.0}
	var fx: Node = null
	var spawned := 0
	var peak := [0, 0, 0]
	var gpu := []
	var comp_first := -1
	var overflow := 0.0
	var overflow_layer := ""
	var captured_box: Variant = null
	var n := 0
	var t := 0.0
	var stop_at := duration if looping else max_life + leak_wait
	while true:
		t = n / fps
		st.now = t
		if spawned < repeat and t >= spawned * interval - 0.0001:
			fx = stage.spawn(ps)
			spawned += 1
			if fx.has_signal("finished"):
				fx.connect("finished", func() -> void: st.finished = st.now if float(st.finished) < 0.0 else st.finished)
			if spawned == repeat:
				fx.tree_exited.connect(func() -> void: st.freed = st.now)
		await RenderingServer.frame_post_draw
		var m := _mon()
		for k in 3:
			peak[k] = maxi(peak[k], m[k])
		gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(rid))
		var f := "%s/f_%04d.png" % [out, frames.size()]
		stage.capture().save_png(f)
		frames.append({"t": JuiceKitTool.r3(t), "file": f, "mon": m})
		if n == int(fps * 0.5):
			comp_first = VfxWarmup.compilations() - comp0
		# real particle bounds vs the visibility box (the culling box): overflow = pop at screen edges
		if can_capture and n % 3 == 1 and is_instance_valid(fx) and fx.is_inside_tree():
			for p in JuiceKitTool.particles_in(fx):
				if p is GPUParticles3D:
					var cap := (p as GPUParticles3D).capture_aabb()
					var vis := (p as GPUParticles3D).visibility_aabb
					if cap.size.length() > 0.0:
						captured_box = cap if captured_box == null else (captured_box as AABB).merge(cap)
						var o := _overflow_3d(cap, vis)
						if o > overflow:
							overflow = o
							overflow_layer = String(p.name)
				elif p is GPUParticles2D:
					var capr := (p as GPUParticles2D).capture_rect()
					var visr := (p as GPUParticles2D).visibility_rect
					if capr.size.length() > 0.0:
						captured_box = capr if captured_box == null else (captured_box as Rect2).merge(capr)
						var o2 := _overflow_2d(capr, visr)
						if o2 > overflow:
							overflow = o2
							overflow_layer = String(p.name)
		n += 1
		if t >= stop_at:
			break
		if float(st.freed) >= 0.0 and t >= float(st.freed) + 0.25 and spawned >= repeat:
			break
		if n > int(fps * 12):
			break
	if comp_first < 0:
		comp_first = VfxWarmup.compilations() - comp0
	var alive := is_instance_valid(fx) and fx.is_inside_tree()
	var leaked_nodes := int(Performance.get_monitor(Performance.OBJECT_NODE_COUNT)) - nodes_before
	if is_instance_valid(fx):
		fx.queue_free()
	for i in 3:
		await RenderingServer.frame_post_draw
	# ---- run 2 (warm): compilations should be zero now
	var comp1 := VfxWarmup.compilations()
	var fx2 := stage.spawn(ps)
	for i in int(fps * 0.5):
		await RenderingServer.frame_post_draw
	var comp_second := VfxWarmup.compilations() - comp1
	if is_instance_valid(fx2):
		fx2.queue_free()
	for i in 3:
		await RenderingServer.frame_post_draw
	# ---- overdraw (3D debug draw; not on Compatibility)
	var od := {"ok": false}
	if dim == "3d" and not a.has("no-overdraw"):
		od = await _overdraw(stage, ps, out, fps, minf(duration, max_life), repeat, interval)
	var report := {
		"effect": path, "dim": dim, "fps": fps, "size": [size.x, size.y], "renderer": renderer, "looping": looping, "has_root_script": has_root_script,
		"layers": layer_info, "frames": frames, "pre_frames": pre,
		"monitors": {"baseline": base_mon, "peak": peak, "names": ["draw_calls", "primitives", "objects"]},
		"gpu_ms": {"baseline": base_gpu, "run": gpu},
		"compilations": {"first": comp_first, "second": comp_second, "warmup": warmed},
		"finished_at": st.finished, "freed_at": st.freed, "alive_at_end": alive, "end_t": JuiceKitTool.r3(t), "leaked_nodes": leaked_nodes,
		"max_life": max_life, "leak_wait": leak_wait,
		"bounds": {"overflow": JuiceKitTool.r3(overflow), "layer": overflow_layer,
			"visibility": (JuiceKitTool.aabb_json(bounds) if bounds is AABB else (JuiceKitTool.rect_json(bounds) if bounds is Rect2 else null)),
			"captured": (JuiceKitTool.aabb_json(captured_box) if captured_box is AABB else (JuiceKitTool.rect_json(captured_box) if captured_box is Rect2 else null))},
		"overdraw": od,
	}
	JuiceKitTool.save_json(out.path_join("measure.json"), report)
	stage.free_all()
	JuiceKitTool.say("MEASURE", out.path_join("measure.json"))
	JuiceKitTool.say("RESULT", "PASS captured %d frames of %s" % [frames.size(), path])
	quit(0)


## How far the captured particle box sticks out of the visibility box, relative to the visibility size.
func _overflow_3d(cap: AABB, vis: AABB) -> float:
	var o := 0.0
	var s := maxf(vis.size.length(), 0.001)
	for k in 3:
		o = maxf(o, (vis.position[k] - cap.position[k]) / s)
		o = maxf(o, ((cap.position[k] + cap.size[k]) - (vis.position[k] + vis.size[k])) / s)
	return o


func _overflow_2d(cap: Rect2, vis: Rect2) -> float:
	var o := 0.0
	var s := maxf(vis.size.length(), 0.001)
	for k in 2:
		o = maxf(o, (vis.position[k] - cap.position[k]) / s)
		o = maxf(o, ((cap.position[k] + cap.size[k]) - (vis.position[k] + vis.size[k])) / s)
	return o



func _overdraw(stage: JuiceKitStage, ps: PackedScene, out: String, fps: float, duration: float, repeat: int, interval: float) -> Dictionary:
	var vp := stage.viewport
	vp.debug_draw = Viewport.DEBUG_DRAW_OVERDRAW
	for i in 4:
		await RenderingServer.frame_post_draw
	vp.get_texture().get_image().save_png(out.path_join("od_cal_0.png"))
	# calibration: one, then two full-view transparent quads right in front of the camera
	var quads := []
	for k in 2:
		var q := MeshInstance3D.new()
		var qm := QuadMesh.new()
		qm.size = Vector2(50, 50)
		var m := StandardMaterial3D.new()
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.albedo_color = Color(1, 1, 1, 0.5)
		m.cull_mode = BaseMaterial3D.CULL_DISABLED
		qm.material = m
		q.mesh = qm
		stage.camera3.add_child(q)
		q.position = Vector3(0, 0, -0.5 - 0.01 * k)
		quads.append(q)
		for i in 3:
			await RenderingServer.frame_post_draw
		vp.get_texture().get_image().save_png(out.path_join("od_cal_%d.png" % (k + 1)))
	for q in quads:
		q.queue_free()
	for i in 3:
		await RenderingServer.frame_post_draw
	var files := []
	var fx: Node = null
	var spawned := 0
	var n := 0
	while true:
		var t := n / fps
		if spawned < repeat and t >= spawned * interval - 0.0001:
			fx = stage.spawn(ps)
			spawned += 1
		await RenderingServer.frame_post_draw
		if n % 2 == 0:
			var f := out.path_join("od_%04d.png" % n)
			vp.get_texture().get_image().save_png(f)
			files.append({"t": JuiceKitTool.r3(t), "file": f})
		n += 1
		if t >= duration or n > int(fps * 6):
			break
	if is_instance_valid(fx):
		fx.queue_free()
	vp.debug_draw = Viewport.DEBUG_DRAW_DISABLED
	return {"ok": true, "cal": [out.path_join("od_cal_0.png"), out.path_join("od_cal_1.png"), out.path_join("od_cal_2.png")], "frames": files}
