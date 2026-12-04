class_name DamageNumber
extends Node
## Floating number: pops (scale 0 -> 1.35 -> 1), rises with ease-out, fades over the last 40%.
## 3D: a billboard Label3D drawn on top (fixed_size, readable at any distance). 2D: a Label in a Node2D.
## Created by Juice.number(value, at, kind). Ignores time_scale so it reads during a hitstop.

static var _stack := {}  # rounded position -> last spawn usec, to fan out numbers from rapid hits


static func create(_owner: Node, text: String, at: Variant, kind := "normal") -> Node:
	var cfg := JuiceConfig.get_config()
	var color: Color = cfg.number_colors.get(kind, cfg.number_colors.get("normal", Color.WHITE))
	var crit := kind == "crit"
	var size := int(cfg.number_font_size * (1.35 if crit else 1.0))
	var parent: Node = Juice.spawn_parent(at)
	var three_d := at is Vector3 or at is Node3D
	var pos: Variant = at
	if at is Node3D:
		pos = (at as Node3D).global_position
	elif at is Node2D:
		pos = (at as Node2D).global_position
	var fan := _fan(pos)
	var node: Node
	if three_d:
		var l := Label3D.new()
		l.text = text
		l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		l.no_depth_test = true
		l.fixed_size = true
		l.pixel_size = 0.0012
		l.font_size = size
		l.outline_size = maxi(4, size / 5)
		l.outline_modulate = Color(0.05, 0.04, 0.06, 1.0)
		l.modulate = color
		l.render_priority = 10
		l.outline_render_priority = 9
		parent.add_child(l)
		l.global_position = (pos as Vector3) + Vector3(fan * 0.25, 0.4, 0.0)
		node = l
		_animate(l, "position:y", l.position.y, l.position.y + cfg.number_rise, cfg.number_duration, crit)
	else:
		var holder := Node2D.new()
		holder.z_index = 100
		var l := Label.new()
		l.text = text
		l.add_theme_font_size_override("font_size", size)
		l.add_theme_color_override("font_color", color)
		l.add_theme_constant_override("outline_size", maxi(4, size / 5))
		l.add_theme_color_override("font_outline_color", Color(0.05, 0.04, 0.06, 1.0))
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		l.size = Vector2(size * maxf(text.length(), 2) * 0.8, size * 1.3)
		l.position = -l.size * 0.5
		l.pivot_offset = l.size * 0.5
		holder.add_child(l)
		parent.add_child(holder)
		holder.global_position = (pos as Vector2 if pos is Vector2 else Vector2.ZERO) + Vector2(fan * 18.0, -24.0)
		node = holder
		var rise_px := cfg.number_rise * 64.0
		_animate(holder, "position:y", holder.position.y, holder.position.y - rise_px, cfg.number_duration, crit)
	return node


static func _fan(pos: Variant) -> float:
	var key := str(Vector3i((pos as Vector3).round()) if pos is Vector3 else (Vector2i((pos as Vector2) / 16.0) if pos is Vector2 else "x"))
	var now := Time.get_ticks_usec()
	var last: int = _stack.get(key, 0)
	_stack[key] = now
	if _stack.size() > 128:
		_stack.clear()
	if now - last < 400000:
		return randf_range(-1.0, 1.0)
	return 0.0


static func _animate(node: Node, prop: String, from: float, to: float, duration: float, crit: bool) -> void:
	var peak := 1.5 if crit else 1.35   # kill/crit pops peak 1.15-1.55 (KR, PoK, BB; 0.3.0: was 1.6)
	var s0: Variant = Vector3.ONE * 0.2 if node is Node3D else Vector2.ONE * 0.2
	var s1: Variant = Vector3.ONE * peak if node is Node3D else Vector2.ONE * peak
	var s2: Variant = Vector3.ONE if node is Node3D else Vector2.ONE
	node.set("scale", s0)
	var tw := node.create_tween().set_ignore_time_scale(true)
	tw.tween_property(node, "scale", s1, 0.07).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(node, "scale", s2, 0.12).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	var mv := node.create_tween().set_ignore_time_scale(true)
	mv.tween_property(node, prop, to, duration).from(from).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	var fade := node.create_tween().set_ignore_time_scale(true)
	fade.tween_interval(duration * 0.6)
	fade.tween_property(node, "modulate:a", 0.0, duration * 0.4)
	fade.tween_callback(node.queue_free)
