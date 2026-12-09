# Survey Explorer 2 Handoff Report — WebGL2/Three.js, Wasm Kernel, Simulation, Timeline & Performance

**Executive Summary:** The `dashboard/` codebase runs a 20 Hz C++20 single-file Wasm physics/estimation kernel (`src/wasm/shield_kernel.js`, 60/60 baseline Vitest tests passing) bridged via `ShieldKernelBridge` (`src/engine/wasmKernel.ts`) and orchestrated by `BattlefieldSimulation` (`src/engine/battlefieldSim.ts`), driving a Three.js `WebGLRenderer` + `EffectComposer` viewport (`src/components/TacticalArena.tsx`). Upgrading to BHARAT-SHIELD v5.1 can preserve `cpp/shield_kernel.cpp` and all EKF/TEWA/Wasm contracts intact by implementing the `−60s … +15s` history ring-buffer, MIL-STD-2525D markers, amber viewshed shader, single-context scissored PiP pod controls, arm-then-confirm effectors, audit export, WebGL context-loss recovery, and 60 fps degradation ladder purely in TypeScript/Three.js/Zustand.

---

## 1. Observation

### 1.1 Runtime Stack & Baseline Tests
- `dashboard/package.json:13-36`: Next.js `16.5.1`, React `19.3.1`, `three` `^0.187.0`, `zod` `^4.6.7`, `vitest` `^5.1.2`. No `@blueprintjs/*` or `zustand` installed yet.
- `npm test` executed in `dashboard/` exited `0`: `tests/shield.test.ts` (20 passed), `tests/wasmKernel.test.ts` (24 passed), `tests/apiAndSchemas.test.tsx` (16 passed) — **60/60 passing**.

### 1.2 C++20 Wasm Kernel & TypeScript Bridge
- `dashboard/cpp/build_wasm.sh:1-27`: Compiles `cpp/shield_kernel.cpp` with `em++ -std=c++20 -O3 -flto -sSINGLE_FILE=1 -sEXPORT_ES6=1` to `src/wasm/shield_kernel.js` (`126,899` bytes, prebuilt and committed; `src/wasm/shield_kernel.d.ts:1-8`).
- `dashboard/cpp/shield_kernel.cpp`:
  - Constants (lines 18-51): `MAX_TARGETS = 16`, `NUM_NODES = 6`, `NUM_HOUSES = 14`, `MAX_INTERCEPTORS = 8`, `NUM_PARTICLES = 2048`, `EXPORT_PARTICLES_PER_TRACK = 256` (`STEP = 8`), `MCTS_ROLLOUTS = 1500`.
  - Terrain & Geometry (lines 260-351): `terrain_height_internal(x, z)` (flat `0m` for `r < 185m`, ridges up to ~`78m`), 24-step `los_occluded_internal()`, `check_ciws_backstop_internal()` ray-AABB test against 14 radial houses (`18m × 14m × 8.5m`).
  - Sensors & Physics (`step_simulation`, lines 2176-2680):
    - 5 modalities: NODE-01 X-TAR3D radar (`13 dB` SNR gate, `<=25 km`), NODE-03 ESM RF DF (`<=12 km`), NODE-02 EO/IR+LWIR (`4.2–5.2 km`, fog/TOD-scaled), Civil ADS-B IFF (`signature_class == 2`), NODE-06 Passive Acoustic Mesh (`<=480m`, `343 m/s` `48`-slot delay ring buffer).
    - Effectors: Tier-1 EW Jam (`<=6 km`, `J/S >= 14 dB` for `1.8s` failsafe), Tier-2 30 kW HEL (Beer-Lambert humidity/fog extinction, `18 kJ` kill, `2.0s` cooldown), Tier-2B Optical Dazzle (`activate_dazzle`, `<=1800m`, `4.0s` blinding), Tier-3 SkyKnight VLS (`launch_interceptor`, RK4 `2.2s` booster + `28G` APN, `±38°` seeker FOV, `6.5m` CPA), Tier-4 35 mm AHEAD CIWS (`fire_ciws_burst`, 12 rds, `<=4 km`, wind dispersion).
  - Predictive Engines:
    - 9-state Singer EKF (`singer_ekf_predict` / `singer_ekf_update_3d`, lines 522-666).
    - 2048-particle SIR filter + JPDA multipath ghost rejection (`sir_step_track` / `sync_particles_buffer`, lines 753-931).
    - Online Adaptive Conformal Prediction (CPTC/ACI) + CUSUM regime-change detector (`update_conformal_track`, lines 934-994; `cusum_stat > 55.0` triggers `regime_changed = 1`).
    - Bayesian IOC Goal Posterior `P(g | x_0:t)` over 6 nodes (`compute_bayesian_goal_posterior`, lines 1045-1094).
    - Receding-horizon 1,500-rollout UCT MCTS (`solve_mcts_over_world`, lines 1310-1541; `run_mcts_plan`, lines 2065-2125; `run_shadow_whatif`, lines 2127-2174).
