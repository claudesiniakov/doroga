class_name AudioKitTool
extends RefCounted
## Shared helpers for the command-line tools in addons/audio_kit/tools (run with `godot --script`).
## Output protocol: every line the CLI should show starts with "AUDIO", and each tool ends with
## exactly one "AUDIO RESULT PASS|WARN|FAIL ..." line.


## Parse OS.get_cmdline_user_args() into {"_": [positional], "flag": value|true}.
static func args() -> Dictionary:
	var out := {"_": []}
	var a := OS.get_cmdline_user_args()
	var i := 0
	while i < a.size():
		var s: String = a[i]
		if s.begins_with("--"):
			var k := s.substr(2)
			var v: Variant = true
			if "=" in k:
				v = k.get_slice("=", 1)
				k = k.get_slice("=", 0)
			elif i + 1 < a.size() and not String(a[i + 1]).begins_with("--"):
				v = a[i + 1]
				i += 1
			out[k] = v
		else:
			out["_"].append(s)
		i += 1
	return out


static func say(kind: String, msg: String) -> void:
	print("AUDIO %s %s" % [kind, msg])


static func check(level: String, id: String, msg: String) -> void:
	print("AUDIO CHECK %s %s: %s" % [level.rpad(4), id, msg])


static func save_json(path: String, data: Variant) -> void:
	var dir := path.get_base_dir()
	if dir.begins_with("res://") or dir.begins_with("user://"):
		dir = ProjectSettings.globalize_path(dir)
	DirAccess.make_dir_recursive_absolute(dir)
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		print("AUDIO ERROR cannot write %s (%s)" % [path, error_string(FileAccess.get_open_error())])
		return
	f.store_string(JSON.stringify(data, "  ", false))


static func load_json(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	return JSON.parse_string(FileAccess.get_file_as_string(path))


## Float32 stereo WAV from interleaved bytes (PackedVector2Array.to_byte_array()).
static func write_wav_f32(path: String, data: PackedByteArray, rate: int) -> void:
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_buffer("RIFF".to_ascii_buffer())
	f.store_32(36 + data.size())
	f.store_buffer("WAVEfmt ".to_ascii_buffer())
	f.store_32(16)
	f.store_16(3)
	f.store_16(2)
	f.store_32(rate)
	f.store_32(rate * 8)
	f.store_16(8)
	f.store_16(32)
	f.store_buffer("data".to_ascii_buffer())
	f.store_32(data.size())
	f.store_buffer(data)
	f.close()


## Bus layout of the project applied to the AudioServer (in --script runs it may not be loaded yet).
static func apply_bus_layout(path: String) -> bool:
	if path == "" or not ResourceLoader.exists(path):
		return false
	var layout := load(path) as AudioBusLayout
	if layout == null:
		return false
	AudioServer.set_bus_layout(layout)
	return true


## Every AudioStreamPlayer / 2D / 3D under a node.
static func players(root: Node) -> Array[Node]:
	var out: Array[Node] = []
	for cls in ["AudioStreamPlayer", "AudioStreamPlayer2D", "AudioStreamPlayer3D"]:
		out.append_array(root.find_children("*", cls, true, false))
	return out


static func stream_info(s: AudioStream) -> Dictionary:
	var d := {"class": s.get_class() if s else "null"}
	if s == null:
		return d
	d["path"] = s.resource_path
	d["length"] = s.get_length()
	if s is AudioStreamWAV:
		d["format"] = s.format
		d["loop_mode"] = s.loop_mode
		d["stereo"] = s.stereo
		d["mix_rate"] = s.mix_rate
		d["loop"] = s.loop_mode != AudioStreamWAV.LOOP_DISABLED
	elif s is AudioStreamOggVorbis or s is AudioStreamMP3:
		d["loop"] = s.get("loop")
		d["loop_offset"] = s.get("loop_offset")
		d["bpm"] = s.get("bpm")
		d["beat_count"] = s.get("beat_count")
		d["bar_beats"] = s.get("bar_beats")
	elif s is AudioStreamRandomizer:
		d["streams"] = []
		for i in s.streams_count:
			d["streams"].append(stream_info(s.get_stream(i)))
		d["random_pitch"] = s.random_pitch
		d["random_volume_offset_db"] = s.random_volume_offset_db
		d["playback_mode"] = s.playback_mode
	elif s is AudioStreamSynchronized:
		d["streams"] = []
		for i in s.stream_count:
			var sd := stream_info(s.get_sync_stream(i))
			sd["volume_db"] = s.get_sync_stream_volume(i)
			d["streams"].append(sd)
	elif s is AudioStreamPlaylist:
		d["streams"] = []
		d["loop"] = s.loop
		d["shuffle"] = s.shuffle
		d["fade_time"] = s.fade_time
		for i in s.stream_count:
			d["streams"].append(stream_info(s.get_list_stream(i)))
	elif s is AudioStreamInteractive:
		d["clips"] = []
		for i in s.clip_count:
			var cd := stream_info(s.get_clip_stream(i))
			cd["name"] = String(s.get_clip_name(i))
			cd["auto_advance"] = s.get_clip_auto_advance(i)
			d["clips"].append(cd)
		d["initial_clip"] = s.initial_clip
		d["transitions"] = s.get_transition_list().size() / 2
	return d


static func r2(v: float) -> float:
	return snappedf(v, 0.01)
