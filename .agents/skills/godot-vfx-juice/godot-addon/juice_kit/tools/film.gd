extends SceneTree
## Film an effect frame by frame (windowed; run with --fixed-fps so every frame is exactly 1/fps).
##   --effect res://vfx/x.tscn --out <dir>  [--fps 30] [--duration s] [--size 400x300]
##   [--rows dark,light] [--height m] [--context res://level.tscn] [--at x,y,z | --at-node Name]
##   [--max-frames 120] [--repeat n --interval s] [--zoom 2]   (repeat: spawn n times, e.g. rapid hits)
## Writes <out>/<row>_####.png and <out>/film.json; fx.mjs composes the sheet.


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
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
	var looping := bool(probe.get("looping")) if "looping" in probe else false
	var bounds: Variant = null
	for p in JuiceKitTool.particles_in(probe):
		var b: Variant = p.get("visibility_aabb") if dim == "3d" else p.get("visibility_rect")
		if b != null:
			bounds = b if bounds == null else bounds.merge(b)
	var max_life := float(probe.get("max_life")) if "max_life" in probe else 3.0
	probe.free()
	var fps := float(a.get("fps", 30))
	var duration := float(a.get("duration", 2.5 if looping else minf(max_life, 4.0)))
	var max_frames := int(a.get("max-frames", 150))
	var sz := String(a.get("size", "400x300")).split("x")
	var size := Vector2i(int(sz[0]), int(sz[1]))
	var rows: PackedStringArray = String(a.get("rows", "dark,light")).split(",", false)
	var repeat := int(a.get("repeat", 1))
	var interval := float(a.get("interval", 0.25))
	var ctx := String(a.get("context", ""))
	if ctx != "":
		rows = PackedStringArray(["context"])
	# probe pass: the REAL particle bounds over the effect's life (the visibility box is conservative)
	if ctx == "" and (dim == "2d" or RenderingServer.get_current_rendering_method() != "gl_compatibility"):
		var real: Variant = await _probe(ps, dim, size, fps, minf(duration, 3.0), float(a.get("height", 0.0)))
		if real != null:
			bounds = real
		JuiceKitTool.say("BOUNDS", "real particle bounds %s (framing)" % str(bounds))
	var meta := {"effect": path, "dim": dim, "fps": fps, "size": [size.x, size.y], "looping": looping, "rows": {}, "events": {}}
	for row in rows:
		var stage := JuiceKitStage.new(self, dim, size)
		if ctx != "":
			var at: Variant = JuiceKitTool.vec(String(a.at)) if a.has("at") else null
			var e := stage.use_context(ctx, at, String(a.get("at-node", "")))
			if e != "":
				JuiceKitTool.err(e)
				quit(3)
				return
			await stage.settle_context()
		else:
			stage.zoom = float(a.get("zoom", 1.0))
			stage.neutral(bounds, float(a.get("height", 0.0)), row)
		# pre-roll: let the stage settle (and compile its own pipelines) before t = 0
		for i in 6:
			await RenderingServer.frame_post_draw
		var frames := []
		var fx: Node = null
		var spawned := 0
		# lambdas capture locals by value: shared state lives in a dictionary
		var st := {"now": 0.0, "finished": -1.0, "freed": -1.0}
		var n := 0
		var t := 0.0
		var pre := 2
		while n < max_frames:
			t = (n - pre) / fps
			st.now = t
			if n >= pre and spawned < repeat and t >= spawned * interval - 0.0001:
				fx = stage.spawn(ps)
				spawned += 1
				if fx.has_signal("finished"):
					fx.connect("finished", func() -> void: st.finished = st.now)
				if spawned == repeat:
					fx.tree_exited.connect(func() -> void: st.freed = st.now)
			await RenderingServer.frame_post_draw
			var img := stage.capture()
			var f := "%s/%s_%04d.png" % [out, row, n]
			img.save_png(f)
			frames.append({"i": n, "t": JuiceKitTool.r3(t), "file": f})
			n += 1
			if t >= duration and spawned >= repeat:
				break
			if float(st.freed) >= 0.0 and t >= float(st.freed) + 0.1 and spawned >= repeat:
				break
		meta.rows[row] = frames
		meta.events[row] = {"finished": st.finished, "freed": st.freed, "spawned": spawned}
		if is_instance_valid(fx) and fx.is_inside_tree() and not looping:
			JuiceKitTool.say("NOTE", "%s: effect still alive at the end of the film (%.2fs)" % [row, t])
		stage.free_all()
		await process_frame
	JuiceKitTool.save_json(out.path_join("film.json"), meta)
	JuiceKitTool.say("FILM", out.path_join("film.json"))
	JuiceKitTool.say("RESULT", "PASS %d row(s) of %s" % [rows.size(), path])
	quit(0)