- `dashboard/src/engine/wasmKernel.ts:344-919`: `ShieldKernelBridge` reads `HEAPF64` buffers (`readObservations`, `readPredictions`, `readBatteryForecast`, `readGroundTruthBda`, `readNodeStates`, `readInterceptors`, `consumeEvents`, `readParticles`, `readConformal`, `readMctsPlan`, `readShadowWhatIf`). `src/engine/wasmBridge.ts:1` re-exports `./wasmKernel`.

### 1.3 Simulation Tick, EKF, TEWA, RL, Audio & Export
- `dashboard/src/engine/terrain.ts:31-82`: Millimeter-identical TS `getTerrainHeight`, `CIVILIAN_HOUSES` (14 houses), `isLosOccludedTs`.
- `dashboard/src/engine/ekfPredictor.ts:199-555`: Legacy 6-state TS `PredictiveEkfTracker` and `FusedTrack` interface (lines 44-82), tested by `tests/shield.test.ts`.
- `dashboard/src/engine/tewaPolicy.ts`:
  - `createDefaultBatteryNodes` (lines 41-122): Section 2.1 FOB coordinates (`NODE-01`..`NODE-06`).
  - `computeDatalinkLatencyMs` (lines 130-133): `20 ms` normal, `450 ms` when `C2_SKYMASTER.hp < maxHp * 0.5`, `9999` if destroyed.
  - `evaluateTrackThreatAcrossNodes` (lines 266-334), `checkRoeAuthorization` (lines 336-373: human approval, `isFriendlyIff` -> `BLUE_ON_BLUE_VETO`, `confirmedHits < 3`, `isBiologicalBird`, `collateralHouseId >= 0` -> `HOUSE-XX`, `effectorNodeHp <= 0`, `ammoRemaining <= 0`).
  - `computeLeadInterceptPoint` (lines 378-410), `computePredictedPk` (lines 197-247).
- `dashboard/src/engine/rlPolicy.ts:12-241`: `ACTION_INR_COST` and `LinUcbBanditPolicy` (8-feature contextual bandit with GUARDIAN ROE shield, INR Cost-Exchange Ratio & sparkline).
- `dashboard/src/engine/battlefieldSim.ts:134-1213`:
  - `step(dt)` (lines 488-671): Clamps `dt` to `[0.005, 0.1]`, runs Wasm `stepSensorsAndTruth`, reads buffers, runs `runMctsPlan()` every 8 ticks (line 524), builds `FusedTrack[]` with `buildSplineFromPrediction` (15 points, 1s steps), applies 450 ms `delayedQueue` when `C2_SKYMASTER` degraded (lines 624-637), updates `tewaMap`, handles `KernelEvent`s, optionally runs `runAutonomousEngage()` (lines 668-670).
  - **No historical ring-buffer**: Only live `fusedTracks`, `nodes`, `interceptors`, `particles`, `conformal`, `mctsPlan` exist; no `−60s … 0s` snapshots or per-track 30s position trails.
  - `engageTrack(trackId, effector, operatorApproved)` (lines 854-1024): Immediate execution on call; logs to `this.logs` (capped at 40 entries, lines 478-486). No structured operator action & ROE audit trail array.
  - `exportIntelligenceReport()` (lines 1124-1153): Exports JSON without structured operator ROE/commit audit trail.
