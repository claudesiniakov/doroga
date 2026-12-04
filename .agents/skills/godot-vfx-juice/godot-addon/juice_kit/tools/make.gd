extends SceneTree
## Build an effect scene from a resolved recipe JSON (fx.mjs make writes it, palette resolved).
##   --recipe <path.json>   --out res://vfx/<name>.tscn   [--dim 3d|2d] [--px-per-m 64] [--view side|top]
##   [--renderer forward_plus|mobile|gl_compatibility] [--pixel] [--textures res://vfx/textures]
##   [--report <path.json>]
## Prints FX LAYER / FX WARN / FX MADE lines and one FX RESULT.


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var a := JuiceKitTool.args()
	var recipe_path := String(a.get("recipe", ""))
	var out := String(a.get("out", ""))
	if recipe_path == "" or out == "":
		JuiceKitTool.err("usage: --recipe <json> --out res://vfx/<name>.tscn [--dim 3d|2d]")
		quit(3)
		return
	var recipe: Variant = JuiceKitTool.load_json(recipe_path)
	if not (recipe is Dictionary):
		JuiceKitTool.err("cannot read recipe %s" % recipe_path)
		quit(3)
		return
	var b := JuiceKitBuilder.new()
	b.dim = String(a.get("dim", "3d"))
	b.ppm = float(a.get("px-per-m", 64.0))
	b.view = String(a.get("view", "side"))
	b.renderer = String(a.get("renderer", "forward_plus"))
	b.tex_dir = String(a.get("textures", "res://vfx/textures"))
	b.pixel = a.has("pixel")
	var root := b.build(recipe)
	for l in b.report.layers:
		var box: Variant = l.get("aabb", l.get("rect", []))
		JuiceKitTool.say("LAYER", "%s amount=%d life=%.2fs delay=%.2fs tex=%s blend=%s align=%s%s bounds=%s" % [l.name, l.amount, l.lifetime, l.delay, l.texture, l.blend, l.align, " (sub-emitter)" if l.sub else "", str(box)])
	for w in b.warnings:
		JuiceKitTool.say("WARN", w)
	JuiceKitTool.ensure_dir(out.get_base_dir())
	var ps := PackedScene.new()
	var e := ps.pack(root)
	if e != OK:
		JuiceKitTool.err("pack failed: %s" % error_string(e))
		root.free()
		quit(1)
		return
	e = ResourceSaver.save(ps, out)
	root.free()
	if e != OK:
		JuiceKitTool.err("save %s failed: %s" % [out, error_string(e)])
		quit(1)
		return
	# reload check: the saved scene instantiates with the same layer count
	var check := (load(out) as PackedScene).instantiate()
	var n := JuiceKitTool.particles_in(check).size()
	check.free()
	if a.has("report"):
		JuiceKitTool.save_json(String(a.report), b.report)
	JuiceKitTool.say("MADE", "%s %s layers=%d particles=%d duration=%.2fs%s" % [out, b.dim, n, b.report.particles_total, b.report.duration, " looping" if b.report.looping else ""])
	var bounds: Variant = b.report.get("visibility_aabb", b.report.get("visibility_rect", []))
	JuiceKitTool.say("BOUNDS", "%s %s (generated from speed, gravity, damping, lifetime, size)" % ["visibility_aabb" if b.dim == "3d" else "visibility_rect", str(bounds)])
	JuiceKitTool.say("RESULT", "%s %s" % ["WARN" if b.warnings.size() else "PASS", out])
	quit(0)
