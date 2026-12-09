#!/usr/bin/env bash
set -euo pipefail

if [[ -n "${EMSDK_ROOT:-}" && -f "$EMSDK_ROOT/emsdk_env.sh" ]]; then
  source "$EMSDK_ROOT/emsdk_env.sh" >/dev/null 2>&1
elif [[ -f "$HOME/emsdk/emsdk_env.sh" ]]; then
  source "$HOME/emsdk/emsdk_env.sh" >/dev/null 2>&1
elif ! command -v em++ >/dev/null 2>&1; then
  echo "Emscripten was not found. Set EMSDK_ROOT or add em++ to PATH." >&2
  exit 1
fi
mkdir -p src/wasm

em++ cpp/shield_kernel.cpp \
  -std=c++20 \
  -O3 \
  -flto \
  -Wall \
  -Werror \
  -Wno-version-check \
  -sSTRICT \
  -sWASM_BIGINT=1 \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sSINGLE_FILE=1 \
  -sENVIRONMENT=web \
  -sEXPORTED_FUNCTIONS='["_init_kernel","_set_environment","_set_environment_ex","_set_wind","_start_piloting","_set_pilot_input","_stop_piloting","_set_selected_track","_set_node_health","_set_node_state","_set_node_instance","_spawn_truth_target","_spawn_truth_target_ex","_remove_truth_target","_destroy_truth_target","_launch_interceptor","_fire_ciws_burst","_activate_dazzle","_step_simulation","_step_sensors_and_truth","_run_mcts_plan","_run_shadow_whatif","_get_terrain_height","_is_los_occluded","_check_ciws_backstop","_compute_apn_command","_compute_blast_damage","_clear_events","_get_event_count","_get_obs_ptr","_get_pred_ptr","_get_particles_ptr","_get_conformal_ptr","_get_mcts_ptr","_get_shadow_ptr","_get_interceptor_ptr","_get_truth_ptr","_get_battery_forecast_ptr","_get_node_ptr","_get_house_ptr","_get_event_ptr","_get_guidance_ptr"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' \
  -o src/wasm/shield_kernel.js

# Strip unused Emscripten asset-URL fallback so Next.js Turbopack bundles single-file Wasm with zero warnings
node -e "const fs=require('fs'); const p='src/wasm/shield_kernel.js'; fs.writeFileSync(p, fs.readFileSync(p,'utf8').replace('new URL(\".\",_scriptName).href','\"\"'));"

ls -lh src/wasm/shield_kernel.js
