class_name JuiceKitStage
extends RefCounted
## Off-screen studio for films and measurements: a SubViewport with either a neutral stage (3D: grid
## floor, 1.8 m reference capsule, key light, glow; 2D: backdrop, ground line, 1 x 1.5 m reference
## figure) or the project's own scene as context. Needs a real renderer (windowed, not --headless).

const GRID_SHADER := """
shader_type spatial;
render_mode unshaded;
uniform vec3 base : source_color = vec3(0.16, 0.17, 0.19);
uniform vec3 line : source_color = vec3(0.24, 0.25, 0.28);
varying vec3 wp;
void vertex() { wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	vec2 p = wp.xz;
	vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
	float l = 1.0 - clamp(min(g.x, g.y), 0.0, 1.0);
	ALBEDO = mix(base, line, l);
}
"""

const BG := {"dark": Color(0.075, 0.08, 0.095), "light": Color(0.80, 0.82, 0.85), "mid": Color(0.35, 0.37, 0.4)}
const FLOOR := {"dark": [Color(0.16, 0.17, 0.19), Color(0.24, 0.25, 0.28)], "light": [Color(0.72, 0.74, 0.77), Color(0.62, 0.64, 0.67)],
	"mid": [Color(0.3, 0.31, 0.33), Color(0.38, 0.39, 0.42)]}

var viewport: SubViewport
var dim := "3d"
var root3: Node3D
var root2: Node2D
var camera3: Camera3D
var camera2: Camera2D
var env: Environment
var floor_mat: ShaderMaterial
var backdrop: ColorRect
var ground: ColorRect
var context: Node = null
var spawn_parent: Node
var spawn_at: Variant = Vector3.ZERO
var ppm := 64.0
## film: >1 moves the camera closer (judge the core of a big effect)
var zoom := 1.0


func _init(tree: SceneTree, dimension: String, size: Vector2i) -> void:
	dim = dimension
	viewport = SubViewport.new()
	viewport.size = size
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	viewport.transparent_bg = false
	if dim == "3d":
		viewport.own_world_3d = true
		viewport.msaa_3d = Viewport.MSAA_2X
	tree.root.add_child(viewport)


## Neutral stage. bounds: the effect's visibility box (AABB in 3D, Rect2 in 2D) for framing.
## framing: "fit" (bounds fill the view - films) or "gameplay" (fixed third-person-like view: 3D ~6.5 m tall
## at the effect, 2D 1:1 pixels - measurements, so coverage means the same for every effect).
func neutral(bounds: Variant, height := 0.0, bg := "dark", framing := "fit") -> void:
	if dim == "3d":
		root3 = Node3D.new()
		viewport.add_child(root3)
		var we := WorldEnvironment.new()
		env = Environment.new()
		env.background_mode = Environment.BG_COLOR
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = Color(0.55, 0.58, 0.65)
		env.ambient_light_energy = 0.6
		env.glow_enabled = true
		env.glow_intensity = 0.8
		env.glow_bloom = 0.05
		env.glow_hdr_threshold = 1.0
		env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
		we.environment = env
		root3.add_child(we)
		var sun := DirectionalLight3D.new()
		sun.rotation_degrees = Vector3(-50, -35, 0)
		sun.light_energy = 1.0
		root3.add_child(sun)
		var fl := MeshInstance3D.new()
		var pm := PlaneMesh.new()
		pm.size = Vector2(80, 80)
		fl.mesh = pm
		floor_mat = ShaderMaterial.new()
		var sh := Shader.new()
		sh.code = GRID_SHADER
		floor_mat.shader = sh
		fl.material_override = floor_mat
		root3.add_child(fl)
		var cap := MeshInstance3D.new()
		var cm := CapsuleMesh.new()
		cm.radius = 0.28
		cm.height = 1.8
		cap.mesh = cm
		var capm := StandardMaterial3D.new()
		capm.albedo_color = Color(0.42, 0.45, 0.52)
		cap.material_override = capm
		cap.position = Vector3(-1.1, 0.9, -0.3)
		root3.add_child(cap)
		camera3 = Camera3D.new()
		camera3.fov = 50.0
		camera3.near = 0.05
		camera3.far = 200.0
		root3.add_child(camera3)
		camera3.current = true
		spawn_parent = root3
		spawn_at = Vector3(0, height, 0)
		if framing == "gameplay":
			frame_gameplay_3d(spawn_at)
		else:
			frame_3d(bounds as AABB if bounds is AABB else AABB(Vector3(-1, 0, -1), Vector3(2, 2, 2)), spawn_at)
	else:
		root2 = Node2D.new()
		viewport.add_child(root2)
		backdrop = ColorRect.new()
		backdrop.size = Vector2(8000, 8000)
		backdrop.position = Vector2(-4000, -4000)
		root2.add_child(backdrop)
		ground = ColorRect.new()
		ground.size = Vector2(8000, 4000)
		ground.position = Vector2(-4000, 0)
		root2.add_child(ground)
		var fig := ColorRect.new()
		fig.size = Vector2(ppm * 0.6, ppm * 1.5)
		fig.position = Vector2(-ppm * 1.6, -ppm * 1.5)
		fig.color = Color(0.42, 0.45, 0.52)
		root2.add_child(fig)
		camera2 = Camera2D.new()
		root2.add_child(camera2)
		camera2.enabled = true
		camera2.make_current()
		spawn_parent = root2
		spawn_at = Vector2(0, -height * ppm)
		if framing == "gameplay":
			camera2.position = spawn_at + Vector2(0, -ppm * 0.5)
			camera2.zoom = Vector2.ONE
		else:
			frame_2d(bounds as Rect2 if bounds is Rect2 else Rect2(-128, -128, 256, 256), spawn_at)
	set_bg(bg)


