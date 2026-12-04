extends SceneTree
## Bus layout: init (add what is missing, never delete) or check (report + rules), and a JSON dump.
## godot --headless --path P --script res://addons/audio_kit/tools/bus.gd -- --mode init|check
##        --spec <json: list, ceiling_db, limiter, duck{bus,under,threshold_db,ratio,attack_ms,release_ms}, replace_limiter>
##        --layout res://default_bus_layout.tres --out <report.json>

const T := preload("res://addons/audio_kit/core/tool_util.gd")


func _bus_report() -> Array:
	var out := []
	for i in AudioServer.bus_count:
		var fx := []
		for j in AudioServer.get_bus_effect_count(i):
			var e := AudioServer.get_bus_effect(i, j)
			var d := {"class": e.get_class(), "enabled": AudioServer.is_bus_effect_enabled(i, j)}
			if e is AudioEffectHardLimiter:
				d["ceiling_db"] = e.ceiling_db
				d["pre_gain_db"] = e.pre_gain_db
			elif e is AudioEffectCompressor:
				d["sidechain"] = String(e.sidechain)
				d["threshold"] = e.threshold
				d["ratio"] = e.ratio
				d["attack_us"] = e.attack_us
				d["release_ms"] = e.release_ms
			fx.append(d)
		out.append({"name": AudioServer.get_bus_name(i), "send": String(AudioServer.get_bus_send(i)), "volume_db": AudioServer.get_bus_volume_db(i), "mute": AudioServer.is_bus_mute(i), "effects": fx})
	return out


