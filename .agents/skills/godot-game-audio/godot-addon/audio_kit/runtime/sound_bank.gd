class_name SoundBank
extends Resource
## All sound events of the game plus the music states. Built by `audio bank` into
## res://audio/sound_bank.tres from docs/audio/sound-bank.json; AudioKit loads it lazily.

@export var events: Array[SoundEvent] = []
## Music state -> "res://audio/music/<name>.tres" or "res://...tres#<clip name>" (AudioStreamInteractive clip).
@export var music: Dictionary = {}
## The mix anchor the gains were computed for (documentation).
@export var target_lufs: float = -16.0
@export var generated_by: String = ""

var _index: Dictionary = {}


func find(id: String) -> SoundEvent:
	if _index.size() != events.size():
		_index.clear()
		for e in events:
			if e != null:
				_index[e.id] = e
	return _index.get(id)


func has_event(id: String) -> bool:
	return find(id) != null