## Run the effect once off-screen and union the real particle bounds (+ the largest quad), relative to it.
func _probe(ps: PackedScene, dim: String, size: Vector2i, fps: float, duration: float, height: float) -> Variant:
	if dim == "2d":
		return await _probe_2d_pixels(ps, fps, duration)
	var stage := JuiceKitStage.new(self, dim, size)
	stage.neutral(null, height, "dark")
	await RenderingServer.frame_post_draw
	var fx := stage.spawn(ps)
	var box: Variant = null
	var pad := 0.0
	for p in JuiceKitTool.particles_in(fx):
		if p is GPUParticles3D and (p as GPUParticles3D).draw_pass_1 is QuadMesh:
			var q: QuadMesh = (p as GPUParticles3D).draw_pass_1
			var pm := (p as GPUParticles3D).process_material as ParticleProcessMaterial
			pad = maxf(pad, maxf(q.size.x, q.size.y) * 0.5 * (pm.scale_max if pm else 1.0))
		elif p is GPUParticles2D and (p as GPUParticles2D).texture:
			var pm2 := (p as GPUParticles2D).process_material as ParticleProcessMaterial
			pad = maxf(pad, (p as GPUParticles2D).texture.get_height() * 0.5 * (pm2.scale_max if pm2 else 1.0))
	var n := int(duration * fps)
	for i in n:
		await RenderingServer.frame_post_draw
		if not is_instance_valid(fx) or not fx.is_inside_tree():
			break
		if i % 2 == 1:
			for p in JuiceKitTool.particles_in(fx):
				if p is GPUParticles3D:
					var c := (p as GPUParticles3D).capture_aabb()
					if c.size.length() > 0.0:
						box = c if box == null else (box as AABB).merge(c)
				elif p is GPUParticles2D:
					var r := (p as GPUParticles2D).capture_rect()
					if r.size.length() > 0.0:
						box = r if box == null else (box as Rect2).merge(r)
	if is_instance_valid(fx):
		fx.queue_free()
	stage.free_all()
	await process_frame
	if box is AABB:
		return (box as AABB).grow(pad)
	if box is Rect2:
		return (box as Rect2).grow(pad)
	return null


## 2D: bounds from rendered pixels (transparent viewport, camera on the effect, 1:1). GPUParticles2D
## capture_rect() reported ~3x the visible spread for burst emitters in 4.7.1 tests, so it is not used here.
func _probe_2d_pixels(ps: PackedScene, fps: float, duration: float) -> Variant:
	var vp := SubViewport.new()
	vp.size = Vector2i(1024, 1024)
	vp.transparent_bg = true
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(vp)
	var cam := Camera2D.new()
	vp.add_child(cam)
	cam.make_current()
	var fx := ps.instantiate()
	vp.add_child(fx)
	var box: Variant = null
	for i in int(duration * fps):
		await RenderingServer.frame_post_draw
		if not is_instance_valid(fx) or not fx.is_inside_tree():
			break
		if i % 2 == 0:
			var r := vp.get_texture().get_image().get_used_rect()
			if r.size.x > 0:
				box = r if box == null else (box as Rect2i).merge(r)
	if is_instance_valid(fx):
		fx.queue_free()
	vp.queue_free()
	await process_frame
	if box == null:
		return null
	var rb := box as Rect2i
	return Rect2(Vector2(rb.position) - Vector2(512, 512), Vector2(rb.size))