func _initialize() -> void:
	var a := T.args()
	var mode := String(a.get("mode", "check"))
	var spec: Dictionary = T.load_json(String(a.get("spec", ""))) if a.has("spec") else {}
	var layout := String(a.get("layout", "res://default_bus_layout.tres"))
	var had := T.apply_bus_layout(layout)
	var changes: Array[String] = []
	var bad := 0
	if mode == "init":
		for n in spec.get("list", []):
			if AudioServer.get_bus_index(n) < 0:
				AudioServer.add_bus(-1)
				var idx := AudioServer.bus_count - 1
				AudioServer.set_bus_name(idx, n)
				AudioServer.set_bus_send(idx, &"Master")
				changes.append("added bus %s -> Master" % n)
		var has_hard := false
		var old_idx := -1
		for j in AudioServer.get_bus_effect_count(0):
			var e := AudioServer.get_bus_effect(0, j)
			if e is AudioEffectHardLimiter:
				has_hard = true
			elif e is AudioEffectLimiter:
				old_idx = j
		if old_idx >= 0 and spec.get("replace_limiter", false):
			AudioServer.remove_bus_effect(0, old_idx)
			changes.append("removed deprecated AudioEffectLimiter from Master")
			old_idx = -1
		if not has_hard and spec.get("limiter", true):
			var hl := AudioEffectHardLimiter.new()
			hl.ceiling_db = float(spec.get("ceiling_db", -1.3))
			AudioServer.add_bus_effect(0, hl, -1)
			changes.append("Master: AudioEffectHardLimiter ceiling %.1f dB (last in chain)" % hl.ceiling_db)
		var duck: Dictionary = spec.get("duck", {})
		if not duck.is_empty():
			var bi := AudioServer.get_bus_index(String(duck.get("bus", "Music")))
			var under := String(duck.get("under", "Voice"))
			if bi >= 0 and AudioServer.get_bus_index(under) >= 0:
				var found := false
				for j in AudioServer.get_bus_effect_count(bi):
					var e := AudioServer.get_bus_effect(bi, j)
					if e is AudioEffectCompressor and String(e.sidechain) == under:
						found = true
				if not found:
					var c := AudioEffectCompressor.new()
					c.sidechain = StringName(under)
					c.threshold = float(duck.get("threshold_db", -18.0))
					c.ratio = float(duck.get("ratio", 3.0))
					c.attack_us = float(duck.get("attack_ms", 10.0)) * 1000.0
					c.release_ms = float(duck.get("release_ms", 300.0))
					AudioServer.add_bus_effect(bi, c, -1)
					changes.append("%s: ducking compressor, sidechain %s (threshold %.0f dB, ratio %.0f:1)" % [duck.get("bus", "Music"), under, c.threshold, c.ratio])
		if changes.is_empty():
			T.say("BUS", "layout already complete, nothing changed")
		else:
			var err := ResourceSaver.save(AudioServer.generate_bus_layout(), layout)
			if err != OK:
				T.say("ERROR", "cannot save %s: %s" % [layout, error_string(err)])
				bad += 1
			for c in changes:
				T.say("BUS", c)
			T.say("BUS", "saved %s%s" % [layout, "" if had else " (new file)"])
		had = T.apply_bus_layout(layout)
	# ---- checks (both modes)
	if not had and mode == "check":
		T.check("FAIL", "layout", "no bus layout at %s: everything plays on Master (audio bus init)" % layout)
		bad += 1
	for n in spec.get("list", []):
		if AudioServer.get_bus_index(n) < 0:
			T.check("FAIL", "bus", "bus %s missing (audio bus init)" % n)
			bad += 1
	for i in range(1, AudioServer.bus_count):
		var send := AudioServer.get_bus_send(i)
		if AudioServer.get_bus_index(send) < 0:
			T.check("FAIL", "send", "bus %s sends to missing bus '%s' (silent)" % [AudioServer.get_bus_name(i), send])
			bad += 1
		if AudioServer.get_bus_volume_db(i) > 6.0:
			T.check("WARN", "bus_gain", "bus %s at %+.1f dB: gain belongs in the sound bank, not in the bus" % [AudioServer.get_bus_name(i), AudioServer.get_bus_volume_db(i)])
	var limiter := false
	for j in AudioServer.get_bus_effect_count(0):
		var e := AudioServer.get_bus_effect(0, j)
		if e is AudioEffectHardLimiter:
			limiter = true
			var ceiling := float(spec.get("ceiling_db", -1.3))
			T.check("PASS" if e.ceiling_db <= ceiling + 0.31 else "WARN", "limiter", "Master HardLimiter ceiling %.1f dB (target <= %.1f)" % [e.ceiling_db, ceiling])
			if j != AudioServer.get_bus_effect_count(0) - 1:
				T.check("WARN", "limiter_order", "Master HardLimiter is not the last effect: effects after it can clip again")
		elif e is AudioEffectLimiter:
			T.check("WARN", "limiter_deprecated", "Master uses AudioEffectLimiter (deprecated): replace with AudioEffectHardLimiter (audio bus init --replace-limiter)")
	if not limiter and spec.get("limiter", true):
		T.check("WARN", "limiter", "no AudioEffectHardLimiter on Master: overs clip on the device")
	var duck2: Dictionary = spec.get("duck", {})
	if not duck2.is_empty():
		var bi2 := AudioServer.get_bus_index(String(duck2.get("bus", "Music")))
		var ok := false
		if bi2 >= 0:
			for j in AudioServer.get_bus_effect_count(bi2):
				var e := AudioServer.get_bus_effect(bi2, j)
				if e is AudioEffectCompressor and String(e.sidechain) == String(duck2.get("under", "Voice")):
					ok = true
		T.check("PASS" if ok else "WARN", "ducking", "%s ducks under %s: %s" % [duck2.get("bus", "Music"), duck2.get("under", "Voice"), "compressor sidechain present" if ok else "no sidechain compressor (dialogue will fight the music)"])
	var rep := _bus_report()
	for b in rep:
		var fxn := []
		for e in b.effects:
			fxn.append(e["class"].replace("AudioEffect", ""))
		T.say("BUS", "%s -> %s %+.1f dB%s [%s]" % [b.name, b.send if b.send != "" else "(out)", b.volume_db, " MUTED" if b.mute else "", ", ".join(fxn)])
	if a.has("out"):
		T.save_json(String(a.get("out")), {"layout": layout, "exists": had, "buses": rep, "changes": changes})
	T.say("RESULT", "%s bus %s (%d buses)" % ["FAIL" if bad else "PASS", mode, AudioServer.bus_count])
	quit(2 if bad else 0)
