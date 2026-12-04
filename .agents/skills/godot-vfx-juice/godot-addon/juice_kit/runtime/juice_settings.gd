class_name JuiceSettings
extends RefCounted
## Player accessibility settings for juice (XAG 117 camera motion, XAG 118 / WCAG 2.3.1 flashes).
## Persisted in user://juice_settings.cfg; every juice_kit effect reads them on every call.
## Wire them to your options menu: JuiceSettings.set_shake_scale(slider.value) etc.

const PATH := "user://juice_settings.cfg"

static var _loaded := false
static var _shake_scale := 1.0
static var _flash_scale := 1.0
static var _reduce_motion := false


static func _ensure() -> void:
	if _loaded:
		return
	_loaded = true
	var c := JuiceConfig.get_config()
	_shake_scale = c.default_shake_scale
	_flash_scale = c.default_flash_scale
	_reduce_motion = c.default_reduce_motion
	var f := ConfigFile.new()
	if f.load(PATH) == OK:
		_shake_scale = clampf(float(f.get_value("juice", "shake_scale", _shake_scale)), 0.0, 1.0)
		_flash_scale = clampf(float(f.get_value("juice", "flash_scale", _flash_scale)), 0.0, 1.0)
		_reduce_motion = bool(f.get_value("juice", "reduce_motion", _reduce_motion))


static func save() -> void:
	_ensure()
	var f := ConfigFile.new()
	f.load(PATH)  # keep unrelated keys if the game shares the file
	f.set_value("juice", "shake_scale", _shake_scale)
	f.set_value("juice", "flash_scale", _flash_scale)
	f.set_value("juice", "reduce_motion", _reduce_motion)
	f.save(PATH)


## 0..1 multiplier on camera shake (0 = off). Reduce motion forces 0.
static func get_shake_scale() -> float:
	_ensure()
	return 0.0 if _reduce_motion else _shake_scale


static func set_shake_scale(v: float, persist := true) -> void:
	_ensure()
	_shake_scale = clampf(v, 0.0, 1.0)
	if persist:
		save()


## 0..1 multiplier on hit flashes and screen flashes (0 = off).
static func get_flash_scale() -> float:
	_ensure()
	return _flash_scale


static func set_flash_scale(v: float, persist := true) -> void:
	_ensure()
	_flash_scale = clampf(v, 0.0, 1.0)
	if persist:
		save()


## Reduce motion: no shake, no shockwave distortion, no slow-motion, shorter punch/squash.
static func get_reduce_motion() -> bool:
	_ensure()
	return _reduce_motion


static func set_reduce_motion(v: bool, persist := true) -> void:
	_ensure()
	_reduce_motion = v
	if persist:
		save()


## Forget the cached values (tests; or after the game rewrote the file itself).
static func reload() -> void:
	_loaded = false