- `dashboard/src/engine/cotExporter.ts:32-128`: `generateCotXml(tracks, nodes, mctsPlan)` and `generateGeoJson(...)` using Raipur/Bhilai WGS84 datum (`21.2514°N, 81.6296°E`). Currently does NOT include operator action & ROE audit trail in CoT XML.
- `dashboard/src/engine/audioEngine.ts:5-67`: `audioEngine` singleton (starts `muted = true`), synthesizes `playTrackConfirmed`, `playVlsLaunch`, `playCiwsBurst`, `playBreachWarning`.
- `dashboard/src/components/C2Dashboard.tsx:336-383`: `window.setInterval(..., 50)` (20 Hz) drives `sim.step(0.05 * scale)` (or 2× step at `2x` speed) and calls `syncHudFromSim(sim)` which updates React `hud` state **at 20 Hz** (every 50 ms) and writes `arenaSnapshotRef.current`.

### 1.4 Three.js / WebGL2 Scene & Shaders
- `dashboard/src/components/Shaders.ts`:
  - `createViewshedTerrainMaterial(isDay)` (lines 10-84): 12-step ray-march radar shadow test from `uRadarPos` (`0, 8.5, 0`). Currently colors shadowed hatched zones **crimson** `vec3(0.75, 0.12, 0.22)` at line 77.
  - `OpticalModePostShader` (lines 92-143): Screen-space post-processing pass (`0 = TACTICAL`, `1 = FLIR_LWIR`, `2 = NVG_PHOSPHOR`).
- `dashboard/src/components/TacticalArena.tsx`:
  - Renderer setup (lines 614-642): `new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" })`, `setPixelRatio(Math.min(dpr, 1.75))`. Uses `EffectComposer` -> `RenderPass` -> `UnrealBloomPass` -> `ShaderPass(OpticalModePostShader)`. **No `webglcontextlost`/`webglcontextrestored` handlers**; no explicit WebGL2 fallback check.
  - Camera & Controls (lines 611-656, 1630-1706): `PerspectiveCamera(50, w/h, 2, 22000)` at `(0, 620, 960)`, `OrbitControls` with damping `0.07`. `resetOverviewRef` snaps immediately (no `400ms` ease-out fly-to, no `prefers-reduced-motion` check). 8 POV modes (`OVERVIEW`, `DRONE_FPV`, `ACTIVE_NODE_BORESIGHT`, `NODE_01`..`NODE_06`).
  - Terrain & Houses (lines 242-277, 671-744): `2400×2400` 96×96 plane + cyan wireframe overlay + 5 range rings (`185, 500, 1000, 2000, 3000`). 14 `CIVILIAN_HOUSES` meshes have **no `userData`** for raycast picking.
  - Tracks (`getOrCreateTrackRig`, lines 866-998):
    - `marker`: `OctahedronGeometry(11, 0)` differentiated only by color (`0x38bdf8` IFF, `emerald` bird, `amber` jammed/tentative, `0xfb923c` coasting, `crimson` hostile). No MIL-STD-2525D frames/billboards/glyphs.
    - `selRing`: Cyan `RingGeometry(18, 22, 32)` at track elevation (not 2px white halo + ground ring above clouds).
    - `conformalSphere`: Blue/amber sphere (`opacity: 0.12 / 0.25`); `particlePointsMesh` (lines 847-864): `maxParticlePts = 16 * 256 = 4096`, `opacity: 0.78` (exceeds v5.1 55% belief cloud cap).
    - `predLine`: `COLORS.amber` dashed line (`0xfbbf24`), no 5s timestamp pips; `redGhostLine` (crimson) / `cyanGhostLine` (`0x22d3ee`) + orbs; no numbered MCTS branch previews; no 30s history trails or dotted coasting segments.
    - No zoom/density decluttering above 40 objects.
  - Raycasting (lines 1031-1077): `pointerdown`/`pointerup` (`moved <= 6` px) only checks `trackRigs.marker` and `nodeRigs.group`. No hover (`120ms` tooltip), no Shift+click / Shift+drag multi-select, no right-click `contextmenu` on terrain/objects, no house/sensor picking, no sensor cone highlight.
  - Single-context Scissored PiP (lines 1728-1766, 1855-1897): `320×180` hardcoded at `bottom: 76px, right: 12px` (`pipX = viewportW - 332, pipY = 76`). Calls `renderer.render(scene, pipCamera)` directly — bypasses `OpticalModePostShader`, cannot drag between corners, cannot expand `[⤢]` or minimize `[×]` to `40px` chip, and has no 15 fps PiP throttle tier.
  - Layout & Styling (line 1829): Container uses `rounded-lg border border-slate-800 bg-[#090D16]` inside 3-column grid (`C2Dashboard.tsx:1187`).

