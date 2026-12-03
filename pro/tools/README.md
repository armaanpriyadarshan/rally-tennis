# Tools

Not part of the game; excluded from deploys. The Python scripts take their input and output paths as arguments; read the top of each.

## Playing and measuring the game
- `classicbot.mjs` — a stand-in for a person on the classic controls (Space and arrows), headless, against the computer:
  `node tools/classicbot.mjs points=600 diff=2 sig=0.01 late=-0.08 p0=Sinner p1=Djokovic seed=1 bal=1 mind=1`.
  `sig=0.01 late=-0.08` times like him (nearly every ball Perfect); `bal=1` prints serve, return and point-ending shares;
  one seed reruns identically. `missbot.mjs` is the same with a breakdown of every miss.
- `harness.mjs`, `harness-players.mjs` — two computer players headless (tour average, or real profiles at real venues),
  printed against Match Charting Project targets. `highballs.mjs` — what players do with a high ball.

## Driving the page
- `shot.mjs` — headless Chromium over the DevTools protocol: `node tools/shot.mjs <url> out.png [--steps file.mjs] [--seed N]`.
  `--seed` seeds the page's Math.random from the start, for runs that must repeat exactly. `ff.mjs` — the same for Firefox.
- `steps_determinism.mjs` — a fingerprint of a seeded match: proves a change changed nothing it should not.
- `steps_film.mjs`, `steps_runfilm.mjs`, `steps_manfilm.mjs` — film strokes, runs, or a person's movement in a real match.
- `steps_frameprof.mjs`, `steps_fpsfree.mjs`, `steps_gpucost.mjs`, `steps_autoscale.mjs` — speed.
- `steps_bakeportraits.mjs` — bakes every player's menu portrait into `assets/portraits` and `js/portraitfiles.js`.
- `audio_capture.mjs`, `audio_check.py` — record the sound the page really produces and measure it against what the game asked for.

## Animation audit
- `steps_audit.mjs` — a whole human-v-computer match audited per player (arms through the trunk, sliding feet, legs through each
  other); `audit_summary.py`, `audit_cmp.py`, `sgdiff.py` read its logs; `roster_audit.sh` runs it over the roster.
- `steps_labclips.mjs` — every tracked clip of a player checked in the pose lab; `scan.sh`, `scan_new.sh`, `scan_summary.py` run it.

## Building the game's data
- `track.py`, `player_motion.py`, `fuse_game.py`, `racket_ovr.py`, `strokes.py` — each player's own strokes from footage
  (`js/playermotion.js`, `js/playeralts.js`, `js/strokedata.js`).
- `mocap_clips.py`, `gait.py`, `gait_run.py`, `walk_find.py`, `walk_footage.py`, `walk_into_loco.py` — movement clips
  (`js/locodata.js`) and the footwork numbers.
- `gen_players.py`, `add_players.py`, `gen_tour.py`, `event_wl.py` — `js/playerdata.js`, `js/tourdata.js`, `js/eventrecords.js`.
- `body_shapes.py`, `body_measured.py`, `face_bake.py`, `face_shape.py`, `unneck.py` — bodies and faces.
- `rb_export.py` (Blender), `rb_textures.py`, `rb_head.py` — Rocketbox avatars into `assets/people`.
- `sky_analyze.py`, `surface_textures.py` — skies and court surfaces.
