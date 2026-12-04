class_name VfxWarmup
extends Node
## Shows every effect once during loading so its shaders and pipelines compile before gameplay.
## Why: 2D drawing and particles added by script stutter on first use even with 4.4 ubershaders, and the
## 4.5 shader baker does not cover them (docs: tutorials/performance/pipeline_compilations).
## Put it in the loading scene (or the level's first frame behind a fade):
##   var w := VfxWarmup.new(); add_child(w); await w.done
## Effects: `effects` (res:// scenes) or, if empty, every .tscn in JuiceConfig.effects_dir (recursive).
## 3D effects play 1 m in front of the current camera, 2D ones at the view centre - inside the frustum,
## because culled nodes compile nothing. The flash/dissolve shaders are warmed too. The scenes stay loaded in Juice
## (keep_scene): the resource cache would drop them with the last instance and the first spawn would load again.

signal done(compiled: int)

@export var effects: PackedStringArray = []
## Camera the 3D warm-up plays in front of. Default: Juice.camera (set by games that render 3D through a SubViewport
## - pixel art, ASCII), else the viewport's camera. 0.2.2: it took only the root viewport's camera, which such games
## do not have, and silently warmed NO 3D effect at all (Wanderer: 145 pipelines compiled at the first fight).
@export var camera: Camera3D
## Other 3D scenes to draw once under the cover - characters and enemies that appear mid-game (0.2.2): their
## materials compile pipelines on the first frame they are visible, which was a 140 ms frame at the first fight of
## Wanderer although the CPU work was 17 ms. They are shown 3 m in front of the camera, side by side, not played.
@export var extra: PackedStringArray = []
## Ready-made 3D nodes to draw the same way (add_extra) - the game's own views with the groups, overlays and
## materials they have in play: a bare model compiles other pipelines than the enemy view around it (Wanderer: 139
## pipelines at the first fight after warming the bare .glb files).
var _extra_nodes: Array[Node3D] = []
## Frames each batch stays visible (2 is enough for pipelines; more covers late sub-emitters).
@export var frames := 3
## Hide the effects from the player (2D: modulate alpha 0.01). Off = fully visible.
@export var nearly_invisible := true
## Draw an opaque cover over the whole view while warming (3D effects play 1 m in front of the camera and
## would otherwise be seen for a few frames). The cover is canvas, so the 3D pass still renders - and compiles -
## everything under it. Turn off when a loading screen already hides the view.
@export var cover := true
@export var cover_color := Color(0.0, 0.0, 0.0, 1.0)
## True once the warm-up finished (tools wait on it before filming a scene that warms itself up).
var finished_run := false

static func compilations() -> int:
	var n := 0
	for m in [Performance.PIPELINE_COMPILATIONS_CANVAS, Performance.PIPELINE_COMPILATIONS_MESH, Performance.PIPELINE_COMPILATIONS_SURFACE,
			Performance.PIPELINE_COMPILATIONS_DRAW, Performance.PIPELINE_COMPILATIONS_SPECIALIZATION]:
		n += int(Performance.get_monitor(m))
	return n


## Add a node built by the game (an enemy view, a character with its overlays) to draw once under the cover; it is
## freed with the rest. Call before the warm-up runs (same frame it was added to the tree).
func add_extra(node: Node3D) -> void:
	_extra_nodes.append(node)


func _ready() -> void:
	_run.call_deferred()


func _camera(vp: Viewport) -> Camera3D:
	if camera:
		return camera
	if Juice.camera is Camera3D and is_instance_valid(Juice.camera):
		return Juice.camera
	var c := vp.get_camera_3d()
	if c == null:
		push_warning("VfxWarmup: no Camera3D (set VfxWarmup.camera or Juice.camera): 3D effects are not warmed")
	return c


func _list() -> PackedStringArray:
	if not effects.is_empty():
		return effects
	var out := PackedStringArray()
	_scan(JuiceConfig.get_config().effects_dir, out)
	return out