### 1.5 Effectors & Timeline UI Wiring
- `dashboard/src/components/C2Dashboard.tsx:837-920` & `IntelligenceRail.tsx:51-87, 598-671`:
  - 5 effector buttons (`Shift+1..5` + click) fire immediately via `handleEngage` without arm-then-confirm.
  - Keys `1–4` currently switch scenarios (`SCENARIO_ORDER[0..3]`, lines 896-903) — conflicting with v5.1 R2 (`1–4` arm effectors).
- `dashboard/src/components/FutureScrubber.tsx:85-155`: Only scrubs `+0s .. +15s` (`futureHorizonSec`).

---

## 2. Logic Chain

1. **Preserving Wasm/EKF/TEWA Contracts:** Because `cpp/shield_kernel.cpp` is precompiled into `src/wasm/shield_kernel.js` (via Linux/Emscripten `emsdk`) and all 44 unit/physics tests in `shield.test.ts` + `wasmKernel.test.ts` assert exact deterministic Wasm outputs, particle buffer layout (`256 * 4`), conformal coverage, MCTS rollouts (`1500`), and TEWA/ROE functions, modifying C++ is high-risk (and unnecessary on Windows). All v5.1 features (history ring-buffer, arm-then-confirm, audit trail, performance degradation, 3D symbology, viewshed color) can live in TS/GLSL/Three.js without touching C++ or `wasmKernel.ts` buffer offsets.
2. **Bidirectional `−60s … +15s` Timeline Architecture:** At 20 Hz simulation tick, storing 60s of history at 5–10 Hz (`300–600` lightweight snapshot frames) or 20 Hz (`1200` frames, excluding/downsampling raw `Float32Array` particle points to 64–256 pts or sharing typed arrays) in `BattlefieldSimulation` / a dedicated `HistoryRingBuffer` enables instant lossless scrubbing across `−60s … 0s` and `0s … +15s` predictive/What-If overlays without needing Wasm reverse-stepping.
3. **Single-Context PiP + Optical Mode Parity:** Because `TacticalArena.tsx:1763` renders the PiP with `renderer.render(scene, pipCamera)`, `OpticalModePostShader` (`FLIR_LWIR` / `NVG_PHOSPHOR`) is skipped in PiP. Using a `composer` pass or shared `ShaderPass` / `WebGLRenderTarget` (or toggling scissor on a secondary `RenderPass`/blit) fixes optical parity while keeping a single `WebGL2` context. Moreover, syncing PiP scissor coordinates (`pipX`, `pipY`, `pipW`, `pipH`) with the React PiP corner/expanded/minimized state keeps DOM overlay chrome aligned with `renderer.setScissor()`.
4. **Performance Budgets & Throttling:** Currently `C2Dashboard.tsx:372` calls `setHud(...)` at 20 Hz (`50 ms`), triggering full React tree re-renders 20×/s, while `TacticalArena` renders up to `4096` particles + `UnrealBloomPass` + `12`-step per-fragment GLSL ray-march on the 2400×2400 terrain. Throttling React inspector updates (`4 Hz` text / `10 Hz` countdown) while keeping `arenaSnapshotRef.current` at `20 Hz` (or `requestAnimationFrame` interpolation) immediately cuts UI CPU overhead by 75–80% and enables a clean frame-time monitor inside `TacticalArena` to drive the `2048 → 1024 → 512 → ghost → 15fps PiP` degradation ladder.

---

## 3. Caveats

