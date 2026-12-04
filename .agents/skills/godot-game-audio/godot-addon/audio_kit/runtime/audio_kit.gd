class_name AudioKit
extends Node
## Plays SoundBank events and adaptive music. Static API, no autoload needed: the first call adds a
## helper node "AudioKitRuntime" under the SceneTree root (deferred; calls made before it is ready are
## queued and played on the next frame).
##
##   AudioKit.play("coin")                          # non-positional (UI, player feedback)
##   AudioKit.play("hit", enemy.global_position)    # Vector2 / Vector3 / Node2D / Node3D -> positional
##   AudioKit.music("combat")                       # state from bank.music: switch clip or crossfade
##   AudioKit.music("menu", 2.0)                    # 2 s crossfade to another stream
##   AudioKit.stop_music(1.5)
##   AudioKit.set_bus_volume(&"Music", 0.6)         # linear 0..1, saved in user://settings.cfg
##
## Other skills detect it with ProjectSettings.get_global_class_list() (class "AudioKit") and call the
## same static functions. Do not register an autoload named "AudioKit": it would clash with this class.

const BANK_SETTING := "audio_kit/sound_bank"
const DEFAULT_BANK := "res://audio/sound_bank.tres"
const SETTINGS_PATH := "user://settings.cfg"
const MAX_VOICES := 32
const SILENT_DB := -80.0

static var _inst: AudioKit = null

var bank: SoundBank
var _queue: Array = []
var _pool: Array[Node] = []
var _active: Dictionary = {}
var _last_play: Dictionary = {}
var _warned: Dictionary = {}
var _music_players: Array[AudioStreamPlayer] = []
var _music_current: AudioStreamPlayer = null
var _music_path := ""
var _music_state := ""
var _tweens: Dictionary = {}
var _focus_muted := false
## Music streams by path, kept loaded (0.1.1): the first music() loaded the .tres/.ogg on the main thread - 10 ms on a
## laptop, a visible hitch on a phone (Wanderer: arriving in town). _ready requests every bank music in a thread.
var _music_streams := {}


# ------------------------------------------------------------------ static API (cross-skill contract)

## The runtime node (created on first use).
static func instance() -> AudioKit:
	if is_instance_valid(_inst):
		return _inst
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.root == null:
		return null
	var existing := tree.root.get_node_or_null("AudioKitRuntime")
	if existing is AudioKit:
		_inst = existing
		return _inst
	_inst = AudioKit.new()
	_inst.name = "AudioKitRuntime"
	tree.root.add_child.call_deferred(_inst)
	return _inst


## Play a SoundBank event. `at`: null (non-positional), Vector2/Node2D (2D) or Vector3/Node3D (3D).
static func play(id: String, at: Variant = null) -> void:
	var k := instance()
	if k == null:
		return
	if not k.is_node_ready():
		k._queue.append(["play", id, at])
		return
	k._play(id, at)


## Switch the music to a state of bank.music (an AudioStreamInteractive clip switches with the
## transition rules of the resource; another stream crossfades over `fade` seconds).
static func music(state: String, fade: float = 1.0) -> void:
	var k := instance()
	if k == null:
		return
	if not k.is_node_ready():
		k._queue.append(["music", state, fade])
		return
	k._music(state, fade)


static func stop_music(fade: float = 1.0) -> void:
	var k := instance()
	if k == null:
		return
	if not k.is_node_ready():
		k._queue.append(["stop", fade])
		return
	k._stop_music(fade)


static func has_event(id: String) -> bool:
	var k := instance()
	return k != null and k._get_bank().has_event(id)


static func current_music_state() -> String:
	return _inst._music_state if is_instance_valid(_inst) else ""


## Linear volume 0..1 for a bus (the settings menu); persisted in user://settings.cfg [audio].
static func set_bus_volume(bus: StringName, linear: float, save := true) -> void:
	var idx := AudioServer.get_bus_index(bus)
	if idx < 0:
		push_warning("AudioKit: no bus '%s'" % bus)
		return
	linear = clampf(linear, 0.0, 1.0)
	AudioServer.set_bus_volume_db(idx, linear_to_db(maxf(linear, 0.0001)))
	if idx != 0:
		AudioServer.set_bus_mute(idx, linear <= 0.0)
	if save:
		var cf := ConfigFile.new()
		cf.load(SETTINGS_PATH)
		cf.set_value("audio", String(bus), linear)
		cf.save(SETTINGS_PATH)


static func get_bus_volume(bus: StringName) -> float:
	var idx := AudioServer.get_bus_index(bus)
	return db_to_linear(AudioServer.get_bus_volume_db(idx)) if idx >= 0 else 0.0


# ------------------------------------------------------------------ node

func _init() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS


func _ready() -> void:
	_get_bank()
	_load_settings()
	_prefetch_music()
	for n in ["MusicA", "MusicB"]:
		var p := AudioStreamPlayer.new()
		p.name = n
		p.bus = _bus_or_master(&"Music")
		add_child(p)
		_music_players.append(p)
	var q := _queue.duplicate()
	_queue.clear()
	for item in q:
		match item[0]:
			"play":
				_play(item[1], item[2])
			"music":
				_music(item[1], item[2])
			"stop":
				_stop_music(item[1])


