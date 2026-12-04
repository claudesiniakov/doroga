class_name DesignTelemetry
extends RefCounted
## Playtest telemetry for the game-design skill: one JSON object per line in
## user://design_telemetry/<session>.jsonl, read by `design telemetry --project <dir>`.
## Global class, no autoload or plugin activation needed.
##
##   DesignTelemetry.ftue_step(3, "first_choice")
##   DesignTelemetry.milestone("first_beacon")
##   DesignTelemetry.death("boss_1", "fire")
##   DesignTelemetry.event("purchase", {"sku": "starter_pack", "usd": 4.99})
##   # on quit (NOTIFICATION_WM_CLOSE_REQUEST / NOTIFICATION_APPLICATION_PAUSED):
##   DesignTelemetry.end_session()
##
## Event schema: {"t": unix ms, "session": id, "player": id, "event": name, "props": {...}}.
## Turn it off in release builds with DesignTelemetry.enabled = false (or ship without the folder).

const DIR := "user://design_telemetry"

static var enabled: bool = true
static var _file: FileAccess
static var _session: String = ""
static var _player: String = ""


## Opens a new session file. Called automatically by the first event.
static func start_session() -> void:
	if not enabled:
		return
	DirAccess.make_dir_recursive_absolute(DIR)
	_player = _player_id()
	_session = "%d_%04d" % [int(Time.get_unix_time_from_system()), randi() % 10000]
	_file = FileAccess.open("%s/%s.jsonl" % [DIR, _session], FileAccess.WRITE)
	_write("session_start", {"platform": OS.get_name(), "version": ProjectSettings.get_setting("application/config/version", "")})


static func end_session() -> void:
	if _file == null:
		return
	_write("session_end", {})
	_file.close()
	_file = null


static func event(name: String, props: Dictionary = {}) -> void:
	if not enabled:
		return
	if _file == null:
		start_session()
	_write(name, props)


## FTUE funnel step: index orders the steps (0, 1, 2...), step is a readable name.
static func ftue_step(index: int, step: String) -> void:
	event("ftue_step", {"index": index, "step": step})


static func milestone(id: String) -> void:
	event("milestone", {"id": id})


static func death(where: String, cause: String = "") -> void:
	event("death", {"where": where, "cause": cause})


static func _write(name: String, props: Dictionary) -> void:
	if _file == null:
		return
	var row := {
		"t": int(Time.get_unix_time_from_system() * 1000.0),
		"session": _session,
		"player": _player,
		"event": name,
		"props": props,
	}
	_file.store_line(JSON.stringify(row))
	_file.flush()


## A random id kept per install, so sessions of one player can be grouped.
static func _player_id() -> String:
	var path := DIR + "/player_id.txt"
	if FileAccess.file_exists(path):
		var f := FileAccess.open(path, FileAccess.READ)
		var id := f.get_as_text().strip_edges()
		if id != "":
			return id
	var new_id := "%08x" % randi()
	var w := FileAccess.open(path, FileAccess.WRITE)
	w.store_string(new_id)
	return new_id
