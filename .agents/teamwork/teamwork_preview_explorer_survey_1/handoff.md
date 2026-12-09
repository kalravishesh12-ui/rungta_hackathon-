# Survey Explorer 1 Handoff Report — UI, Layout, Dependencies, State & Bundle Config

**Summary:** The `dashboard/` app runs on **Next.js 16.5.1 + React 19.3.1 + Tailwind CSS 4.3.3 (Turbopack) + Three.js 0.187.0 + Zod 4.6.7** under Node `v24.15.0` / npm `11.12.1`, structured as a **3-column grid HUD** (`290px_1fr_360px`) driven by local `useState`/`useRef` state inside `C2Dashboard.tsx` (1,623 lines). None of the v5.1 UI/state/AI/E2E packages (`@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, Playwright) are installed yet, and major architectural gaps exist across full-bleed spatial chrome (R1), multi-entity object-centric inspector & arm-then-confirm safety (R2), AI provenance/transparency & 3-tier coalescing alerts (R4), and WCAG 2.2 AA / i18n / performance telemetry / bundle budget enforcement (R5).

---

## 1. Observation

### 1.1 Environment & Package Dependency Inventory
- **Runtime:** Node `v24.15.0`, npm `11.12.1` (verified via `node -v; npm -v`). Global `playwright` binary is not on `PATH` (`Get-Command playwright` failed).
- **`dashboard/package.json`** (lines 1–38):
  - **Scripts:** `dev` (`next dev`), `build` (`next build`), `start` (`next start`), `lint` (`eslint`), `test` (`vitest run`), `test:watch` (`vitest`).
  - **Installed `dependencies`:**
    - `next`: `16.5.1`
    - `react`: `19.3.1`
    - `react-dom`: `19.3.1`
    - `three`: `^0.187.0`
    - `zod`: `^4.6.7`
  - **Installed `devDependencies`:** `@tailwindcss/turbopack` (`4.3.3`), `@testing-library/dom` (`^10.4.2`), `@testing-library/react` (`^16.3.3`), `@types/node` (`^24.19.4`), `@types/react` (`^19`), `@types/react-dom` (`^19`), `@types/three` (`^0.187.0`), `@vitejs/plugin-react` (`^6.3.1`), `eslint` (`^10`), `eslint-config-next` (`16.5.1`), `jsdom` (`^31.0.1`), `tailwindcss` (`4.3.3`), `typescript` (`^5`), `vite-tsconfig-paths` (`^6.1.1`), `vitest` (`^5.1.2`).
  - **Required for v5.1 but NOT installed:**
    - `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`
    - `zustand`
    - `@google/genai`
    - Playwright (`@playwright/test` or `playwright`) for headless browser E2E, contrast, grayscale, and FPS benchmark verification.
    - (Optional/useful for bundle verification: `@next/bundle-analyzer` or build script check on `.next/static/chunks/`).

### 1.2 Directory Tree & Exact Line Counts (`src/` and `tests/`)
Measured via `[System.IO.File]::ReadAllLines($_.FullName).Length` (matches `view_file` line count minus trailing newline):

| Directory / File | Lines | Role |
|---|---|---|
| `src/app/layout.tsx` | 33 (34 `view_file`) | Root HTML, Geist/Geist_Mono `next/font/google`, metadata `"BHARAT-SHIELD v4.0 \| Skymaster Distributed C-UAS C2"` |
| `src/app/page.tsx` | 5 | Renders `<C2Dashboard />` |
| `src/app/globals.css` | 27 | `@import "tailwindcss"`, `#090d16` bg, `#f1f5f9` fg, `monospace` body, `:focus-visible` `#38bdf8` |
| `src/app/api/triage/route.ts` | 131 | `POST` Zod-validated NVIDIA NIM triage + `computeDeterministicTriage` |
| `src/app/api/assess/route.ts` | 167 | `POST` Zod-validated NVIDIA NIM C2 assessment + `buildDeterministicAssessment` |
| `src/app/api/whatif/route.ts` | 138 | `POST` Zod-validated NVIDIA NIM counterfactual parser + `deterministicParseWhatIf` |
| `src/app/api/environment/route.ts` | 141 | `GET` Open-Meteo + adsb.lol live feeds with Raipur (`21.2514°N, 81.6296°E`) fallbacks |
| `src/app/api/classify/route.ts` | 1 | Re-export / alias to `predict-intent` |
| `src/app/api/predict-intent/route.ts` | 62 | `POST` Cloud Run ONNX / TS fallback doctrine classifier |
| `src/components/C2Dashboard.tsx` | 1,622 (1,623 `view_file`) | Monolithic root HUD, sim loop (`setInterval(..., 50)`), AI fetch orchestration, hotkeys, 3-column layout |
| `src/components/TacticalArena.tsx` | 1,991 (1,992 `view_file`) | Three.js WebGL2 scene, `EffectComposer`/`UnrealBloomPass`/`ShaderPass`, 320×180 scissored PiP, POV overlays |
| `src/components/IntelligenceRail.tsx` | 675 (676 `view_file`) | Right 360px rail: EKF telemetry, NIM brief + evidence pills, Conformal/MCTS/Doctrine, LinUCB sparkline, 5 effectors |
| `src/components/FutureScrubber.tsx` | 213 (214 `view_file`) | Bottom `+0s..+15s` slider, `2048-SIR`/`GHOSTS` toggles, What-If form + Voice PTT, Shadow banner |
| `src/components/DataIngestModal.tsx` | 178 (179 `view_file`) | Modal for CSV/JSON drag-drop ingest + sample raid + CoT XML / GeoJSON / C2 JSON exports |
| `src/components/Shaders.ts` | 143 (144 `view_file`) | `createViewshedTerrainMaterial` (hatched crimson `vec3(0.75, 0.12, 0.22)`), `OpticalModePostShader` (`TACTICAL`, `FLIR_LWIR`, `NVG_PHOSPHOR`) |
| `src/engine/battlefieldSim.ts` | 1,212 (1,213 `view_file`) | `BattlefieldSimulation` class, wave cycling, ROE checks, `engageTrack`, `exportIntelligenceReport` |
| `src/engine/wasmKernel.ts` | 919 | JS/TS bridge to C++20 Wasm (`src/wasm/shield_kernel.js/.d.ts`) |
| `src/engine/ekfPredictor.ts` | 555 | `FusedTrack` type & 6-state/9-state EKF helpers |
| `src/engine/tewaPolicy.ts` | 410 | `createDefaultBatteryNodes`, `checkRoeAuthorization`, `computePredictedPk`, TEWA scoring |
| `src/engine/scenarios.ts` | 347 | 4 scenarios (`SEAD_RAID`, `BLINDED_RADAR`, `DARK_SWARM`, `SATURATION_WAVE`) |
| `src/engine/schemas.ts` | 249 | All Zod contracts (`Triage*`, `Assess*`, `WhatIf*`, `Classify*`, `EnvironmentFeed`, `SensorCsvRow`, `DroneRfPolarRow`) |
| `src/engine/rlPolicy.ts` | 241 | `LinUcbBanditPolicy` & `ACTION_INR_COST` |
| `src/engine/cotExporter.ts` | 128 | `generateCotXml` (MIL-STD-2525 CoT v2.0), `generateGeoJson`, `localToWgs84` |
| `src/engine/nvidiaNim.ts` | 109 | `callNvidiaNemotronJson` (`https://integrate.api.nvidia.com/v1/chat/completions`, `nvidia/nemotron-3.5-lightning-30b-a3b`) |
| `src/engine/fallbackPredictor.ts` | 95 | Deterministic fallback briefs & edge doctrine classifier |
| `src/engine/terrain.ts` | 82 | `TimeOfDay`, `getTerrainHeight`, 14 `CIVILIAN_HOUSES` AABBs, `isLosOccludedTs` |
| `src/engine/doctrineClassifier.ts` | 76 | Local MLP inference using `doctrineWeights.json` (1,146 lines) |
| `src/engine/audioEngine.ts` | 67 | `TacticalAudioEngine` (starts `muted = true`, Web Audio oscillators for lock/VLS/CIWS/breach) |
| `src/engine/wasmBridge.ts` | 1 | Wasm bridge helper |
| `tests/apiAndSchemas.test.tsx` | 569 (570 `view_file`) | API/Zod tests + React Testing Library assertions on `C2Dashboard` |
| `tests/wasmKernel.test.ts` | 512 | Wasm kernel unit tests |
| `tests/shield.test.ts` | 503 | Simulation/TEWA/EKF tests |

No `stores/`, `hooks/`, or `i18n/` directories exist yet.

### 1.3 Configuration & Bundle Setup
- **`next.config.ts`** (lines 3–15): Enables `cacheComponents: true`, `partialPrefetching: true`, and `turbopack.rules["*.css"]` using `@tailwindcss/turbopack`. No `@next/bundle-analyzer`, no `transpilePackages`, no custom `experimental.optimizePackageImports` (will be relevant for `@blueprintjs/core` / `@blueprintjs/icons` tree-shaking).
- **`tsconfig.json`** (lines 2–23): `target: "ES2017"`, `strict: true`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, path alias `@/* -> ./src/*`.
- **`eslint.config.mjs`** (lines 1–19): Flat config with `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`, ignoring `.next/**`, `out/**`, `build/**`, `next-env.d.ts`, `src/wasm/shield_kernel.js`.
- **`vitest.config.mts`** (lines 4–13): `environment: "jsdom"`, `tsconfigPaths: true`, `@vitejs/plugin-react`, includes `tests/**/*.test.ts` and `tests/**/*.test.tsx`.
- **`src/app/layout.tsx`** (lines 2–33): Loads `Geist` (`--font-geist-sans`) and `Geist_Mono` (`--font-geist-mono`) via `next/font/google` (`subsets: ["latin"]` only — **no Devanagari font stack**). Title still reads `"BHARAT-SHIELD v4.0 | Skymaster Distributed C-UAS C2"`.
- **`src/app/globals.css`** (lines 1–27): Uses Tailwind v4 (`@import "tailwindcss"; @theme inline { ... }`). Sets `html, body` to `background: #090d16; color: #f1f5f9; font-family: var(--font-geist-mono), monospace;` and `:focus-visible { outline: 2px solid #38bdf8; outline-offset: 2px; }`. No Blueprint CSS imports, no `bp6-dark` token overrides, no `@media (prefers-reduced-motion: reduce)` rules, no canvas gradient scrim classes.

### 1.4 Current UI Layout, Chrome & Component Responsibilities
1. **Top Command Header (`C2Dashboard.tsx:957-1184`):**
   - Renders inside `<div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090D16] font-mono text-slate-100">`.
   - Contains wordmark `"BHARAT-SHIELD v5.0"`, wave/sim-time pill, Raipur MET pill (`xl:inline-block`), 4 Scenario buttons (`SEAD RAID`, `BLINDED RADAR`, `DARK SWARM`, `SATURATION WAVE`), `DAY/DUSK/NIGHT` toggle, `SPEED` cycle (`0.25x..2x`), `OPTIC` shader cycle, `[V] PiP FPV`, `[N] PiP NODE`, `[M] MUTED`, `[T] BDA TRUTH`, `[SPACE] PAUSE`, `IFF CIVIL`, `INGEST / CoT`, `EXPORT C2`, `RESET`.
   - **No** 4px top exercise mode strip, **no** `⌘K` Omnibar button, **no** interactive `CONFORMAL` / `COST-EXCHANGE` popover tags, **no** `PERF` degradation badge, **no** Notification Center bell.
2. **Main 3-Column Grid (`C2Dashboard.tsx:1187`):** `grid-cols-1 gap-2 p-2 lg:grid-cols-[290px_1fr_360px]`.
   - **Left `<aside>` (`C2Dashboard.tsx:1189-1318`, 290px):** Fixed open on desktop (`lg`). Lists all 6 `NODE_LIST` buttons (`NODE-01`..`NODE-06`) with HP bar/ammo/kPa and bottom `COUNTERFACTUAL BDA & EKF` `<dl>` metrics. **Not** a 48px collapsed icon rail + single 320px drawer.
   - **Center `<main>` (`C2Dashboard.tsx:1321-1553`):**
     - `<TacticalArena />` (WebGL2 Three.js canvas inside rounded container, not full-bleed `100vw × 100vh`).
     - Top-left floating `Multi-POV Camera Modes` toolbar (`C2Dashboard.tsx:1346-1370`) with 9 POV buttons (`[0] OVERVIEW`, `[V] DRONE FPV`, `[N] BORESIGHT`, `[1]..[6] NODE_01..06`).
     - Top-left floating `ACTIVE TRACKS` `role="listbox"` (`C2Dashboard.tsx:1374-1432`) overlapping left side of 3D viewport.
     - Center `WAVE AFTER-ACTION SUMMARY` modal overlay (`C2Dashboard.tsx:1436-1491`) covering the central viewport between waves.
     - Bottom overlay stack (`C2Dashboard.tsx:1494-1552`): `<FutureScrubber />` (`+0s..+15s` forward-only slider, `MCTS IDLE -> OPT`, `2048-SIR`, `GHOSTS`, What-If text input + `VOICE PTT` + `SIMULATE`, Shadow chip), `aria-live="assertive"` `BREACH WARNING` banner (not rate-limited/coalesced), and raw 6-line engagement event log box.
     - Inside `TacticalArena.tsx:1855-1897`: `320×180` scissored PiP targeting pod fixed at `bottom-[76px] right-3` (`pointer-events-none` — **not** draggable, expandable, or minimizable; dazzle renders a pulsing `bg-white/85` overlay). Note: WebGL scissor math (`TacticalArena.tsx:1755-1765`) places `pipY = 76` from bottom-left WebGL origin, matching CSS `bottom-[76px] right-3`.
   - **Right `<aside>` — `<IntelligenceRail />` (`IntelligenceRail.tsx:216-674`, 360px):**
     - Stacked single-scroll pane with 5 sections:
       1. `TRK-XX SINGER 9-STATE EKF` (sensor badges `RADAR/RF/EOIR/ACOUSTIC/DAZZLED` + `<dl>` metrics)
       2. `NEMOTRON C2 PREDICTIVE BRIEF` (`EDGE-ONLY: OFF` toggle, `RE-ANALYZE` button, triage box, full rationale + cascade risk, clickable `[evidence]` pills)
       3. `CPTC CONFORMAL & BAYESIAN MCTS` (`N_eff`, coverage gauge, `α_t`, 6-column `N01..N06` goal probabilities, Top-3 MCTS branches, ONNX doctrine)
       4. `LINUCB RL POLICY & ₹ EXCHANGE` (`formatInrCompact` custom helper, `CostPerKillSparkline` SVG)
       5. `WEAPONS FREE — AUTO-ENGAGE` (`AUTO-KILL: ON/OFF`, `roeBanner`, 5 effector buttons firing immediately on click or `Shift+1..5`).
   - **Missing v5.1 UI Elements:** Map Legend chip (bottom-left), `⌘K` Omnibar, right-click `ContextMenu`, tabbed Object-Centric Entity Inspector (Track / Node / Civilian House / Civil IFF Flight / Sensor / Multi-select), Hotkeys `?` dialog, `"Skip to track list"` Tactical Summary sortable table, Notification Center drawer/popover, Red-Team drawer with Blueprint confirmation `Dialog`, WebGL `webglcontextlost` recovery banner, Skeleton loading state.

### 1.5 State Management, Keyboard Shortcuts, Accessibility & AI Providers
- **State Management (`C2Dashboard.tsx:142-222`):**
  - 25+ local `useState` hooks + `useRef` mirrors (`simRef`, `arenaSnapshotRef`, `commsDeniedRef`, `pausedRef`, `timeScaleRef`, `selectedTrackRef`, `waveCountdownRef`, `triageCalledRef`, `assessCalledRef`).
  - `syncHudFromSim` (`C2Dashboard.tsx:235-313`) runs every `50ms` (`20 Hz` React `setHud` re-render of the entire tree — **exceeds** v5.1 `4 Hz` text / `10 Hz` countdown DOM budget).
  - Selection is track-ID-only (`selectedTrackId: number | null`) + `selectedNodeId: NodeId` (`C2Dashboard.tsx:161-162`). No global Zustand store, no polymorphic selected entity union (`Track | Node | House | CivilFlight | Sensor`), no multi-select array, no pin state, no auto-selection jump guard (`selectedTrack` falls back to `activeTracks[0]` at line 924).
  - No simulation history ring buffer (`-60s..0s`) in `C2Dashboard.tsx` or `BattlefieldSimulation` (only forward `+0s..+15s` `futureHorizonSec` at line 152).
  - No operator action & ROE audit trail in `cotExporter.ts` (`generateCotXml` / `generateGeoJson`, lines 32–128) or `exportIntelligenceReport()` (`battlefieldSim.ts:1124-1153` only exports `engagementLog`).
- **Keyboard Shortcuts (`C2Dashboard.tsx:852-920`):**
  - Current bindings: `Escape` (closes `ingestModalOpen` only), `Shift+1..5` (fires effectors immediately without arm-then-confirm), `Space` (pause), `T` (ground truth), `0`/`C` (overview camera), `V` (PiP FPV), `N` (PiP Boresight), `M` (mute), `1..4` (switches scenarios immediately!), `ArrowUp`/`ArrowDown` (cycles tracks).
  - **Conflict with v5.1:** `1..4` currently switch scenarios and `Shift+1..5` fire immediately; v5.1 requires `1..4` to **arm** effectors (`Enter` confirms, `Esc` disarms), `Home` for `OVERVIEW`, `L/A/D/Y/R` for rail drawers, `⌘/Ctrl+K` for Omnibar, `[/]` for track cycling/inspector tabs, `?` for Hotkeys dialog, `←/→` & `Shift+←/→` on timeline slider.
- **Accessibility & Contrast:**
  - Landmarks present: `<header>`, `<nav aria-label="Tactical Scenarios">`, two `<aside>`s, `<main>`. Missing `"Skip to track list"` link & Tactical Summary sortable table.
  - Several text colors fail WCAG 2.2 AA (`4.5:1`) against dark backgrounds (`#090D16` / `#0D1322` / `bg-slate-900`): e.g. `text-slate-500` (`#64748b`, ~3.8:1) in `IntelligenceRail.tsx:99,254,266,275,285,641`, `C2Dashboard.tsx:1545`, `FutureScrubber.tsx:168`, and tiny `text-[9px]`/`text-[10px]` labels throughout.
  - `TacticalArena.tsx:1850,1863,1874,1908` uses Tailwind `animate-pulse` and full-white `bg-white/85` dazzle flash with zero `prefers-reduced-motion` guard.
  - `IntelligenceRail.tsx:631-642` renders ROE-locked effector buttons clickable without `aria-describedby` pointing to an inline ROE reason.
  - No `Intl.NumberFormat('en-IN')` usage (`IntelligenceRail.tsx:89-94` uses custom `formatInrCompact`), no externalized i18n string table.
- **AI Providers:**
  - `src/engine/nvidiaNim.ts` + `/api/triage`, `/api/assess`, `/api/whatif` only call NVIDIA NIM (`NVIDIA_NIM_API_KEY`) with deterministic fallback (`src/engine/fallbackPredictor.ts`).
  - `@google/genai` (Gemini) is completely absent (`grep_search` returned 0 matches).
  - `tests/apiAndSchemas.test.tsx:352-380,530-543` asserts exact v5.0 strings (`BHARAT-SHIELD v5.0`, `NEMOTRON C2 PREDICTIVE BRIEF`, `NEMOTRON "WHAT-IF" WAR-GAMING`, `WEAPONS FREE — AUTO-ENGAGE`, `Fire TIER-2B OPTICAL DAZZLE`, `Select Scenario SEAD RAID`, etc.) that will require migration in v5.1.

---

## 2. Logic Chain

1. **Dependencies dictate foundational installation first:** Because `package.json` lacks `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, and Playwright, no Blueprint UI components, Zustand store, Gemini routes, or Playwright contrast/E2E tests can compile or run until these packages are installed and compatible with React `19.3.1` and Next.js `16.5.1` Turbopack (`next.config.ts`).
2. **Monolithic component + 20 Hz state sync prevents v5.1 spatial chrome & perf budgets:** `C2Dashboard.tsx` currently couples the 20 Hz simulation loop (`setInterval(..., 50)` calling `setHud`), AI fetch caching, hotkeys, and 3-column DOM rendering into one 1,623-line client component. Moving selection, active drawer, inspector tab, arming state, timeline playhead, and notifications into a `zustand` store while throttling HUD text projections to `4 Hz` and countdowns to `10 Hz` is required both for object-centric multi-source selection (R2) and R5 performance budgets.
3. **Existing `TacticalArena` PiP & shaders already align geometrically with v5.1, needing behavioral upgrades:** `TacticalArena.tsx` already implements a `320×180` scissored PiP camera (`setViewport`/`setScissor`) and `Shaders.ts` implements `OpticalModePostShader`, meaning R1/R3 upgrades can wrap/extend the existing WebGL2 canvas (`100vw × 100vh`) rather than rewriting rendering from scratch—while fixing the crimson viewshed (`vec3(0.75, 0.12, 0.22)` in `Shaders.ts:77` -> amber) and adding `webglcontextlost` recovery and reduced-motion/dazzle safeguards.
4. **Hotkey & effector safety models conflict directly with v5.1:** Currently `1..4` trigger scenarios (`C2Dashboard.tsx:896-903`) and `Shift+1..5` / button clicks fire immediately (`handleEngage`), whereas R2/R5 require `1..4` to arm an effector for 4s and `Enter`/second click/`400ms` hold to commit. Scenario switching must move into the Red-Team (`[R]`) drawer (with Blueprint `Dialog` confirmation) and Omnibar (`⌘K`), freeing `1..4` for effectors.
5. **Test coupling requires coordinated test migration:** `tests/apiAndSchemas.test.tsx` (lines 352–380, 530–543) queries v5.0 labels directly on `<C2Dashboard />`. Migrating the HUD to v5.1 must preserve all Zod schemas and Wasm physics contracts (`shield.test.ts`, `wasmKernel.test.ts`) while updating the component assertions in `apiAndSchemas.test.tsx`.

---

## 3. Feature Gap Matrix (v5.0 Current vs. v5.1 Target: R1, R2, R4, R5)

| Domain / Req | Current v5.0 State (`dashboard/`) | v5.1 Target State | Gap / Action Needed |
|---|---|---|---|
| **Layout & Chrome (R1)** | 3-col grid `lg:grid-cols-[290px_1fr_360px]`, top `<header>` with ~16 buttons, always-open left node list, track listbox + wave modal over center, raw log box (`C2Dashboard.tsx:957-1552`) | Full-bleed `100vw × 100vh` WebGL2 + **5 initial elements**: 4px mode strip, 36px Navbar, 48px collapsed left icon rail (single 320px drawer), 360px top-right Entity Inspector, bottom dock (`max-w 760px`) + bottom-left collapsed Legend chip | Replace 3-col layout with full-bleed canvas + floating Blueprint surfaces; remove center track listbox & wave modal obstruction; add 4px strip, 36px Navbar, Legend chip |
| **UI Kit & CSS Tokens (Constraint)** | Tailwind v4 utility classes (`#090D16`, `#0D1322`, `#38BDF8`, `#F43F5E`, `#FBBF24`, `#10B981`); `globals.css` has no Blueprint styles | `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `bp6-dark` overridden by v5.1 token ramp (`--bg-canvas: #111418`, `--surface-*`, `#E5E8EB/#ABB3BF/#8F99A8/#738091`, 30px/24px controls, 2px radius, tabular nums, 24px scrims) | Install Blueprint v6 packages; import Blueprint CSS + write v5.1 token CSS overrides & scrim classes in `globals.css` |
| **Top Navbar & Telemetry Popovers (R1)** | Wordmark `v5.0`, wave/time, MET pill, 4 scenario buttons, TOD, speed, optic, PiP, mute, truth, pause, civil, ingest, export, reset | `SIMULATION · EXERCISE` 4px strip; 36px Navbar: wordmark, Raipur weather/IFF pill, `SIMULATION` badge, `⌘K` trigger, interactive `CONFORMAL` & `COST-EXCHANGE` popover Tags, `EDGE-ONLY`, `Day/Night`, `[M]` mute, `PERF` badge, Notification bell | Consolidate controls into 36px Blueprint `Navbar` + popovers; relocate scenario/layer/data/analytics controls into left rail drawers |
| **Left Icon Rail & Drawers (R1)** | Permanent 290px left `<aside>` with 6 node cards + BDA `<dl>` | 48px icon rail: `Layers [L]`, `Assets [A]`, `Data [D]`, `Analytics [Y]`, `Red-Team [R]`; max 1 open `320px` drawer; `Esc`/re-click closes; footer 1-line desc + `"What does this show?"`; Red-Team mutations gated by Blueprint `Dialog` | Build rail + 5 drawer components; port `DataIngestModal` into `[D]` drawer; move node/asset list to `[A]`; move RL/MCTS/BDA charts to `[Y]`; add `[L]` & `[R]` + confirmation `Dialog` |
| **PiP Targeting Pod (R1)** | Fixed `bottom-[76px] right-3` `320×180` non-interactive `pointer-events-none` overlay (`TacticalArena.tsx:1855-1897`), white `bg-white/85` dazzle pulse | Corner-draggable `320×180` scissored PiP, expandable `[⤢]`, minimizable `[×]` to 40px chip, `RWR LOCK`/`EW`/`DAZZLE` chips, textual dazzle announcement in header | Make PiP interactive/draggable between corners, sync WebGL `setScissor`/`setViewport` coordinates dynamically, replace flash with safe header announcement |
| **Omnibar & Context Menu (R1)** | None | `⌘/Ctrl+K` Blueprint `Omnibar` searching tracks/nodes/houses/civil flights/sensors/layers/actions/settings (recent first); right-click `ContextMenu` on objects & terrain (`Spawn flanker` Red-Team only) | Install `@blueprintjs/select`, build Omnibar index + MRU history, add Three.js raycast `contextmenu` handler + Blueprint `Menu` |
| **Global State & Selection (R2)** | Local `useState` in `C2Dashboard.tsx` (`selectedTrackId`, `selectedNodeId`); 20 Hz full-tree `setHud` | `zustand` single-source-of-truth supporting Track, Node, Civilian House, Civil IFF Flight, Sensor, and Multi-select (`Shift+click/drag`); auto-selects highest threat on init with `Auto-selected` note; never jumps on re-rank (shows `"New top threat: ... [Select]"`) | Create `zustand` store; decouple 20 Hz sim tick from `4 Hz` text / `10 Hz` countdown UI selectors; implement multi-select & jump-guard |
| **Entity Inspector (R2)** | `IntelligenceRail.tsx` (675 lines): track-only flat scroll with 5 sections | `360px` top-right tabbed inspector, sticky header (`[Pin] [Collapse] [×]`), collapses to `40px`, 4 tabs (`Overview`, `Evidence`, `Timeline`, `Provenance`), sticky footer (`[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS`), views for all 6 entity types | Refactor `IntelligenceRail.tsx` into polymorphic tabbed Inspector with Bayesian goal bar chart, `10 Hz` breach countdown ± uncertainty, sensor `[RAD][ACO][RF-0][EO]` rows + map cone highlight, object timeline, provenance & audit log |
| **Arm-Then-Confirm & Audit (R2)** | Immediate fire on click or `Shift+1..5`; `cotExporter.ts` omits audit log | `1–4` or click arms 4s (`2px` ring, countdown, `ARMED: <EFFECTOR>`, polite live region); `Enter`/2nd click/`400ms` touch hold commits; `Esc`/timeout disarms; ROE vetoes never arm, expose `aria-describedby`, auto-disarm mid-arm; audit trail in CoT XML & JSON | Build arming state machine + timer in Zustand/Inspector; wire `aria-describedby` ROE lock reasons; extend `cotExporter.ts` & `exportIntelligenceReport()` with operator action & ROE audit trail |
| **Bidirectional Timeline (R3)** | `FutureScrubber.tsx`: `0..+15s` forward slider + What-If bar | `−60s … +15s` scrubber with `NOW` marker, event ticks (detections, CUSUM `◆`, ROE vetoes), uncertainty band, `PREDICTED`/`WHAT-IF` badges, `"Return to LIVE"` button | Add `-60s..0s` ring-buffer in sim/store; combine timeline + What-If bar into `max-w 760px` bottom dock |
| **AI Transparency (R4)** | NIM-only (`nvidiaNim.ts`) + deterministic fallback; no `AI` tag/timestamp, no `"Expand"`, no counterfactual flip conditions | Gemini (`@google/genai`) + NVIDIA NIM; every AI output tagged `AI` + timestamp; 2-line cap + `"Expand"`; Evidence hover highlight; confidence/conformal + counterfactual flip; `RULE-BASED` in `EDGE-ONLY` with zero layout shift | Add `@google/genai` integration & provider selection to `/api/triage`, `/api/assess`, `/api/whatif`; redesign AI card in Inspector `Overview` |
| **System States & Notifications (R4)** | Text `"BOOTING C++20 WASM KERNEL..."`; uncoalesced assertive `urgentBreach` div + 6-line log; no WebGL context-loss handler | Blueprint `Skeleton` while LOD1 terrain loads; stale chips (`◆` >2× interval); `DEGRADED` sensor rows; `EDGE-ONLY` cached timestamps; empty track state; inline errors + retry; WebGL context-loss recovery banner; 3-tier coalescing alerts (Critical ≤1/3s, Warning 6s, Info 4s) + Notification Center | Add notification store + coalescer + Blueprint `Callout`/Toast + Notification Center export; add `webglcontextlost`/`webglcontextrestored` handlers in `TacticalArena.tsx`; add per-source freshness tracking |
| **WCAG 2.2 AA, i18n & Telemetry (R5)** | Basic `<header>`/`<nav>`/`<main>`/`<aside>`; low-contrast `text-slate-500` & `9px` text; `animate-pulse`; custom `formatInrCompact`; no reduced motion; no i18n; no UX telemetry | Contrast ≥4.5:1 (`--text-muted` floor); `>=24×24` (`40×40` rail/effector) targets; hidden-until-focus `"Skip to track list"` **Tactical Summary** sortable table; `prefers-reduced-motion`; `Intl.NumberFormat('en-IN')` + Devanagari font stack + externalized string table; UX telemetry (`time-to-select`, etc.) | Add Devanagari `Noto_Sans_Devanagari` / font stack in `layout.tsx`; create `i18n` string table + `Intl.NumberFormat('en-IN')`; enforce target sizes & contrast tokens; build Tactical Summary table; add reduced-motion media/hook & telemetry tracker |
| **Performance & Bundle Budget (R5)** | 20 Hz full-React `setHud`; no FPS monitor/degradation ladder; no bundle budget check; `lg:` 3-col breakpoint | 60 fps @ 1080p with auto degradation (`2048→1024→512` particles → ghost sampling → 15 fps PiP) + `PERF` chip; `4 Hz` text / `10 Hz` countdown; UI shell `< 250 KB` gz excl. Three.js; responsive across `>=2560`, `1920`, `1366–1919`, `1024–1365`, `<1024` | Add FPS monitor & degradation ladder in `TacticalArena`/store; configure Next.js package import optimization & measure gzipped client chunks excluding `three`; implement responsive drawer/inspector breakpoints |

---

## 4. Caveats
- **Read-only static survey:** Per instructions, no source code was modified, and `npm test`, `npm run lint`, or `npm run build` were not executed during this pass (existing chunk sizes of `.next` were not measured because a fresh production build was not run).
- **Wasm/C++ & 3D scene internals:** `src/engine/wasmKernel.ts` (919 lines), `cpp/`, and the mid-section 3D geometry/particles code of `TacticalArena.tsx` (lines 251–799, 1201–1549) were only partially inspected where they interface with UI props and layout; coordinate with the Engine/3D Survey Explorer for full Three.js/Wasm ring-buffer details.
- **`apiAndSchemas.test.tsx` migration:** Existing Vitest UI assertions (`tests/apiAndSchemas.test.tsx:352-380,530-543`) explicitly assert v5.0 copy (`BHARAT-SHIELD v5.0`, `NEMOTRON C2 PREDICTIVE BRIEF`, etc.) and will break unless updated alongside the v5.1 HUD implementation.

---

## 5. Conclusion
`dashboard/` has a solid simulation, Wasm, Zod, and API foundation, and `TacticalArena.tsx` already possesses a single-context scissored PiP and shader pipeline. However, the UI layer is an un-themed Tailwind v4 3-column prototype (`C2Dashboard.tsx` + `IntelligenceRail.tsx`) with 20 Hz monolithic React state updates, unsafe single-click effector firing, conflicting `1..4` scenario hotkeys, missing Blueprint v6 / Zustand / `@google/genai` / Playwright dependencies, and no notification coalescing, Omnibar, polymorphic Entity Inspector, i18n/Devanagari stack, or `4.5:1` contrast compliance.

**Recommended Next Steps for Architecture & Planning:**
1. Install `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, and `@playwright/test` (`npx playwright install chromium`), verifying React 19 peer compatibility and client bundle size (`< 250 KB` gz excl. `three`).
2. Establish `src/styles/tokens.css` (v5.1 dark-gray ramp overriding `bp6-dark` + scrims + reduced-motion), `src/i18n/strings.ts` (externalized strings + `Intl.NumberFormat('en-IN')`), and `src/store/c2Store.ts` (`zustand` store separating 20 Hz sim state from `4 Hz`/`10 Hz` UI snapshots, multi-entity selection, arm-then-confirm state, and 3-tier notifications).
3. Decompose `C2Dashboard.tsx` into the 5 full-bleed chrome zones (`ModeStrip`, `TopNavbar`, `ToolRail` + 5 single-open drawers, `EntityInspector` + 4 tabs + arming footer, `BottomDock` `-60s..+15s` + `MapLegend`), `Omnibar`, `ContextMenu`, interactive `PiP` wrapper, and accessible `TacticalSummary` table.

---

## 6. Verification Method
Any agent can independently verify every observation above using these read-only checks in `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`:
1. **Dependencies & Node/npm:** Inspect `dashboard/package.json` (lines 1–38) and run `node -v; npm -v; npm list --depth=0` in `dashboard/`.
2. **Line Counts & Tree:** Run in PowerShell inside `dashboard/`:
   ```powershell
   Get-ChildItem -Recurse -File src,tests | ForEach-Object { $c = [System.IO.File]::ReadAllLines($_.FullName).Length; "{0,5}  {1}" -f $c, $_.FullName.Replace((Get-Location).Path + '\', '') } | Sort-Object
   ```
3. **Config, CSS, Layout & Hotkeys:** Inspect `dashboard/next.config.ts`, `dashboard/tsconfig.json`, `dashboard/src/app/layout.tsx`, `dashboard/src/app/globals.css`, `dashboard/src/components/C2Dashboard.tsx` (lines 141–222, 851–1623), `dashboard/src/components/IntelligenceRail.tsx` (lines 141–676), `dashboard/src/components/FutureScrubber.tsx`, `dashboard/src/components/DataIngestModal.tsx`, and `dashboard/src/components/TacticalArena.tsx` (lines 1727–1992).
4. **Missing Features Check:** Run `grep_search` across `dashboard/src` for `@google/genai`, `Intl.NumberFormat`, `prefers-reduced-motion`, `webglcontextlost`, `zustand`, and `@blueprintjs` (all return 0 matches).
5. **Baseline Suite Check (optional):** Run `npm test` and `npm run lint` in `dashboard/` to confirm current v5.0 baseline before v5.1 edits.
