extends SceneTree
## Builds the SoundBank resource from the spec the CLI resolved (gains already computed from measured
## loudness): one SoundEvent per event, variations in an AudioStreamRandomizer. Saves, reloads and
## verifies. godot --headless --path P --script res://addons/audio_kit/tools/bank.gd -- --spec <json> --out res://audio/sound_bank.tres

const T := preload("res://addons/audio_kit/core/tool_util.gd")
const BankScript := preload("res://addons/audio_kit/runtime/sound_bank.gd")
const EventScript := preload("res://addons/audio_kit/runtime/sound_event.gd")
const SPATIAL := {"none": 0, "auto": 1, "2d": 2, "3d": 3}


func _initialize() -> void:
	var a := T.args()
	var spec: Variant = T.load_json(String(a.get("spec", "")))
	var out := String(a.get("out", "res://audio/sound_bank.tres"))
	if typeof(spec) != TYPE_DICTIONARY:
		T.say("ERROR", "cannot read spec %s" % a.get("spec", ""))
		T.say("RESULT", "FAIL bank")
		quit(1)
		return
	var bank: SoundBank = BankScript.new()
	bank.target_lufs = float(spec.get("target_lufs", -16.0))
	bank.generated_by = String(spec.get("generated_by", "godot-game-audio"))
	bank.music = spec.get("music", {})
	var bad := 0
	for e in spec.get("events", []):
		var ev: SoundEvent = EventScript.new()
		ev.id = String(e.id)
		ev.bus = StringName(e.get("bus", "SFX"))
		ev.volume_db = float(e.get("volume_db", 0.0))
		ev.max_polyphony = int(e.get("max_polyphony", 4))
		ev.cooldown = float(e.get("cooldown", 0.0))
		ev.spatial = SPATIAL.get(String(e.get("spatial", "auto")), 1)
		ev.max_distance = float(e.get("max_distance", 0.0))
		ev.unit_size = float(e.get("unit_size", 10.0))
		ev.category = String(e.get("category", "sfx"))
		ev.frequent = bool(e.get("frequent", false))
		ev.measured_lufs = float(e.get("measured_lufs", 0.0))
		var streams: Array[AudioStream] = []
		for p in e.get("streams", []):
			var s := load(String(p)) as AudioStream
			if s == null:
				T.check("FAIL", "stream", "%s: cannot load %s (imported?)" % [ev.id, p])
				bad += 1
				continue
			streams.append(s)
		if streams.is_empty():
			continue
		var semis := float(e.get("random_pitch_semitones", 0.0))
		var vol := float(e.get("random_volume_db", 0.0))
		if streams.size() == 1 and semis <= 0.0 and vol <= 0.0:
			ev.stream = streams[0]
		else:
			var r := AudioStreamRandomizer.new()
			for s in streams:
				r.add_stream(-1, s, 1.0)
			r.playback_mode = AudioStreamRandomizer.PLAYBACK_RANDOM if streams.size() < 3 else AudioStreamRandomizer.PLAYBACK_RANDOM_NO_REPEATS
			# random_pitch is a multiplier (pitch in [1/p, p]); 4.7 exposes it as semitones too.
			r.random_pitch = pow(2.0, semis / 12.0)
			r.random_volume_offset_db = vol
			ev.stream = r
		ev.variations = streams.size()
		bank.events.append(ev)
	var err := ResourceSaver.save(bank, out)
	if err != OK:
		T.say("ERROR", "cannot save %s: %s" % [out, error_string(err)])
		T.say("RESULT", "FAIL bank")
		quit(1)
		return
	# verify: reload from disk (no cache) and compare
	var back := ResourceLoader.load(out, "", ResourceLoader.CACHE_MODE_IGNORE) as SoundBank
	if back == null:
		T.check("FAIL", "reload", "%s does not load back as SoundBank" % out)
		bad += 1
	else:
		var vars := 0
		for ev in back.events:
			var n := 1
			if ev.stream is AudioStreamRandomizer:
				n = (ev.stream as AudioStreamRandomizer).streams_count
			vars += n
			T.say("EVENT", "%s bus=%s volume_db=%.1f variations=%d polyphony=%d cooldown=%.3f %s" % [ev.id, ev.bus, ev.volume_db, n, ev.max_polyphony, ev.cooldown, ev.stream.get_class()])
		T.check("PASS" if back.events.size() == spec.get("events", []).size() else "FAIL", "reload", "%s: %d event(s), %d stream(s), %d music state(s)" % [out, back.events.size(), vars, back.music.size()])
	T.say("RESULT", "%s bank %s" % ["FAIL" if bad else "PASS", out])
	quit(2 if bad else 0)