- **Emscripten Toolchain:** I did not test whether `em++` is installed on this Windows host because `cpp/build_wasm.sh` targets `$HOME/emsdk/emsdk_env.sh`; keeping `cpp/shield_kernel.cpp` unmodified avoids Wasm rebuild risk.
- **Effector Count Discrepancy (4 vs 5):** `ORIGINAL_REQUEST.md` R2 lists `[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS` in the sticky footer, whereas existing `IntelligenceRail.tsx:51-87` and `battlefieldSim.ts:945` also have `SOFT_KILL_EW_JAM` (Tier-1 EW Jam, `Shift+1`, which `recommendOptimalEffector` recommends first for RF-emitting targets!). Implementers must decide how to expose EW Jam (e.g., `[5] EW Jam` or mapping `1–4` + `5` or contextual action) so `SEAD_RAID` soft-kill remains accessible.
- **Scenario Hotkey Conflict:** Existing `C2Dashboard.tsx:896-903` binds bare keys `1–4` to `SCENARIO_ORDER[0..3]`, whereas v5.1 R2/R5 binds `1–4` to arm effectors. Scenario switching will need to move (e.g., Omnibar / Red-Team / toolbar) and `apiAndSchemas.test.tsx` / keyboard tests updated accordingly.
- **Particle Count Math:** C++ exports `256` particles per active track (`MAX_TARGETS = 16`, so 4 tracks = `1024` pts, 8 tracks = `2048` pts, 16 tracks = `4096` pts). The `2048 → 1024 → 512` budget applies across total rendered scene particles (`Math.min(maxSceneParticles, ...)` stride sampling in `TacticalArena.tsx:1286-1324`), leaving `wasmKernel.readParticles()` returning `256 * 4` per track to satisfy `wasmKernel.test.ts:387`.
- **Survey Scope:** API routes (`/api/triage`, `/api/assess`, `/api/whatif`, `/api/classify`, `/api/predict-intent`) and Blueprint/Zustand UI architecture were outside Survey 2's primary focus (covered by Survey 1).

---

## 4. Conclusion & Technical Gap Map for v5.1

| Domain | Current State (File & Lines) | v5.1 Requirement & Gap | Recommended Approach |
|---|---|---|---|
| **Viewshed Shader** | `Shaders.ts:73-78` draws **crimson** `vec3(0.75, 0.12, 0.22)` hatched shadows | **Amber** hatched viewshed radar-shadow polygons (R3) | Update fragment shader shadow tint to amber (`vec3(0.96, 0.62, 0.04)`); expose layer visibility uniform (`uShowViewshed`) |
| **WebGL2 & Context Loss** | `TacticalArena.tsx:614-642` creates `WebGLRenderer`, no context-loss listener | Explicit WebGL2 + automatic context-loss recovery banner (R4) | Add `webglcontextlost` (`e.preventDefault()`) & `webglcontextrestored` handlers on `renderer.domElement`, emit state callback to show recovery banner |
| **Scissored PiP Pod** | `TacticalArena.tsx:1728-1766, 1855-1897` fixed `320×180` bottom-right, bypasses optical shader, no drag/expand/minimize | Draggable between corners, `[⤢]` expand, `[×]` minimize to `40px` chip, textual dazzle alert, 15 fps degradation tier, optical parity (R1, R5) | Pass PiP rect/corner/minimized/expanded state into `TacticalArena`; compute dynamic `setScissor()` coords from container bounds; throttle PiP render cadence at perf tier 4 |
| **MIL-STD-2525D & Non-Color** | `TacticalArena.tsx:871-912` single `OctahedronGeometry` + color-only status | MIL-STD-2525D frames (diamond/rect/circle-square/quatrefoil), `▲`/`●`+`🔒 WEAPONS LOCKED`/`PRED`/`◆`/`■`, `2px` white halo + ground ring above clouds (R3) | Replace/augment `TrackRig.marker` with oriented MIL-STD-2525D frame sprites/canvas textures or geometry + CSS2D/HTML or crisp canvas-textured billboards + ground ring (`renderOrder` above clouds) |
| **Trails, Clouds, Paths, MCTS** | `TacticalArena.tsx:854-995, 1286-1460` particle opacity `0.78`, amber `predLine`, no history trails, no 5s pips, no MCTS numbers | 30s fading history trails (dotted during `COASTING`), blue belief clouds `<=55%` opacity, dashed blue `predLine` + 5s pips + numbered MCTS branches (R3) | Maintain 30s trail ring-buffer per track (line + dashed/dotted segments on `coasting`), clamp particle/conformal opacity `<= 0.55`, switch `predLine` to dashed blue + instanced/sprite 5s pips & MCTS branch markers |
| **Camera & Decluttering** | `TacticalArena.tsx:652-656, 1081-1706` instant snap reset, no entity fly-to, no decluttering | `400ms` ease-out fly-to on explicit focus/jump (`prefers-reduced-motion` instant cut), `Home` -> `OVERVIEW`, declutter >40 visible objects (R3, R5) | Add tween controller `(fromPos/Target -> toPos/Target, 400ms ease-out cubic)`, cancel on user OrbitControls drag; scale/cull labels & low-priority markers when visible count >40 |
| **Raycasting & Interaction** | `TacticalArena.tsx:1035-1077` click-only on `trackRigs` & `nodeRigs` | Multi-entity picking (tracks, nodes, houses, civil flights, sensors), Shift+click / Shift+drag box multi-select, `120ms` hover tooltip, right-click `ContextMenu`, sensor cone highlight (R1, R2) | Tag `CIVILIAN_HOUSES` & sensor cones with `userData`; add `pointermove` 120ms debounced raycast, Shift-drag screen-space marquee projection, `contextmenu` world-plane raycast (`Spawn flanker`, `Measure from here`, `Copy coordinates`) |
| **Timeline `−60s…+15s`** | `battlefieldSim.ts` live-only; `FutureScrubber.tsx` `0..+15s` | Ring-buffer `−60s…0s` + `0s…+15s` predictive/What-If, `NOW` marker, event ticks, `"Return to LIVE"` (R3) | Add TS `HistoryRingBuffer` (e.g. 5 Hz = 300 frames or 10 Hz = 600 frames) recording tracks/nodes/interceptors/particles/conformal/MCTS/events; when `scrubOffsetSec < 0`, feed historical snapshot to `arenaSnapshotRef` & inspector |
| **Effectors & Audit Trail** | `C2Dashboard.tsx:837-849` & `IntelligenceRail.tsx:598-671` single-click / `Shift+1..5` immediate fire; `cotExporter.ts` omits audit | Arm-then-confirm (4s arm, `2px` ring, countdown, `Enter`/2nd click/`400ms` hold, auto-disarm on ROE veto, inline `aria-describedby`), export audit trail in CoT XML & JSON (R2) | Add arming state machine (`armedEffector`, `armExpiresAtMs`, `auditTrail[]`) in Zustand/sim; append `<auditTrail>` / `<remarks>` to `generateCotXml` and `auditTrail` to `exportIntelligenceReport()` |
| **Perf Budgets & Telemetry** | `C2Dashboard.tsx:372` 20 Hz `setHud`; no frame monitor; no UX telemetry | 60 fps @ 1080p, degradation ladder (`2048→1024→512→ghost→15fps PiP`) + `PERF` chip, `4 Hz` text / `10 Hz` countdown, UX telemetry (R5) | Measure rolling RAF frame delta in `TacticalArena` to step degradation tier (`0..4`); separate `10 Hz` countdown / `4 Hz` HUD sync from `20 Hz` Wasm step; add `telemetryTracker` |

