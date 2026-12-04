class_name ScreenFlash
extends CanvasLayer
## Full-screen flash with photosensitivity guards (WCAG 2.3.1, XAG 118):
## - alpha <= JuiceConfig.screen_flash_max_alpha * JuiceSettings flash_scale;
## - at most JuiceConfig.flash_max_per_s flash starts in any rolling second (extra calls are dropped);
## - saturated red (R/(R+G+B) >= 0.8) is capped to alpha 0.25, which keeps the blend below the WCAG
##   saturated-red definition over normal scenes. Prefer a red edge vignette for damage.
## Use it for rare, big moments (level up, nuke). Hits want a local flash: Juice.flash(target).

const RED_CAP := 0.25

static var _starts: Array[int] = []

var _rect: ColorRect
var _color := Color.WHITE
var _duration := 0.12


static func flash(owner: Node, color: Color, duration: float, alpha: float) -> void:
	var cfg := JuiceConfig.get_config()
	var a := minf(alpha, cfg.screen_flash_max_alpha) * JuiceSettings.get_flash_scale()
	if a <= 0.001 or duration <= 0.0:
		return
	var sum := color.r + color.g + color.b
	if sum > 0.0 and color.r / sum >= 0.8:
		a = minf(a, RED_CAP)
	var now := Time.get_ticks_usec()
	_starts = _starts.filter(func(t: int) -> bool: return now - t < 1000000)
	if _starts.size() >= cfg.flash_max_per_s:
		return
	_starts.append(now)
	var layer := ScreenFlash.new()
	layer.layer = 100
	layer._color = Color(color.r, color.g, color.b, a)
	layer._duration = duration
	owner.add_child.call_deferred(layer)


func _ready() -> void:
	var duration := _duration
	_rect = ColorRect.new()
	_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	_rect.color = _color
	add_child(_rect)
	var tw := create_tween().set_ignore_time_scale(true)
	tw.tween_interval(duration * 0.25)
	tw.tween_property(_rect, "color:a", 0.0, duration * 0.75).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_callback(queue_free)
