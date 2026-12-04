class_name JuiceKitTool
extends RefCounted
## Shared helpers for the command-line tools in addons/juice_kit/tools (run with `godot --script`).
## Output protocol: every line the wrapper should show starts with "FX", and each tool ends with exactly
## one "FX RESULT PASS|WARN|FAIL ..." line.


## Parse OS.get_cmdline_user_args() into {"_": [positional], "flag": value|true}.
static func args() -> Dictionary:
	var out := {"_": []}
	var a := OS.get_cmdline_user_args()
	var i := 0
	while i < a.size():
		var s: String = a[i]
		if s.begins_with("--"):
			var k := s.substr(2)
			var v: Variant = true
			if "=" in k:
				v = k.get_slice("=", 1)
				k = k.get_slice("=", 0)
			elif i + 1 < a.size() and (not String(a[i + 1]).begins_with("--")):
				v = a[i + 1]
				i += 1
			out[k] = v
		else:
			out["_"].append(s)
		i += 1
	return out


static func say(kind: String, msg: String) -> void:
	print("FX %s %s" % [kind, msg])


static func err(msg: String) -> void:
	print("FX ERROR %s" % msg)


static func save_json(path: String, data: Variant) -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path.get_base_dir()) if path.begins_with("res://") or path.begins_with("user://") else path.get_base_dir())
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		err("cannot write %s (%s)" % [path, error_string(FileAccess.get_open_error())])
		return
	f.store_string(JSON.stringify(data, "  ", false))


static func load_json(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	return JSON.parse_string(FileAccess.get_file_as_string(path))


static func ensure_dir(path: String) -> void:
	var p := ProjectSettings.globalize_path(path) if path.begins_with("res://") or path.begins_with("user://") else path
	DirAccess.make_dir_recursive_absolute(p)


## Every GPUParticles2D/3D and CPUParticles2D/3D under root (root included).
static func particles_in(root: Node) -> Array[Node]:
	var out: Array[Node] = []
	for cls in ["GPUParticles3D", "GPUParticles2D", "CPUParticles3D", "CPUParticles2D"]:
		if root.is_class(cls):
			out.append(root)
		for c in root.find_children("*", cls, true, false):
			out.append(c)
	return out


static func r3(v: float) -> float:
	return snappedf(v, 0.001)


static func r2(v: float) -> float:
	return snappedf(v, 0.01)


static func aabb_json(b: AABB) -> Array:
	return [r3(b.position.x), r3(b.position.y), r3(b.position.z), r3(b.size.x), r3(b.size.y), r3(b.size.z)]


static func rect_json(r: Rect2) -> Array:
	return [r2(r.position.x), r2(r.position.y), r2(r.size.x), r2(r.size.y)]


## Set owner recursively so PackedScene.pack() keeps every node (pack silently drops un-owned nodes).
static func own_all(node: Node, owner: Node) -> void:
	for c in node.get_children():
		c.owner = owner
		if c.scene_file_path == "":
			own_all(c, owner)


## Parse "x,y,z" / "x,y" into Vector3 / Vector2.
static func vec(s: String) -> Variant:
	var p := s.split(",")
	if p.size() >= 3:
		return Vector3(float(p[0]), float(p[1]), float(p[2]))
	if p.size() == 2:
		return Vector2(float(p[0]), float(p[1]))
	return null