## Every music of the bank starts loading in a thread: music() then never reads the disk mid-game.
func _prefetch_music() -> void:
	# a tool script (bus check, mix) runs AudioKit without the game: no music to play, and its headless context
	# fails to parse some music resources (Wanderer game_music.tres) - prefetching there broke bus check
	var loop := Engine.get_main_loop()
	if loop != null and loop.get_script() != null:
		return
	for target in _get_bank().music.values():
		var path := String(target).get_slice("#", 0)
		if path != "" and not _music_streams.has(path) and ResourceLoader.exists(path):
			ResourceLoader.load_threaded_request(path)


func _music_stream(path: String) -> AudioStream:
	if _music_streams.has(path):
		return _music_streams[path]
	var status := ResourceLoader.load_threaded_get_status(path)
	var requested := status == ResourceLoader.THREAD_LOAD_LOADED or status == ResourceLoader.THREAD_LOAD_IN_PROGRESS
	var stream := (ResourceLoader.load_threaded_get(path) if requested else load(path)) as AudioStream
	if stream:
		_music_streams[path] = stream
	return stream


func _get_bank() -> SoundBank:
	if bank != null:
		return bank
	var path: String = ProjectSettings.get_setting(BANK_SETTING, DEFAULT_BANK)
	if ResourceLoader.exists(path):
		bank = load(path) as SoundBank
	if bank == null:
		push_warning("AudioKit: no SoundBank at %s (build it with: audio bank)" % path)
		bank = SoundBank.new()
	return bank


func _warn_once(key: String, msg: String) -> void:
	if not _warned.has(key):
		_warned[key] = true
		push_warning(msg)


func _bus_or_master(bus: StringName) -> StringName:
	if AudioServer.get_bus_index(bus) >= 0:
		return bus
	_warn_once("bus:" + bus, "AudioKit: bus '%s' missing, using Master (run: audio bus init)" % bus)
	return &"Master"


# ------------------------------------------------------------------ sound events

func _play(id: String, at: Variant) -> void:
	var ev := _get_bank().find(id)
	if ev == null or ev.stream == null:
		_warn_once("ev:" + id, "AudioKit: unknown sound event '%s'" % id)
		return
	var now := Time.get_ticks_msec()
	if ev.cooldown > 0.0 and now - int(_last_play.get(id, -1000000)) < int(ev.cooldown * 1000.0):
		return
	_last_play[id] = now
	var voices: Array = (_active.get(id, []) as Array).filter(func(p) -> bool: return is_instance_valid(p) and p.get("playing") and p.get_meta("event", "") == id)
	while voices.size() >= maxi(1, ev.max_polyphony):
		var oldest: Node = voices.pop_front()
		oldest.call("stop")
	var kind := _kind_for(ev, at)
	var p := _take_player(kind)
	if p == null:
		return
	p.set("stream", ev.stream)
	p.set("bus", _bus_or_master(ev.bus))
	p.set("volume_db", ev.volume_db)
	if kind == 2:
		var p2 := p as AudioStreamPlayer2D
		p2.global_position = (at as Node2D).global_position if at is Node2D else Vector2(at)
		p2.max_distance = ev.max_distance if ev.max_distance > 0.0 else 2000.0
	elif kind == 3:
		var p3 := p as AudioStreamPlayer3D
		p3.global_position = (at as Node3D).global_position if at is Node3D else Vector3(at)
		p3.unit_size = ev.unit_size
		p3.max_distance = ev.max_distance
	p.set_meta("event", id)
	p.set_meta("started", now)
	p.call("play")
	voices.append(p)
	_active[id] = voices


func _kind_for(ev: SoundEvent, at: Variant) -> int:
	if at == null or ev.spatial == SoundEvent.Spatial.NONE:
		return 0
	if ev.spatial == SoundEvent.Spatial.POS_3D or at is Vector3 or at is Node3D:
		return 3
	if ev.spatial == SoundEvent.Spatial.POS_2D or at is Vector2 or at is Node2D:
		return 2
	return 0


func _kind_of(p: Node) -> int:
	return 3 if p is AudioStreamPlayer3D else 2 if p is AudioStreamPlayer2D else 0


func _take_player(kind: int) -> Node:
	var oldest: Node = null
	for p in _pool:
		if _kind_of(p) != kind:
			continue
		if not p.get("playing"):
			return p
		if oldest == null or int(p.get_meta("started", 0)) < int(oldest.get_meta("started", 0)):
			oldest = p
	if _pool.size() < MAX_VOICES:
		var np: Node = AudioStreamPlayer3D.new() if kind == 3 else AudioStreamPlayer2D.new() if kind == 2 else AudioStreamPlayer.new()
		np.name = "Voice%d" % _pool.size()
		add_child(np)
		_pool.append(np)
		return np
	if oldest != null:
		oldest.call("stop")
		return oldest
	# pool full of other kinds: recycle the oldest player of any kind
	var any: Node = _pool[0]
	for p in _pool:
		if int(p.get_meta("started", 0)) < int(any.get_meta("started", 0)):
			any = p
	_pool.erase(any)
	any.queue_free()
	var rp: Node = AudioStreamPlayer3D.new() if kind == 3 else AudioStreamPlayer2D.new() if kind == 2 else AudioStreamPlayer.new()
	add_child(rp)
	_pool.append(rp)
	return rp


