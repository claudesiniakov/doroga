extends SceneTree
## Builds an adaptive-music resource from a resolved spec and proves it offline:
##   - type interactive: AudioStreamInteractive (clips may be plain streams or synchronized layer sets)
##   - type synchronized: AudioStreamSynchronized (vertical layers)
##   - type playlist: AudioStreamPlaylist (menu / ambient rotation)
## Test render (deterministic, no audio device): the playback is mixed with mix_audio() in 10 ms chunks;
## at each scheduled time the tool calls switch_to_clip_by_name() and records when the current clip
## actually changed, plus the audio, for the CLI to measure (bar alignment, loop seams, level).
## godot --headless --path P --script res://addons/audio_kit/tools/music.gd -- --spec <json> --out res://audio/music/x.tres --render <wav> --report <json>

const T := preload("res://addons/audio_kit/core/tool_util.gd")
const FROM := {"immediate": AudioStreamInteractive.TRANSITION_FROM_TIME_IMMEDIATE, "next_beat": AudioStreamInteractive.TRANSITION_FROM_TIME_NEXT_BEAT, "next_bar": AudioStreamInteractive.TRANSITION_FROM_TIME_NEXT_BAR, "end": AudioStreamInteractive.TRANSITION_FROM_TIME_END}
const TO := {"same_position": AudioStreamInteractive.TRANSITION_TO_TIME_SAME_POSITION, "start": AudioStreamInteractive.TRANSITION_TO_TIME_START, "previous_position": AudioStreamInteractive.TRANSITION_TO_TIME_PREVIOUS_POSITION}
const FADE := {"disabled": AudioStreamInteractive.FADE_DISABLED, "in": AudioStreamInteractive.FADE_IN, "out": AudioStreamInteractive.FADE_OUT, "cross": AudioStreamInteractive.FADE_CROSS, "automatic": AudioStreamInteractive.FADE_AUTOMATIC}
const ADV := {"disabled": AudioStreamInteractive.AUTO_ADVANCE_DISABLED, "enabled": AudioStreamInteractive.AUTO_ADVANCE_ENABLED, "return_to_hold": AudioStreamInteractive.AUTO_ADVANCE_RETURN_TO_HOLD}

var bad := 0


func _stream(v: Variant) -> AudioStream:
	if typeof(v) == TYPE_STRING:
		var s := load(String(v)) as AudioStream
		if s == null:
			T.check("FAIL", "stream", "cannot load %s (imported?)" % v)
			bad += 1
		return s
	if typeof(v) == TYPE_DICTIONARY and v.has("layers"):
		var sy := AudioStreamSynchronized.new()
		var layers: Array = v.layers
		sy.stream_count = layers.size()
		for i in layers.size():
			var l: Dictionary = layers[i]
			sy.set_sync_stream(i, _stream(l.stream))
			sy.set_sync_stream_volume(i, float(l.get("volume_db", 0.0)))
		return sy
	T.check("FAIL", "stream", "bad stream entry %s" % [v])
	bad += 1
	return null


func _build(spec: Dictionary) -> AudioStream:
	var type := String(spec.get("type", "interactive"))
	if type == "synchronized":
		return _stream({"layers": spec.get("layers", [])})
	if type == "playlist":
		var pl := AudioStreamPlaylist.new()
		var list: Array = spec.get("streams", [])
		pl.stream_count = list.size()
		for i in list.size():
			pl.set_list_stream(i, _stream(list[i]))
		pl.loop = bool(spec.get("loop", true))
		pl.shuffle = bool(spec.get("shuffle", false))
		pl.fade_time = float(spec.get("fade_time", 0.3))
		return pl
	var ai := AudioStreamInteractive.new()
	var clips: Array = spec.get("clips", [])
	ai.clip_count = clips.size()
	var index := {}
	for i in clips.size():
		index[String(clips[i].name)] = i
	for i in clips.size():
		var c: Dictionary = clips[i]
		ai.set_clip_name(i, StringName(c.name))
		ai.set_clip_stream(i, _stream(c.stream))
		ai.set_clip_auto_advance(i, ADV.get(String(c.get("auto_advance", "disabled")), 0))
		if c.has("next") and index.has(String(c.next)):
			ai.set_clip_auto_advance_next_clip(i, index[String(c.next)])
	ai.initial_clip = index.get(String(spec.get("initial", clips[0].name if clips.size() else "")), 0)
	for t in spec.get("transitions", []):
		var from_i: int = AudioStreamInteractive.CLIP_ANY if String(t.from) == "*" else index.get(String(t.from), -2)
		var to_i: int = AudioStreamInteractive.CLIP_ANY if String(t.to) == "*" else index.get(String(t.to), -2)
		if from_i == -2 or to_i == -2:
			T.check("FAIL", "transition", "unknown clip in %s -> %s" % [t.from, t.to])
			bad += 1
			continue
		var filler: int = index.get(String(t.get("filler", "")), 0)
		ai.add_transition(from_i, to_i, FROM.get(String(t.get("from_time", "next_bar")), 2), TO.get(String(t.get("to_time", "start")), 1),
			FADE.get(String(t.get("fade", "cross")), 3), float(t.get("fade_beats", 2.0)), t.has("filler"), filler, bool(t.get("hold_previous", false)))
	return ai


