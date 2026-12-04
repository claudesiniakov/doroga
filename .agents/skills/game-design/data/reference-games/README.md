# data/reference-games: measured first sessions of 8 top-grossing games

One JSON per game, named by its Android package. Numbers only: no text, art or code from the games. These are the
references' corridors that `design audit check` / `design audit corridor` (`corridor.*`, scripts/lib/corridor.mjs)
put our `audit/metrics.json` against, and the evidence behind references/ftue-timelines.md, references/writing.md
§8–9 and the measured rules in data/reference-board.json.

| File | Game | Short | Orientation | Evidence |
|---|---|---|---|---|
| com.TornadoBear.WayofKings.json | Path of Kings | PoK | portrait | S, V |
| com.playrix.township.json | Township | TS | landscape | S, L |
| com.playrix.gardenscapes.json | Gardenscapes | GS | landscape | S, L |
| com.ironhidegames.android.kingdomrush.json | Kingdom Rush | KR | landscape | S, L |
| com.run.tower.defense.json | Kingshot | KS | portrait | S, V |
| com.rapidfiregames.backpackbrawl.json | Backpack Brawl | BB | portrait | S, V |
| com.phs.global.json | Last Asylum: Plague | LA | portrait | S, V |
| com.wa.cult.empire.tycoon.idle.game.json | Idle Cult | IC | portrait | S, V |

## Source and method

The research study of 2026-11-13 (`research\apk-study`: per-game static teardowns, live emulator runs, gameplay-video
studies and SYNTHESIS.md §A–§L with the Backpack Brawl video addendum). The method is references/device-study.md.
- `evidence`: `L` live run on an emulator, ru-RU, 30–35 min; `V` phone gameplay video of a true first launch, read
  frame by frame; `S` static data and code of the APK. Where L/V contradicts S, L/V is used.
- Live times include ≈ 9–10 s of agent reaction per decision: they are upper bounds for a human.
- BB's videos start inside the first round: its times carry `_after_recording_start_s` and the launch metrics are
  `null`.
- `null` means no evidence, never zero. A checker skips a `null` reference; it does not count it.

## Units and conventions

- Keys carry their unit: `_s` seconds (from app launch unless the key says otherwise), `_pt` points (px at 1080 px
  on the short side / 2.75), `_pct` percent of the screen width, `_cps` characters per second, `_share` a 0–1 share,
  `_frames` frames at 60 fps; counts are plain integers; flags are 0/1.
- Word counts are Russian words with tags and placeholders stripped.
- Dims are alpha = 1 − (luma during / luma before) on the same far region of the frame.

## Sections

| Section | Keys (all optional) |
|---|---|
| `ftue` | first_game_frame_s, first_game_frame_net_s (net of OS/consent dialogs), first_input_s, first_core_action_s, core_after_first_frame_s, first_reward_s, reward_after_core_s, words_before_first_action, max_words_line_before_action, hud_elements_first_frame, intro_s, first_choice_s (first two-way choice), first_free_choice_s, first_hub_s, tutorial_lets_go_s, first_money_popup_s, ads_offers_first_15min, forced_defeats_first_15min, first_defeat_s, name_or_login_before_action, *_after_recording_start_s (BB) |
| `tutorial` | steps, share_gated, share_with_hand, share_tap_anywhere, dim_world, dim_modal, dim_dialogue, pointer_vs_target (pointer height / target height), tap_cycle_s, drag_loop_s, idle_reprompt_s, line_life_s, global_skip |
| `voice` | teacher_is_character, speakers_first_session, share_lines_with_face, address_vy, role_vocative, partnership_we, typewriter_cps, dialogue_box_width_pct, portrait_width_pct |
| `texts` | instruction_words_median / _p90 / _max, story_words_median / _max, instruction_exclaim_share / _question_share / _ellipsis_share, reason_first, template_share («X, и Y» lines), feeling_share, narrator_lines, latin_names_in_ru |
| `pacing` | blocking_talk_share_first_3min, blocking_talk_share_first_10min, seconds_per_decision, first_timer_over_5min_s |
| `cutscenes` | count_first_30min, intro_s, non_intro_median_s, max_s, skip_from_s |
| `feel` | shake_first_session, hitstop_frames, window_open_s, window_overshoot, press_scale, reward_fly_s, damage_number_life_s |
| `ui` | main_cta_pt, body_cap_pt, x_height_pt, smallest_pt |
| `result` | defeat_cost_s, input_lock_s, scripted_loss_pays_same (BB: the scripted round-6 loss costs nothing and pays the same) |
| `world` | playfield_p5_luma, light_pool_ratio, text_plate_contrast (LA only: the dark-game rules L2, L4, L8) |

`texts.template_share`, `feeling_share` and `narrator_lines` were computed with `design copy`'s detectors on each
game's first-session lines (evals/copy-calibration), so our numbers from the same command are comparable.

## How they are used

- `design audit corridor` / `design audit check`: each corridor metric's limit comes from the SYNTHESIS rule id; the
  references' range, median and how many sit inside the limit (k/n) are computed from these files at run time.
  Adding a ninth game file updates every k/n without code changes.
- Our `audit/metrics.json` uses the same sections and keys (references/device-study.md §7).

## Adding or correcting a game

Measure it the same way (device-study.md), write numbers only, set `evidence`, `measured` (date) and a `$doc` that
names the source; keep `null` where you did not measure. Re-run `node evals/fixtures/run.mjs` — the corridor fixtures
must still pass, and say in the changelog which k/n moved.