---

## 5. Verification Method

1. **Baseline & Contract Preservation Check:**
   - Run `npm test` in `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard` — all existing tests in `tests/shield.test.ts` (20) and `tests/wasmKernel.test.ts` (24) must continue to pass without modifying `cpp/shield_kernel.cpp` or `src/wasm/shield_kernel.js`.
2. **Build & Bundle Budget Check:**
   - Run `npm run lint` and `npm run build` in `dashboard/`.
   - Inspect `.next/static/chunks/` gzipped sizes excluding Three.js (`three`) to confirm UI shell stays `< 250 KB` gz.
3. **Scene, Timeline & Effector E2E (Playwright @ `1920×1080`):**
   - Verify single WebGL2 context, `webglcontextlost` recovery banner on simulated context loss, amber viewshed shadow pixels/shader, draggable/minimizable PiP pod, `−60s … +15s` scrub + `"Return to LIVE"`, arm-then-confirm (`1–4` -> `ARMED`, `Enter`/click -> commit + CoT XML/JSON audit entry; ROE-vetoed button does not arm), and degradation ladder `PERF` badge under synthetic load.
4. **Invalidation Conditions:**
   - If `cpp/shield_kernel.cpp` is modified without recompiling `src/wasm/shield_kernel.js` via Emscripten, TS/C++ buffer layouts could drift (`wasmKernel.test.ts` would detect offset mismatches).
   - If `BattlefieldSimulation.engageTrack` signature or `TacticalArena` mocked import in `tests/apiAndSchemas.test.tsx:21-23` changes, update tests in lockstep.