func _render(stream: AudioStream, plan: Dictionary, wav_path: String) -> Dictionary:
	var rate := int(AudioServer.get_mix_rate())
	var chunk := int(rate / 100)
	var pb := stream.instantiate_playback()
	pb.start(0.0)
	var seconds := float(plan.get("seconds", 10.0))
	var switches: Array = plan.get("switches", [])
	var si := 0
	var data := PackedByteArray()
	var frames := 0
	var events := []
	var last_clip := -1
	var pbi := pb as AudioStreamPlaybackInteractive
	if pbi:
		last_clip = pbi.get_current_clip_index()
	var pending: Dictionary = {}
	while frames < int(seconds * rate):
		var t := float(frames) / rate
		if si < switches.size() and t >= float(switches[si].at):
			if pbi:
				pbi.switch_to_clip_by_name(StringName(switches[si].to))
				pending = {"requested_at": t, "to": String(switches[si].to)}
			si += 1
		var buf: PackedVector2Array = pb.mix_audio(1.0, chunk)
		if buf.size() == 0:
			break
		data.append_array(buf.to_byte_array())
		frames += buf.size()
		if pbi:
			var c := pbi.get_current_clip_index()
			if c != last_clip:
				var name := String((stream as AudioStreamInteractive).get_clip_name(c)) if c >= 0 else ""
				events.append({"at": float(frames) / rate, "clip": name, "requested_at": pending.get("requested_at", -1.0)})
				last_clip = c
				pending = {}
	T.write_wav_f32(wav_path, data, rate)
	return {"rate": rate, "frames": frames, "events": events, "chunk_s": float(chunk) / rate}


func _initialize() -> void:
	var a := T.args()
	var spec: Variant = T.load_json(String(a.get("spec", "")))
	if typeof(spec) != TYPE_DICTIONARY:
		T.say("ERROR", "cannot read spec")
		T.say("RESULT", "FAIL music")
		quit(1)
		return
	var out := String(a.get("out", ""))
	var stream := _build(spec)
	if stream == null or bad:
		T.say("RESULT", "FAIL music (%d problem(s) building)" % bad)
		quit(2)
		return
	var err := ResourceSaver.save(stream, out)
	if err != OK:
		T.say("ERROR", "cannot save %s: %s" % [out, error_string(err)])
		T.say("RESULT", "FAIL music")
		quit(1)
		return
	var back := ResourceLoader.load(out, "", ResourceLoader.CACHE_MODE_IGNORE) as AudioStream
	var info := T.stream_info(back)
	T.say("MUSIC", "%s saved as %s" % [out, info.get("class", "?")])
	var report := {"out": out, "info": info}
	if a.has("render") and back != null:
		report["render"] = _render(back, spec.get("test", {}), String(a.get("render")))
		for e in report.render.events:
			T.say("MUSIC", "clip -> %s at %.3f s (requested %.3f s)" % [e.clip, e.at, e.requested_at])
	if a.has("report"):
		T.save_json(String(a.get("report")), report)
	T.say("RESULT", "PASS music %s" % out)
	quit(0)
