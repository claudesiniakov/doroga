extends SceneTree
## Listens to a running scene (or a SoundBank --showcase script) headlessly: AudioEffectCapture at the
## end of Master (and Music, Voice, SFX, UI, Ambience when present), mixes in real time via Dummy driver,
## writes float WAVs for CLI analysis + agent listening, and tracks simultaneous voices.
##   --scene res://x.tscn --seconds 20 --out <dir> --buses Master,Music,... --layout res://default_bus_layout.tres
##   --showcase ui_tap,ui_confirm,coin,reward [--music explore] [--gap 0.85] --out <dir> ...

const T := preload("res://addons/audio_kit/core/tool_util.gd")

var caps := {}
var data := {}
var seconds := 20.0
var out_dir := ""
var t0 := 0
var next_count := 0.0
var voices := []
var max_voices := 0
var started := false
var scene_path := ""
var layout_loaded := false
var schedule := []
var sched_idx := 0
var showcase_music := ""


func _initialize() -> void:
	var a := T.args()
	scene_path = String(a.get("scene", ""))
	var showcase := String(a.get("showcase", ""))
	showcase_music = String(a.get("music", ""))
	var gap := maxf(0.25, float(a.get("gap", "0.85")))
	seconds = float(a.get("seconds", "20"))
	out_dir = String(a.get("out", ""))
	if AudioServer.bus_count <= 1:
		layout_loaded = T.apply_bus_layout(String(a.get("layout", "res://default_bus_layout.tres")))
	for b in String(a.get("buses", "Master")).split(",", false):
		var idx := AudioServer.get_bus_index(b)
		if idx < 0:
			continue
		var cap := AudioEffectCapture.new()
		cap.buffer_length = 1.0
		AudioServer.add_bus_effect(idx, cap, -1)
		caps[b] = cap
		data[b] = PackedByteArray()

	if showcase != "":
		var evs := showcase.split(",", false)
		var cursor := 0.8 if showcase_music != "" else 0.25
		if showcase_music != "":
			schedule.append({"at": 0.1, "kind": "music", "id": showcase_music})
		for raw_ev in evs:
			var ev := raw_ev.strip_edges()
			if ev == "":
				continue
			schedule.append({"at": cursor, "kind": "play", "id": ev})
			cursor += gap
		seconds = maxf(seconds, cursor + 1.2)
		# Kick AudioKit runtime node so bank loads before the first scheduled cue.
		var kit := AudioKit.instance()
		if kit != null:
			await process_frame
			await process_frame
		T.say("MIX", "showcase [%s]%s, driver %s, rate %d Hz, capturing %.1f s" % [showcase, (" over music=" + showcase_music) if showcase_music != "" else "", AudioServer.get_driver_name(), int(AudioServer.get_mix_rate()), seconds])
		t0 = Time.get_ticks_msec()
		started = true
		return

	var ps := load(scene_path) as PackedScene
	if ps == null:
		T.say("ERROR", "cannot load scene %s" % scene_path)
		T.say("RESULT", "FAIL mix")
		quit(1)
		return
	change_scene_to_packed(ps)
	T.say("MIX", "driver %s, mix rate %d Hz, capturing %s for %.1f s (real time)" % [AudioServer.get_driver_name(), int(AudioServer.get_mix_rate()), ", ".join(caps.keys()), seconds])
	t0 = Time.get_ticks_msec()
	started = true


func _drain() -> void:
	for b in caps:
		var c: AudioEffectCapture = caps[b]
		var n := c.get_frames_available()
		if n > 0:
			data[b].append_array(c.get_buffer(n).to_byte_array())


func _process(_delta: float) -> bool:
	if not started:
		return false
	_drain()
	var el := (Time.get_ticks_msec() - t0) / 1000.0
	while sched_idx < schedule.size() and el >= float(schedule[sched_idx]["at"]):
		var item: Dictionary = schedule[sched_idx]
		sched_idx += 1
		if String(item["kind"]) == "music":
			AudioKit.music(String(item["id"]), 0.2)
			T.say("TRIGGER", "%.2fs music %s" % [el, String(item["id"])])
		else:
			AudioKit.play(String(item["id"]))
			T.say("TRIGGER", "%.2fs play %s" % [el, String(item["id"])])
	if el >= next_count:
		next_count += 0.1
		var n := 0
		for p in T.players(root):
			if p.get("playing"):
				n += 1
		voices.append([snappedf(el, 0.01), n])
		max_voices = maxi(max_voices, n)
	if el >= seconds:
		_finish()
		return true
	return false


func _finish() -> void:
	_drain()
	var rate := int(AudioServer.get_mix_rate())
	var files := {}
	var discarded := {}
	for b in caps:
		var f := out_dir.path_join("%s.f32.wav" % String(b).to_lower())
		T.write_wav_f32(f, data[b], rate)
		files[b] = f
		discarded[b] = (caps[b] as AudioEffectCapture).get_discarded_frames()
	T.save_json(out_dir.path_join("mix_report.json"), {"scene": scene_path, "showcase": schedule, "seconds": seconds, "rate": rate, "driver": AudioServer.get_driver_name(), "files": files, "discarded": discarded, "voices": voices, "max_voices": max_voices, "layout_loaded_by_tool": layout_loaded})
	T.say("MIX", "captured %s; max %d voice(s) playing at once" % [", ".join(files.keys()), max_voices])
	T.say("RESULT", "PASS mix capture")
	quit(0)
