class_name JuiceFrameLog
extends Node
## Frame pacing and juice log of REAL play, as shipped (fps cap and vsync as the player has them):
## one JSON line per frame {t, ms, tr (trauma), ts (Engine.time_scale), sa (shake adds this frame), sv (trauma
## added), hs (hitstop/slow-mo holding time), hp (Juice.hit calls this frame per preset, 0.3.0)} plus marks {t, mark}. `fx pacing` reads frame times (p50/p95/p99/max,
## hitches per minute, windows around marks); `fx budget` reads the juice (shakes per minute, stacking, hitstop
## frames at the cap). Start it from the game (a debug flag) or a tool:
##   JuiceFrameLog.start("user://frames.jsonl")   ...   JuiceFrameLog.mark("fight_start")   ...   JuiceFrameLog.stop()
## The game raises marks at moments that tend to hitch: fight start, zone change, town arrival, cutscene start.
##
## Work per frame (0.2.1): under a fps cap the frame interval hides how much of the budget a frame used - a laptop
## at 30 fps shows 33.3 ms whether the work took 2 ms or 30 ms, and a 20 ms spike that is invisible there is a 100 ms
## hitch on a phone 5x slower. Each row also has w (main-thread physics + process ms: from the first node of the frame
## to this one, the last), c (CPU ms the renderer spent on the root viewport) and g (its GPU ms); `fx pacing
## --slower K` projects them onto a device K times slower. Performance.TIME_PROCESS is NOT used: it is the maximum
## over the last second, refreshed once a second. The cap is written again whenever Engine.max_fps changes
## ({t, cap}): render settings often set it after the log has started. pc - pipelines compiled in that frame: a
## long frame with pc is shader compilation (warm it up), without pc it is work or loading.

const NODE_NAME := "JuiceFrameLog"

static var _node: JuiceFrameLog = null

var _file: FileAccess
var _t0 := 0
var _last := 0
var _adds := 0
var _added := 0.0
var _hits := {}
var _frames := 0
var _cap := -1
var _vp := RID()
var _begin := 0 # usec of the first physics/process call of this frame (_FrameBegin)
var _compiled := -1 # pipeline compilations so far (VfxWarmup.compilations): a frame that compiled says pc


## The first node of every frame (physics and process): marks when the frame's own work began.
class _FrameBegin extends Node:
	var _log: JuiceFrameLog

	func _init(owner_log: JuiceFrameLog) -> void:
		_log = owner_log
		process_mode = Node.PROCESS_MODE_ALWAYS
		process_priority = -1000000
		process_physics_priority = -1000000

	func _physics_process(_delta: float) -> void:
		if _log._begin == 0:
			_log._begin = Time.get_ticks_usec()

	func _process(_delta: float) -> void:
		if _log._begin == 0:
			_log._begin = Time.get_ticks_usec()


## Starts logging to `path` (user:// or absolute). Returns false when the file cannot be opened.
static func start(path: String) -> bool:
	stop()
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null:
		return false
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		push_warning("JuiceFrameLog: cannot open %s" % path)
		return false
	var n := JuiceFrameLog.new()
	n.name = NODE_NAME
	n._file = f
	n._t0 = Time.get_ticks_usec()
	n._last = n._t0
	n.process_mode = Node.PROCESS_MODE_ALWAYS
	n.process_priority = 1000000  # after the game: the frame's own work is in the measured interval
	tree.root.add_child.call_deferred(n)
	n.add_child(_FrameBegin.new(n))
	n._vp = tree.root.get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(n._vp, true)
	_node = n
	f.store_line(JSON.stringify({"meta": {"max_fps": Engine.max_fps, "vsync": DisplayServer.window_get_vsync_mode(),
		"physics_fps": Engine.physics_ticks_per_second, "renderer": RenderingServer.get_current_rendering_method(),
		"os": OS.get_name(), "model": OS.get_model_name()}}))
	return true


static func is_running() -> bool:
	return is_instance_valid(_node)


## A named moment (fight_start, zone_change, town, cutscene:<id>) - `fx pacing` reports the worst frame around it.
static func mark(what: String) -> void:
	if is_instance_valid(_node) and _node._file:
		_node._file.store_line(JSON.stringify({"t": _node._now(), "mark": what}))


## Called by Juice.shake(): counts trauma adds per frame (stacking from many enemies reads as constant shaking).
static func note_shake(amount: float) -> void:
	if is_instance_valid(_node):
		_node._adds += 1
		_node._added += amount


## Called by Juice.hit(): hits per preset this frame - `fx budget` checks that routine presets add no shake or
## hitstop (0 of 8 profitable games shake or freeze on routine hits).
static func note_hit(preset: String) -> void:
	if is_instance_valid(_node):
		_node._hits[preset] = int(_node._hits.get(preset, 0)) + 1


static func stop() -> void:
	if is_instance_valid(_node):
		if _node._file:
			_node._file.flush()
			_node._file = null
		_node.queue_free()
	_node = null


func _now() -> float:
	return snappedf((Time.get_ticks_usec() - _t0) / 1000000.0, 0.0001)


func _process(_delta: float) -> void:
	if _file == null:
		return
	var now := Time.get_ticks_usec()
	var row := {"t": _now(), "ms": snappedf((now - _last) / 1000.0, 0.01), "ts": snappedf(Engine.time_scale, 0.001)}
	_last = now
	row["tr"] = snappedf(Juice.current_trauma(), 0.001)
	if _begin > 0:
		row["w"] = snappedf((now - _begin) / 1000.0, 0.01)
	_begin = 0
	row["c"] = snappedf(RenderingServer.viewport_get_measured_render_time_cpu(_vp), 0.01)
	row["g"] = snappedf(RenderingServer.viewport_get_measured_render_time_gpu(_vp), 0.01)
	var compiled := VfxWarmup.compilations()
	if _compiled >= 0 and compiled > _compiled:
		row["pc"] = compiled - _compiled
	_compiled = compiled
	if Engine.max_fps != _cap:
		_cap = Engine.max_fps
		_file.store_line(JSON.stringify({"t": _now(), "cap": _cap}))
	if Juice.is_time_held():
		row["hs"] = true
	if _adds:
		row["sa"] = _adds
		row["sv"] = snappedf(_added, 0.001)
	if not _hits.is_empty():
		row["hp"] = _hits
		_hits = {}
	_adds = 0
	_added = 0.0
	_file.store_line(JSON.stringify(row))
	_frames += 1
	if _frames % 300 == 0:
		_file.flush()


func _exit_tree() -> void:
	if _file:
		_file.flush()
	if _node == self:
		_node = null
