class_name VfxEffect3D
extends Node3D
## Root of a 3D juice_kit effect (built by `fx make`). play() restarts every particle layer after its
## delay (restart(), never `emitting = true`, which does not restart a finished one-shot), fires the
## optional flash light, shows numbers / runs a shader demo, and when every one-shot layer reported
## `finished` (+ the sub-emitter tail) it emits `finished` and frees itself - or goes back to the Juice
## pool. Looping effects run until stop().

signal finished

@export var autoplay := true
@export var auto_free := true
@export var looping := false
## layer node name -> start delay in seconds (scaled time: a hitstop freezes the effect too)
@export var delays: Dictionary = {}
## layer names fed by another layer (sub-emitters): never restarted directly, not awaited
@export var sub_layers: PackedStringArray = []
## extra wait after the last `finished` (sub-emitter particles still alive), seconds
@export var tail := 0.0
## safety net: free after this many seconds even if a `finished` never arrives
@export var max_life := 4.0
@export var light_energy := 0.0
@export var light_duration := 0.0
## seconds before the flash light fires (e.g. after an anticipation phase)
@export var light_delay := 0.0
## recipe name, for audits
@export var recipe := ""
## floating numbers to show: [[delay, text, kind], ...] (damage_number recipe)
@export var numbers: Array = []
## shader / screen demo run by play(): "" | "flash" | "dissolve" | "shockwave"
@export var demo := ""
@export var demo_params: Dictionary = {}

var _gen := 0
var _pending := 0
var _playing := false
var _connected := false


func _ready() -> void:
	if not _connected:
		_connected = true
		for p in layers():
			if p.has_signal("finished") and not sub_layers.has(String(p.name)):
				p.connect("finished", _on_layer_finished)
	if autoplay and not has_meta("_juice_path"):
		play()


## The particle layers (direct GPUParticles3D / CPUParticles3D children).
func layers() -> Array[Node]:
	var out: Array[Node] = []
	for c in get_children():
		if c is GPUParticles3D or c is CPUParticles3D:
			out.append(c)
	return out


func play() -> void:
	if not is_inside_tree():
		return
	_gen += 1
	var gen := _gen
	_playing = true
	_pending = 0
	for p in layers():
		if sub_layers.has(String(p.name)):
			continue
		if p.get("one_shot"):
			_pending += 1
		p.set("emitting", false)
		var d: float = float(delays.get(String(p.name), 0.0))
		if d > 0.0:
			get_tree().create_timer(d, false).timeout.connect(_start_layer.bind(p, gen))
		else:
			_start_layer(p, gen)
	var extra := 0.0
	for nb in numbers:
		var row: Array = nb
		extra = maxf(extra, float(row[0]) + JuiceConfig.get_config().number_duration)
		get_tree().create_timer(float(row[0]), false).timeout.connect(_show_number.bind(String(row[1]), String(row[2]) if row.size() > 2 else "normal", gen))
	if demo != "":
		extra = maxf(extra, _run_demo(gen))
	if not looping:
		get_tree().create_timer(max_life, false).timeout.connect(_safety.bind(gen))
		if _pending == 0:
			get_tree().create_timer(maxf(maxf(light_duration + light_delay, 0.05) + tail, extra), false).timeout.connect(_done.bind(gen))
	var light := get_node_or_null("Flash") as Light3D
	if light and light_energy > 0.0:
		light.light_energy = 0.0
		if light_delay > 0.0:
			get_tree().create_timer(light_delay, false).timeout.connect(_fire_light.bind(light, gen))
		else:
			_fire_light(light, gen)


func _fire_light(light: Light3D, gen: int) -> void:
	if gen != _gen or not is_instance_valid(light):
		return
	light.visible = true
	light.light_energy = light_energy
	var tw := light.create_tween()
	tw.tween_property(light, "light_energy", 0.0, maxf(light_duration, 0.01)).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)


func _start_layer(p: Node, gen: int) -> void:
	if gen != _gen or not is_instance_valid(p):
		return
	p.call("restart")


func _show_number(text: String, kind: String, gen: int) -> void:
	if gen == _gen and is_inside_tree():
		Juice.number(text, self, kind)


## Demo target for the shader recipes: a 1.8 m capsule that gets flashed / dissolved, or a shockwave here.
func _run_demo(gen: int) -> float:
	var dur := float(demo_params.get("duration", 0.6))
	if demo == "shockwave":
		Juice.shockwave(self, float(demo_params.get("strength", 0.035)), dur, float(demo_params.get("radius", 0.45)))
		return dur
	var target := MeshInstance3D.new()
	var cm := CapsuleMesh.new()
	cm.radius = 0.35
	cm.height = 1.8
	target.mesh = cm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color.html(String(demo_params.get("color", "#6b7fa8")))
	target.material_override = mat
	target.position = Vector3(0, 0.9, 0)
	add_child(target)
	if demo == "flash":
		var hits := int(demo_params.get("hits", 1))
		var gap := float(demo_params.get("gap", 0.3))
		for i in hits:
			get_tree().create_timer(0.05 + i * gap, false).timeout.connect(_demo_flash.bind(target, gen))
		return 0.05 + hits * gap + 0.2
	if demo == "dissolve":
		target.material_override = null
		target.set_surface_override_material(0, mat)
		Juice.dissolve(target, dur, Color.html(String(demo_params.get("edge_color", "#ff8c26"))), true)
		return dur + 0.1
	return 0.0


func _demo_flash(target: Node, gen: int) -> void:
	if gen == _gen and is_instance_valid(target):
		Juice.flash(target, Color.html(String(demo_params.get("flash_color", "#ffffff"))), float(demo_params.get("flash_duration", 0.12)))


func _on_layer_finished() -> void:
	if not _playing:
		return
	_pending -= 1
	if _pending <= 0:
		var gen := _gen
		if tail > 0.0:
			get_tree().create_timer(tail, false).timeout.connect(_done.bind(gen))
		else:
			_done(gen)


func _safety(gen: int) -> void:
	if gen == _gen and _playing:
		_done(gen)


func _done(gen: int) -> void:
	if gen != _gen or not _playing:
		return
	_playing = false
	finished.emit()
	if auto_free:
		_dispose()


func _dispose() -> void:
	var j := Juice.instance()
	if has_meta("_juice_path") and j and j.release(self):
		return
	queue_free()


## Stop emitting; with free_after, the node frees itself once the live particles have died.
func stop(free_after := true) -> void:
	_gen += 1
	_playing = false
	var longest := 0.0
	for p in layers():
		p.set("emitting", false)
		longest = maxf(longest, float(p.get("lifetime")))
	if free_after:
		get_tree().create_timer(longest + tail + 0.05, false).timeout.connect(_dispose)
