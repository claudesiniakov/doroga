extends SceneTree
## Dumps what Godot actually loads, for the CLI's checks (import verification and audit):
## imported streams (class, format, loop, bpm), the SoundBank, music resources and the bus layout.
## godot --headless --path P --script res://addons/audio_kit/tools/dump.gd -- --out <json>
##        [--streams "res://a.wav|res://b.ogg"] [--bank res://audio/sound_bank.tres] [--music "res://m.tres|..."]
##        [--layout res://default_bus_layout.tres]

const T := preload("res://addons/audio_kit/core/tool_util.gd")


func _initialize() -> void:
	var a := T.args()
	var out := {}
	var bad := 0
	out["streams"] = []
	for p in String(a.get("streams", "")).split("|", false):
		var s := load(p) as AudioStream
		if s == null:
			out.streams.append({"path": p, "ok": false})
			bad += 1
			continue
		var d := T.stream_info(s)
		d["ok"] = true
		d["path"] = p
		out.streams.append(d)
	if a.has("bank"):
		var bp := String(a.bank)
		var b: Resource = load(bp) if ResourceLoader.exists(bp) else null
		if b == null or not b.has_method("find"):
			out["bank"] = {"path": bp, "ok": false}
		else:
			var evs := []
			for ev in b.get("events"):
				evs.append({"id": ev.id, "bus": String(ev.bus), "volume_db": ev.volume_db, "max_polyphony": ev.max_polyphony, "cooldown": ev.cooldown,
					"category": ev.category, "frequent": ev.frequent, "measured_lufs": ev.measured_lufs, "spatial": ev.spatial, "stream": T.stream_info(ev.stream)})
			out["bank"] = {"path": bp, "ok": true, "events": evs, "music": b.get("music"), "target_lufs": b.get("target_lufs")}
	out["music"] = []
	for p in String(a.get("music", "")).split("|", false):
		var s := load(p) as AudioStream
		out.music.append(T.stream_info(s) if s else {"path": p, "class": "null"})
	if a.has("layout"):
		var ok := T.apply_bus_layout(String(a.layout))
		var buses := []
		for i in AudioServer.bus_count:
			var fx := []
			for j in AudioServer.get_bus_effect_count(i):
				var e := AudioServer.get_bus_effect(i, j)
				var fd := {"class": e.get_class()}
				if e is AudioEffectCompressor:
					fd["sidechain"] = String(e.sidechain)
				if e is AudioEffectHardLimiter:
					fd["ceiling_db"] = e.ceiling_db
				fx.append(fd)
			buses.append({"name": AudioServer.get_bus_name(i), "send": String(AudioServer.get_bus_send(i)), "volume_db": AudioServer.get_bus_volume_db(i), "effects": fx})
		out["layout"] = {"path": a.layout, "exists": ok, "buses": buses}
	T.save_json(String(a.get("out", "user://audio_dump.json")), out)
	T.say("RESULT", "%s dump (%d stream(s)%s)" % ["WARN" if bad else "PASS", out.streams.size(), ", %d failed to load" % bad if bad else ""])
	quit(0)