func frame_gameplay_3d(at: Vector3) -> void:
	var c := Vector3(at.x, maxf(at.y, 0.9), at.z)
	camera3.global_position = c + Vector3(-0.35, 0.42, 1.0).normalized() * 7.0
	camera3.look_at(c, Vector3.UP)


## box: the effect's REAL particle bounds (film probes them first), relative to the spawn point.
func frame_3d(box: AABB, at: Vector3) -> void:
	var c := at + box.get_center()
	var r := maxf(box.size.length() * 0.36, 0.6)
	var dist := r / tan(deg_to_rad(camera3.fov * 0.5)) * 0.95 / maxf(zoom, 0.1)
	var dir := Vector3(-0.35, 0.42, 1.0).normalized()
	camera3.global_position = c + dir * dist
	camera3.look_at(c, Vector3.UP)


func frame_2d(r: Rect2, at: Vector2) -> void:
	var rr := Rect2(r.position + at, r.size).merge(Rect2(Vector2(-ppm * 1.7, -ppm * 1.6), Vector2(ppm * 0.8, ppm * 1.7)))
	camera2.position = rr.get_center()
	var vs := Vector2(viewport.size)
	var z := minf(vs.x / maxf(rr.size.x * 1.15, 1.0), vs.y / maxf(rr.size.y * 1.15, 1.0))
	camera2.zoom = Vector2.ONE * clampf(z * zoom, 0.1, 8.0)


func set_bg(bg: String) -> void:
	var col: Color = BG.get(bg, BG.dark)
	if dim == "3d" and env:
		env.background_color = col
		var f: Array = FLOOR.get(bg, FLOOR.dark)
		floor_mat.set_shader_parameter("base", f[0])
		floor_mat.set_shader_parameter("line", f[1])
	elif backdrop:
		backdrop.color = col
		var f2: Array = FLOOR.get(bg, FLOOR.dark)
		ground.color = f2[0]


## Load a scene as context. at: Vector3/Vector2 or null; at_node: node name to spawn at.
## Waits until a context scene is ready to film: a VfxWarmup inside it (a level warming its effects up) has
## finished and the nodes it spawned are gone.
func settle_context() -> void:
	if context == null:
		return
	await viewport.get_tree().process_frame
	await viewport.get_tree().process_frame
	var waited := false
	for n in context.find_children("*", "Node", true, false):
		if n is VfxWarmup and not n.finished_run:
			await n.done
			waited = true
	if waited:
		for i in 4:
			await viewport.get_tree().process_frame


func use_context(path: String, at: Variant, at_node: String) -> String:
	var ps := load(path) as PackedScene
	if ps == null:
		return "cannot load context scene %s" % path
	context = ps.instantiate()
	viewport.add_child(context)
	if dim == "3d":
		viewport.own_world_3d = true
		var cams := context.find_children("*", "Camera3D", true, false)
		for c in cams:
			if (c as Camera3D).current:
				camera3 = c
		if camera3 == null and cams.size():
			camera3 = cams[0]
		if camera3 == null:
			camera3 = Camera3D.new()
			context.add_child(camera3)
			camera3.position = Vector3(0, 4, 8)
			camera3.look_at(Vector3.ZERO)
		camera3.current = true
		spawn_parent = context
		spawn_at = Vector3.ZERO
	else:
		var cams2 := context.find_children("*", "Camera2D", true, false)
		if cams2.size():
			camera2 = cams2[0]
			camera2.enabled = true
			camera2.make_current()
		spawn_parent = context
		spawn_at = Vector2.ZERO
	if at_node != "":
		var n := context.find_child(at_node, true, false)
		if n == null:
			return "no node named %s in %s" % [at_node, path]
		if n is Node3D:
			spawn_at = (n as Node3D).global_position + Vector3(0, 1.0, 0)
		elif n is Node2D:
			spawn_at = (n as Node2D).global_position
	elif at != null:
		spawn_at = at
	elif dim == "3d":
		spawn_at = camera3.global_position - camera3.global_basis.z * 5.0
		spawn_at.y = maxf(spawn_at.y - 1.0, 0.0)
	return ""


## Instance the effect (bypassing the Juice pool so every run is a fresh, independent node).
func spawn(effect: PackedScene) -> Node:
	var n := effect.instantiate()
	spawn_parent.add_child(n)
	if n is Node3D and spawn_at is Vector3:
		(n as Node3D).global_position = spawn_at
	elif n is Node2D and spawn_at is Vector2:
		(n as Node2D).global_position = spawn_at
	return n


func capture() -> Image:
	return viewport.get_texture().get_image()


func free_all() -> void:
	viewport.queue_free()
