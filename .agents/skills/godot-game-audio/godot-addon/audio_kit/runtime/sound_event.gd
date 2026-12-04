class_name SoundEvent
extends Resource
## One playable event of a SoundBank: its variations (usually an AudioStreamRandomizer), the bus, the
## level `audio bank` computed from measured loudness, and how many copies may overlap.
## Built by the godot-game-audio CLI from docs/audio/sound-bank.json; edit the spec, not the .tres.

enum Spatial { NONE, AUTO, POS_2D, POS_3D }

@export var id: String = ""
## Variations: an AudioStreamRandomizer (random_pitch is a MULTIPLIER; the inspector shows semitones).
@export var stream: AudioStream
@export var bus: StringName = &"SFX"
## Gain applied at play time (category target minus measured loudness). The file is never re-encoded.
@export_range(-60.0, 24.0, 0.1, "suffix:dB") var volume_db: float = 0.0
## Voices of this event playing at once; the oldest is stopped when a new one starts.
@export_range(1, 64) var max_polyphony: int = 4
## Minimum time between two starts (a burst of identical hits in one frame is noise, not feedback).
@export_range(0.0, 5.0, 0.005, "suffix:s") var cooldown: float = 0.0
@export var spatial: Spatial = Spatial.AUTO
## 3D/2D: distance where the sound is cut (0 = no cut).
@export var max_distance: float = 0.0
## 3D: distance at which the attenuation starts (AudioStreamPlayer3D.unit_size).
@export var unit_size: float = 10.0
@export var category: String = "sfx"
@export var frequent: bool = false
## Documentation for audits: what the CLI measured (LUFS, per the category's measure).
@export var measured_lufs: float = 0.0
@export var variations: int = 1