func _scan(dir: String, out: PackedStringArray) -> void:
	var d := DirAccess.open(dir)
	if d == null:
		return
	for f in d.get_files():
		var f2 := f.trim_suffix(".remap")
		if f2.ends_with(".tscn") or f2.ends_with(".scn"):
			out.append(dir.path_join(f2))
	for sub in d.get_directories():
		if sub != "textures" and not sub.begins_with("."):
			_scan(dir.path_join(sub), out)


func _run() -> void:
	var before := compilations()
	var vp := get_viewport()
	var cam3 := _camera(vp)
	var spawned: Array[Node] = []
	if cover:
		var cl := CanvasLayer.new()
		cl.layer = 128
		var cr := ColorRect.new()
		cr.color = cover_color
		cr.set_anchors_preset(Control.PRESET_FULL_RECT)
		cr.mouse_filter = Control.MOUSE_FILTER_IGNORE
		cl.add_child(cr)
		add_child(cl)
		spawned.append(cl)
	for path in _list():
		var ps := load(path) as PackedScene
		if ps == null:
			continue
		Juice.keep_scene(path, ps) # stays loaded: the first real spawn does not hit the disk
		var n := ps.instantiate()
		if "autoplay" in n:
			n.set("autoplay", false)  # we decide below what plays
		if n is Node3D:
			if cam3 == null:
				n.free()
				continue
			add_child(n)
			(n as Node3D).global_position = cam3.global_position - cam3.global_basis.z * 1.0
		elif n is Node2D:
			add_child(n)
			(n as Node2D).global_position = vp.get_visible_rect().size * 0.5
			if nearly_invisible:
				(n as Node2D).modulate.a = 0.01
		else:
			n.free()
			continue
		# number / demo effects have no particles: playing them would pop labels or flash nodes in the game
		var shows_numbers: bool = n.get("numbers") is Array and not (n.get("numbers") as Array).is_empty()
		var is_demo: bool = n.get("demo") is String and String(n.get("demo")) != ""
		if n.has_method("play") and not shows_numbers and not is_demo:
			n.call("play")
		spawned.append(n)
	if cam3:
		var shown: Array[Node3D] = []
		for path in extra:
			var es := load(path) as PackedScene
			var e3 := es.instantiate() as Node3D if es else null
			if e3:
				shown.append(e3)
		shown.append_array(_extra_nodes)
		for k in shown.size():
			var e3 := shown[k]
			if e3.get_parent() == null:
				add_child(e3)
			var side := (k - (shown.size() - 1) * 0.5) * 1.2
			e3.global_position = cam3.global_position - cam3.global_basis.z * 3.0 + cam3.global_basis.x * side
			spawned.append(e3)
	else:
		for n in _extra_nodes:
			n.queue_free()
	# Juice's own shaders (flash, dissolve, shockwave) on throwaway sprites / quads
	for sh in ["hit_flash_2d", "dissolve_2d", "shockwave"]:
		var spr := Sprite2D.new()
		spr.texture = PlaceholderTexture2D.new()
		var m2 := ShaderMaterial.new()
		m2.shader = load(Juice.SHADER_DIR + sh + ".gdshader")
		spr.material = m2
		spr.modulate.a = 0.01
		spr.position = vp.get_visible_rect().size * 0.5
		add_child(spr)
		spawned.append(spr)
	if cam3:
		for sh in ["hit_flash_3d", "dissolve_3d"]:
			var q := MeshInstance3D.new()
			q.mesh = QuadMesh.new()
			var m3 := ShaderMaterial.new()
			m3.shader = load(Juice.SHADER_DIR + sh + ".gdshader")
			if sh == "hit_flash_3d":
				q.material_overlay = m3
			else:
				q.material_override = m3
			add_child(q)
			q.global_position = cam3.global_position - cam3.global_basis.z * 1.0
			spawned.append(q)
	for i in frames:
		await get_tree().process_frame
	await RenderingServer.frame_post_draw
	for n in spawned:
		if is_instance_valid(n):
			n.queue_free()
	finished_run = true
	done.emit(compilations() - before)
