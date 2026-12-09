# Dispatch Assignment: Survey Explorer 2 (WebGL2/Three.js Scene, Wasm Physics, Simulation & Timeline)

- **Role**: Survey Explorer 2 (`teamwork_preview_explorer`)
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_survey_2`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Target Codebase**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`

## Objective
Read `ORIGINAL_REQUEST.md` in full. Survey the 3D scene (`TacticalArena`, shaders, terrain/viewshed, particles, markers, camera), C++ Wasm kernel (`wasm/`, `shield_wasm` or similar), EKF/TEWA/MCTS/Bayesian/CUSUM simulation logic, effector firing logic, and audio/telemetry systems in `dashboard/` to map:
1. Exact file paths, exported functions/classes, data structures, and simulation tick architecture.
2. How Three.js renderer, camera, raycasting/selection, trails, belief clouds, radar shadows, and shaders currently work, and what changes are needed for:
   - Single WebGL2 renderer with `setScissor()` PiP targeting pod (`320×180`)
   - MIL-STD-2525D markers & non-color encodings
   - Bidirectional `−60s … +15s` simulation history ring-buffer + predictive/What-If rollouts
   - Amber hatched viewshed radar-shadow polygons, 30s trails, 55% blue belief clouds, dashed predicted paths + MCTS branches, zoom/density decluttering, 400ms camera fly-to, WebGL context-loss recovery, and 60fps performance degradation ladder (`2048 -> 1024 -> 512 -> ghost -> 15fps PiP`).
3. Constraints to preserve all C++ Wasm physics, EKF, and TEWA contracts.

## Output Requirements
- Maintain `progress.md` in your working directory with `Last visited: <UTC timestamp>`.
- Write `handoff.md` in your working directory with complete file paths, symbol names, interface contracts, and technical gap analysis for 3D/Simulation/Wasm/Timeline/Performance.
- Send a concise summary message with the path to `handoff.md` via `send_message` to `4e011f96-6fcb-4377-938f-63b4e4409389`.
