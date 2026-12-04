class_name JuiceConfig
extends Resource
## Project-wide tuning for juice_kit. `fx profile apply` writes res://vfx/juice_config.tres from
## docs/art/vfx-profile.json; without that file these defaults are used. Edit the profile, not the .tres.

const PATH := "res://vfx/juice_config.tres"

@export_group("Shake (trauma model, Eiserloh GDC 2016)")
## 2D: offset in pixels at trauma 1, for a 720 px tall view (scaled with the view height).
@export var shake_max_offset_px := 18.0
## 3D: yaw/pitch in degrees at trauma 1 (rotational shake: depth-independent, never clips into walls).
@export var shake_max_angle_deg := 2.5
## Both: roll in degrees at trauma 1.
@export var shake_max_roll_deg := 3.0
## 3D: optional translation (Camera3D h/v offset) in metres at trauma 1. 0 = rotation only.
@export var shake_max_offset_m := 0.0
## Noise speed: how many noise "bumps" per second. 12-20 reads as a hit; 4-8 as rumble.
@export var shake_frequency := 16.0
## Trauma lost per second (linear decay). 1.5 means a full-trauma shake lasts ~0.67 s.
@export var shake_decay := 1.5
## shake = trauma ^ exponent (2 = Eiserloh's square; 3 = punchier, less low-level wobble).
@export var shake_exponent := 2.0

@export_group("Hitstop / time")
## Engine.time_scale while a hitstop is active (0.05 freezes visibly but keeps delta > 0 for game code).
@export var hitstop_time_scale := 0.05
## Hard cap for one hitstop, milliseconds.
@export var hitstop_max_ms := 250.0

@export_group("Flash")
## Most flash starts per target (and for the full screen) in any rolling second (WCAG 2.3.1: <= 3).
@export var flash_max_per_s := 3
## Fraction of a hit flash spent at full strength before fading. 0.1 of 0.35 s = one white frame at 30 fps, then a
## fade (PoK: 1 full-white frame + 0.42 s fade; 0.3.0, was 0.35).
@export var flash_hold := 0.1
## Max alpha of a full-screen flash before flash_scale (photosensitivity: keep the luminance jump small).
@export var screen_flash_max_alpha := 0.6

@export_group("Presets (from 8 profitable games, references/feel-budget.md §1a; hitstop in 60 FPS frames)")
## name -> {"trauma", "hitstop_frames", "flash", "flash_duration", "knockback_px" (2D, 720 px view), "knockback_m" (3D)}.
## 0.3.0: routine hits (light, medium) have NO shake and NO hitstop (0 in 8/8 first sessions); feedback is a white
## flash on the target + a small knockback. heavy = rare big events: a shake that ends within 0.5 s (0.6 / decay 1.5
## = 0.4 s) and 4 frames of hitstop (2 frames at a 30 fps cap). Was light 0.2/3, medium 0.4/6, heavy 0.7/11.
@export var presets := {
	"light": {"trauma": 0.0, "hitstop_frames": 0, "flash": true, "flash_duration": 0.3, "knockback_px": 12.0, "knockback_m": 0.1},
	"medium": {"trauma": 0.0, "hitstop_frames": 0, "flash": true, "flash_duration": 0.35, "knockback_px": 18.0, "knockback_m": 0.15},
	"heavy": {"trauma": 0.6, "hitstop_frames": 4, "flash": true, "flash_duration": 0.4, "knockback_px": 28.0, "knockback_m": 0.25},
}

@export_group("Accessibility defaults (players override them in user://juice_settings.cfg)")
@export_range(0.0, 1.0) var default_shake_scale := 1.0
@export_range(0.0, 1.0) var default_flash_scale := 1.0
@export var default_reduce_motion := false

@export_group("Effects")
## Where `fx make` puts effects; Juice.spawn("name", at) looks here.
@export var effects_dir := "res://vfx"
## Pooled instances kept per effect scene (0 = no pooling, always instantiate + free).
@export var pool_size := 8
## Damage numbers: colours per kind.
@export var number_colors := {
	"normal": Color(1.0, 0.97, 0.88), "crit": Color(1.0, 0.62, 0.15), "heal": Color(0.45, 1.0, 0.55),
	"player": Color(1.0, 0.35, 0.3), "xp": Color(0.6, 0.8, 1.0),
}
@export var number_font_size := 40
@export var number_rise := 0.9
@export var number_duration := 0.75

static var _cached: JuiceConfig = null


## The project config (cached). Falls back to defaults when res://vfx/juice_config.tres is missing.
static func get_config() -> JuiceConfig:
	if _cached == null:
		if ResourceLoader.exists(PATH):
			_cached = load(PATH) as JuiceConfig
		if _cached == null:
			_cached = JuiceConfig.new()
	return _cached


static func reload() -> void:
	_cached = null