# ------------------------------------------------------------------ music

func _music(state: String, fade: float) -> void:
	var target := String(_get_bank().music.get(state, ""))
	if target == "" and state.begins_with("res://"):
		target = state
	if target == "":
		_warn_once("music:" + state, "AudioKit: unknown music state '%s' (bank.music has %s)" % [state, bank.music.keys()])
		return
	var path := target.get_slice("#", 0)
	var clip := target.get_slice("#", 1) if "#" in target else ""
	if path == _music_path and _music_current != null and _music_current.playing:
		_music_state = state
		if clip != "":
			var pb := _music_current.get_stream_playback()
			if pb is AudioStreamPlaybackInteractive:
				(pb as AudioStreamPlaybackInteractive).switch_to_clip_by_name(StringName(clip))
		return
	var stream := _music_stream(path)
	if stream == null:
		_warn_once("music-load:" + path, "AudioKit: cannot load music %s" % path)
		return
	if clip != "" and stream is AudioStreamInteractive:
		var ai := stream as AudioStreamInteractive
		for i in ai.clip_count:
			if String(ai.get_clip_name(i)) == clip:
				ai.initial_clip = i
	var old := _music_current
	var next := _music_players[1] if old == _music_players[0] else _music_players[0]
	_kill_tween(next)
	next.stream = stream
	next.bus = _bus_or_master(&"Music")
	var crossfade := fade > 0.0
	next.volume_linear = 0.0 if crossfade else 1.0
	next.play()
	if crossfade:
		_fade(next, 1.0, fade, false)
	if old != null and old.playing:
		if crossfade:
			_fade(old, 0.0, fade, true)
		else:
			old.stop()
	_music_current = next
	_music_path = path
	_music_state = state


func _stop_music(fade: float) -> void:
	if _music_current == null:
		return
	if fade > 0.0 and _music_current.playing:
		_fade(_music_current, 0.0, fade, true)
	else:
		_music_current.stop()
	_music_current = null
	_music_path = ""
	_music_state = ""


func _fade(p: AudioStreamPlayer, to: float, seconds: float, stop_after: bool) -> void:
	_kill_tween(p)
	var tw := create_tween()
	tw.set_pause_mode(Tween.TWEEN_PAUSE_PROCESS)
	tw.tween_property(p, "volume_linear", to, seconds)
	if stop_after:
		tw.tween_callback(p.stop)
	_tweens[p] = tw


func _kill_tween(p: AudioStreamPlayer) -> void:
	var tw: Tween = _tweens.get(p)
	if tw != null and tw.is_valid():
		tw.kill()
	_tweens.erase(p)


## Vertical layering: volume of one layer of the current AudioStreamSynchronized (or of the
## synchronized clip of the current AudioStreamInteractive state).
static func set_music_layer(layer: int, volume_db: float) -> void:
	if not is_instance_valid(_inst) or _inst._music_current == null:
		return
	var s := _inst._music_current.stream
	if s is AudioStreamInteractive:
		var ai := s as AudioStreamInteractive
		var pb := _inst._music_current.get_stream_playback() as AudioStreamPlaybackInteractive
		if pb != null:
			s = ai.get_clip_stream(pb.get_current_clip_index())
	if s is AudioStreamSynchronized and layer >= 0 and layer < (s as AudioStreamSynchronized).stream_count:
		(s as AudioStreamSynchronized).set_sync_stream_volume(layer, volume_db)


# ------------------------------------------------------------------ settings and focus

func _load_settings() -> void:
	var cf := ConfigFile.new()
	if cf.load(SETTINGS_PATH) != OK or not cf.has_section("audio"):
		return
	for key in cf.get_section_keys("audio"):
		var idx := AudioServer.get_bus_index(key)
		if idx >= 0:
			var v := clampf(float(cf.get_value("audio", key, 1.0)), 0.0, 1.0)
			AudioServer.set_bus_volume_db(idx, linear_to_db(maxf(v, 0.0001)))
			if idx != 0:
				AudioServer.set_bus_mute(idx, v <= 0.0)


func _notification(what: int) -> void:
	match what:
		NOTIFICATION_APPLICATION_FOCUS_OUT:
			if ProjectSettings.get_setting("audio_kit/mute_on_focus_loss", OS.has_feature("mobile")):
				_set_focus_mute(true)
		NOTIFICATION_APPLICATION_FOCUS_IN, NOTIFICATION_APPLICATION_RESUMED:
			_set_focus_mute(false)
		NOTIFICATION_APPLICATION_PAUSED:
			_set_focus_mute(true)


func _set_focus_mute(on: bool) -> void:
	if on == _focus_muted:
		return
	if on and AudioServer.is_bus_mute(0):
		return  # muted by someone else: leave it alone
	_focus_muted = on
	AudioServer.set_bus_mute(0, on)
