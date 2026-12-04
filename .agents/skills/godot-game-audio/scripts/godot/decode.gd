extends SceneTree
## Decodes audio files with Godot's own decoders (Ogg Vorbis, MP3, WAV incl. QOA/ADPCM) into 32-bit
## float stereo WAV files the Node CLI can measure. Godot 4.4+: AudioStream.instantiate_playback() ->
## start() -> mix_audio(rate_scale, frames). Output is at AudioServer.get_mix_rate() (resampled).
##
## godot --headless --path <worker> --script res://decode.gd -- --files "a.ogg|b.mp3" --out <dir>
##        [--max-seconds 900] [--loop --loop-offset 0.5 --render-seconds 12]
## Prints AUDIO lines; writes <out>/decode_report.json.

var _report: Array = []


func _args() -> Dictionary:
	var out := {"_": []}
	var a := OS.get_cmdline_user_args()
	var i := 0
	while i < a.size():
		var s: String = a[i]
		if s.begins_with("--"):
			var k := s.substr(2)
			var v: Variant = true
			if i + 1 < a.size() and not String(a[i + 1]).begins_with("--"):
				v = a[i + 1]
				i += 1
			out[k] = v
		else:
			out["_"].append(s)
		i += 1
	return out


func _load(path: String) -> AudioStream:
	var ext := path.get_extension().to_lower()
	if path.begins_with("res://"):
		return load(path) as AudioStream
	match ext:
		"ogg":
			return AudioStreamOggVorbis.load_from_file(path)
		"mp3":
			return AudioStreamMP3.load_from_file(path)
		"wav":
			return AudioStreamWAV.load_from_file(path)
	return null


func _write_wav(path: String, data: PackedByteArray, rate: int) -> void:
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_buffer("RIFF".to_ascii_buffer())
	f.store_32(36 + data.size())
	f.store_buffer("WAVEfmt ".to_ascii_buffer())
	f.store_32(16)
	f.store_16(3)  # IEEE float
	f.store_16(2)
	f.store_32(rate)
	f.store_32(rate * 8)
	f.store_16(8)
	f.store_16(32)
	f.store_buffer("data".to_ascii_buffer())
	f.store_32(data.size())
	f.store_buffer(data)
	f.close()


func _initialize() -> void:
	var args := _args()
	var files := String(args.get("files", "")).split("|", false)
	var out_dir := String(args.get("out", ""))
	var max_s := float(args.get("max-seconds", "900"))
	var rate := int(AudioServer.get_mix_rate())
	DirAccess.make_dir_recursive_absolute(out_dir)
	var bad := 0
	for i in files.size():
		var path: String = files[i]
		var entry := {"path": path, "ok": false}
		var s := _load(path)
		if s == null:
			entry["error"] = "cannot load (format?)"
			bad += 1
			_report.append(entry)
			print("AUDIO DECODE FAIL %s cannot load" % path)
			continue
		entry["class"] = s.get_class()
		entry["length"] = s.get_length()
		if s is AudioStreamOggVorbis or s is AudioStreamMP3:
			entry["bpm"] = s.get("bpm")
			entry["beat_count"] = s.get("beat_count")
			entry["bar_beats"] = s.get("bar_beats")
			if args.has("loop") and not path.begins_with("res://"):
				s.set("loop", true)
				s.set("loop_offset", float(args.get("loop-offset", "0")))
		if s is AudioStreamWAV:
			entry["source_rate"] = s.mix_rate
			entry["stereo"] = s.stereo
			entry["format"] = s.format
		# a looping stream never ends: without --render-seconds, stop at its length
		var secs := float(args.get("render-seconds", str(s.get_length() if s.get_length() > 0.0 else max_s)))
		var limit := int(minf(secs, max_s) * rate) + (0 if args.has("render-seconds") else 1)
		var pb := s.instantiate_playback()
		pb.start(0.0)
		var data := PackedByteArray()
		var frames := 0
		var guard := 0
		while frames < limit and guard < 1000000:
			guard += 1
			var want := mini(8192, limit - frames)
			var buf: PackedVector2Array = pb.mix_audio(1.0, want)
			if buf.size() == 0:
				break
			data.append_array(buf.to_byte_array())  # Vector2 = two float32: interleaved stereo
			frames += buf.size()
			if not pb.is_playing():
				break
		var out := out_dir.path_join("%03d.f32.wav" % i)
		_write_wav(out, data, rate)
		entry["ok"] = frames > 0
		entry["frames"] = frames
		entry["rate"] = rate
		entry["out"] = out
		if frames == 0:
			bad += 1
			entry["error"] = "decoded 0 frames"
		_report.append(entry)
		print("AUDIO DECODE %s %s %d frames @%d Hz (%s)" % ["ok" if frames > 0 else "FAIL", path.get_file(), frames, rate, entry["class"]])
	var f := FileAccess.open(out_dir.path_join("decode_report.json"), FileAccess.WRITE)
	f.store_string(JSON.stringify({"rate": rate, "files": _report}, "  "))
	f.close()
	print("AUDIO RESULT %s decoded %d/%d" % ["PASS" if bad == 0 else "FAIL", files.size() - bad, files.size()])
	quit(0 if bad == 0 else 2)
