extends SceneTree
## Inventory of every scene with particles (headless): per emitter the numbers fx.mjs audit checks
## against the profile budgets and the known traps.
##   --scenes res://a.tscn,res://b.tscn   (fx.mjs passes the list it found)   --out <file.json>


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	var a := JuiceKitTool.args()
	var list: PackedStringArray = String(a.get("scenes", "")).split(",", false)
	var out := String(a.get("out", "user://audit.json"))
	var result := []
	for path in list:
		var ps := load(path) as PackedScene
		if ps == null:
			result.append({"scene": path, "error": "cannot load"})
			continue
		var root := ps.instantiate()
		var root_script := ""
		if root.get_script():
			root_script = (root.get_script() as Script).resource_path
		var entry := {"scene": path, "root_class": root.get_class(), "root_script": root_script,
			"auto_free": bool(root.get("auto_free")) if "auto_free" in root else false,
			"looping": bool(root.get("looping")) if "looping" in root else false, "emitters": []}
		var finished_connected := root.has_signal("finished") and root.get_signal_connection_list("finished").size() > 0
		entry["finished_connected"] = finished_connected
		for p in JuiceKitTool.particles_in(root):
			var e := {"name": String(root.get_path_to(p)), "class": p.get_class(), "amount": int(p.get("amount")), "lifetime": float(p.get("lifetime")),
				"one_shot": bool(p.get("one_shot")), "preprocess": float(p.get("preprocess")), "emitting": bool(p.get("emitting")),
				"local_coords": bool(p.get("local_coords")), "explosiveness": float(p.get("explosiveness"))}
			if p is GPUParticles3D:
				var g := p as GPUParticles3D
				e["visibility"] = JuiceKitTool.aabb_json(g.visibility_aabb)
				e["visibility_default"] = g.visibility_aabb.is_equal_approx(AABB(Vector3(-4, -4, -4), Vector3(8, 8, 8)))
				e["trail"] = g.trail_enabled
				e["sub_emitter"] = String(g.sub_emitter)
				e["draw_passes"] = g.draw_passes
				var tex_px := 0
				var blend := ""
				var mesh := g.draw_pass_1
				if mesh:
					var m: Material = mesh.surface_get_material(0) if mesh.get_surface_count() > 0 else null
					if g.material_override:
						m = g.material_override
					if m is BaseMaterial3D:
						var bm := m as BaseMaterial3D
						if bm.albedo_texture:
							tex_px = maxi(bm.albedo_texture.get_width(), bm.albedo_texture.get_height())
						blend = ["mix", "add", "sub", "mul", "premul"][bm.blend_mode] if bm.blend_mode < 5 else str(bm.blend_mode)
						e["unshaded"] = bm.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED
				e["texture_px"] = tex_px
				e["blend"] = blend
				var pm := g.process_material
				e["process_material"] = pm.get_class() if pm else "none"
				if pm is ParticleProcessMaterial:
					e["collision"] = (pm as ParticleProcessMaterial).collision_mode != ParticleProcessMaterial.COLLISION_DISABLED
					e["turbulence"] = (pm as ParticleProcessMaterial).turbulence_enabled
			elif p is GPUParticles2D:
				var g2 := p as GPUParticles2D
				e["visibility"] = JuiceKitTool.rect_json(g2.visibility_rect)
				e["visibility_default"] = g2.visibility_rect.is_equal_approx(Rect2(-100, -100, 200, 200))
				e["trail"] = g2.trail_enabled
				e["sub_emitter"] = String(g2.sub_emitter)
				e["texture_px"] = maxi(g2.texture.get_width(), g2.texture.get_height()) if g2.texture else 0
				var cm := g2.material as CanvasItemMaterial
				e["blend"] = ["mix", "add", "sub", "mul", "premul"][cm.blend_mode] if cm and cm.blend_mode < 5 else "mix"
				var pm2 := g2.process_material
				e["process_material"] = pm2.get_class() if pm2 else "none"
			else:
				e["cpu"] = true
			entry.emitters.append(e)
		root.free()
		result.append(entry)
	JuiceKitTool.save_json(out, {"scenes": result})
	JuiceKitTool.say("DATA", out)
	JuiceKitTool.say("RESULT", "PASS %d scene(s) inventoried" % result.size())
	quit(0)
