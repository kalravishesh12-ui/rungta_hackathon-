# Project: BHARAT-SHIELD v5.1 Spatial Counter-UAS C2 Upgrade

## Architecture
BHARAT-SHIELD v5.1 upgrades the existing Next.js 16.5.1 + React 19.3.1 + Three.js 0.187.0 + C++20 Wasm Counter-UAS dashboard in `dashboard/` from a 3-column prototype into a full-bleed (`100vw × 100vh`) spatial WebGL2 interface styled with Blueprint v6 (`bp6-dark`) overridden by the v5.1 dark-gray CSS token ramp.

- **Simulation & Wasm Kernel (`src/wasm/shield_kernel.js`, `src/engine/`):** C++20 Wasm kernel remains unmodified (`cpp/shield_kernel.cpp`) to preserve all physics, 9-state Singer EKF, 2048-SIR particles, CPTC conformal prediction, Bayesian IOC goal posterior, 1500-rollout MCTS, and TEWA/ROE contracts. TypeScript wraps it with a `−60s … 0s` simulation history ring-buffer (`historyBuffer.ts`), an unbounded structured operator/ROE audit trail, CoT XML + JSON audit serialization (`cotExporter.ts`, `battlefieldSim.ts`), and dual-provider AI (`@google/genai` Gemini + NVIDIA NIM + deterministic `RULE-BASED` fallback).
- **Global State (`src/store/c2Store.ts`):** `zustand` single-source-of-truth store decoupling the 20 Hz simulation tick from `4 Hz` text / `10 Hz` countdown UI subscriptions, managing polymorphic entity selection (`track | node | house | civilFlight | sensor | multi`), auto-select jump guard, 4s arm-then-confirm effector state machine, `−60s … +15s` timeline state, single-open 320px rail drawer, PiP pod rect/mode, 3-tier coalescing notifications, system health/staleness, and session UX telemetry.
- **Spatial WebGL2 Scene (`src/components/TacticalArena.tsx`, `Shaders.ts`, `MilStd2525d.ts`):** Single WebGL2 renderer + `EffectComposer` + `setScissor()` PiP targeting pod with `webglcontextlost` recovery, MIL-STD-2525D frames & non-color glyphs, 2px white selection halos + ground rings above clouds, 30s fading/dotted trails, `<= 55%` blue belief clouds, dashed blue predicted paths + 5s pips + numbered MCTS branches, amber hatched viewshed radar-shadow polygons, `> 40` decluttering, `400ms` ease-out camera fly-to (`prefers-reduced-motion` instant cut), multi-entity raycast/hover/Shift-marquee/context-menu, and automatic `2048 → 1024 → 512 → ghost → 15fps PiP` performance degradation ladder.
- **Spatial Chrome & Accessibility (`src/components/chrome/`, `drawers/`, `inspector/`, `dock/`, `overlays/`):** 5 initial on-screen chrome zones leaving the central 60% unobstructed, `⌘/Ctrl+K` Omnibar, right-click ContextMenu, 360px tabbed Entity Inspector (4 tabs + sticky arming footer), `"Skip to track list"` sortable Tactical Summary table, `Intl.NumberFormat('en-IN')` + Devanagari-capable font stack + externalized i18n strings, and WCAG 2.2 AA (`>= 4.5:1` contrast, `>= 24×24` / `40×40` targets).

## Feature Inventory
Every feature from the Survey phase is assigned to a milestone. No feature is unassigned.

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F1 | Blueprint v6 + v5.1 Token Ramp + Fonts | Install `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, `@playwright/test`; `bp6-dark` v5.1 CSS tokens (`#111418`, scrims, 2px radius, 30/24px controls), Devanagari font stack | M1 | Survey 1 |
| F2 | Zustand Store & 4Hz/10Hz Throttling | Single-source-of-truth store (`c2Store.ts`), `4 Hz` text / `10 Hz` countdown selectors decoupled from 20 Hz sim tick | M1 | Survey 1, 2 |
| F3 | Full-Bleed 5-Zone Spatial Chrome | `100vw × 100vh` canvas + 5 initial zones (4px strip, 36px Navbar, 48px rail, 360px inspector, bottom dock + collapsed Map Legend); 60% center clear; responsive breakpoints | M3, M4 | Survey 1, 2 |
| F4 | Top Navbar & Interactive Popovers | `SIMULATION · EXERCISE` strip, Raipur weather/IFF pill, `SIMULATION`, `⌘K`, interactive `CONFORMAL` & `COST-EXCHANGE` popovers, `EDGE-ONLY`, `Day/Night`, `[M]`, `PERF`, Notification bell | M4 | Survey 1 |
| F5 | 48px Left Icon Rail & 320px Drawers | `Layers [L]`, `Assets [A]`, `Data [D]` (`dronerf_sample_raid.csv` drag-drop + exports), `Analytics [Y]`, `Red-Team [R]` (Blueprint `Dialog` confirmation); `Esc`/toggle closes; footer `"What does this show?"` | M4 | Survey 1, 3 |
| F6 | Interactive Scissored PiP Targeting Pod | `320×180` WebGL2 `setScissor()` pod draggable between corners, `[⤢]` expand, `[×]` minimize to 40px chip, `RWR LOCK`/`EW`/`DAZZLE` chips, header dazzle text, optical shader parity | M3, M4 | Survey 1, 2 |
| F7 | `⌘/Ctrl+K` Omnibar & ContextMenu | Search entities/layers/actions/settings (MRU first); right-click menu on objects & terrain (`Spawn flanker here` Red-Team only) | M3, M4 | Survey 1, 2 |
| F8 | Polymorphic 360px Entity Inspector | Track/Node/House/CivilFlight/Sensor/Multi-select; `Auto-selected` + jump guard (`"New top threat: ... [Select]"`); sticky `[Pin][Collapse][×]` (40px collapsed); `Overview`, `Evidence` (`"Show on map"`), `Timeline`, `Provenance` | M3, M4 | Survey 1, 2 |
| F9 | Arm-Then-Confirm Effectors & Audit Trail | `1–4`/click arms 4s (`2px` ring, countdown, `ARMED: <EFFECTOR>`, live region); `Enter`/2nd click/`400ms` touch hold commits; `Esc`/timeout disarms; ROE `aria-describedby` + auto-disarm; CoT XML & JSON audit export; EW Jam accessible | M2, M4 | Survey 1, 2, 3 |
| F10 | Bidirectional `−60s … +15s` Timeline & What-If | `−60s..0s` simulation history ring-buffer + `0s..+15s` predictive rollouts, `NOW` marker, event ticks, uncertainty band, `PREDICTED`/`WHAT-IF` badges, `"Return to LIVE"` | M2, M4 | Survey 2 |
| F11 | MIL-STD-2525D Symbology & Map Legend | Authoritative frames (diamond/rect/circle-square/quatrefoil) + non-color encodings (`▲`, `●`+`🔒 WEAPONS LOCKED`, `PRED`, `◆`, `■`); auto-expanded once Legend card | M3, M4 | Survey 1, 2 |
| F12 | 3D Scene Upgrades (`TacticalArena` & `Shaders`) | 2px white halos + ground rings above clouds, 120ms hover tooltips, 30s fading/dotted trails, <=55% blue belief clouds, dashed blue paths + 5s pips + numbered MCTS branches, amber hatched viewshed, >40 declutter, 400ms fly-to + `Home`, Shift-multiselect | M3 | Survey 2 |
| F13 | Gemini + NIM AI Transparency | `@google/genai` + NVIDIA NIM across `/api/triage`, `/api/assess`, `/api/whatif`; `AI` tag + timestamp; 2-line + `"Expand"`; Evidence hover highlight; confidence/conformal + counterfactual flip; `RULE-BASED` in `EDGE-ONLY` with zero layout shift | M2, M4 | Survey 1, 3 |
| F14 | System States & WebGL Recovery | Blueprint `Skeleton` while LOD1 renders; `◆` stale chips (>2× interval) + dotted outline; `DEGRADED` sensors; `EDGE-ONLY` cached timestamps; empty state; inline retry; `webglcontextlost` banner | M3, M4 | Survey 1, 2 |
| F15 | 3-Tier Coalescing Notifications | `Critical` assertive `Callout` (<=1 per 3s), `Warning` 6s polite toast, `Info` 4s polite toast, exportable Notification Center history | M1, M4 | Survey 1 |
| F16 | WCAG 2.2 AA, Contrast, Keyboard & Summary Table | `>= 4.5:1` contrast, `2px` `--border-active` focus, full keyboard map (`?` Hotkeys dialog), `>=24×24`/`40×40` targets, hidden-until-focus `"Skip to track list"` sortable Tactical Summary table, `prefers-reduced-motion` | M1, M3, M4 | Survey 1, 2 |
| F17 | i18n (`en-IN`), Devanagari Stack & UX Telemetry | `Intl.NumberFormat('en-IN')`, externalized string table, Devanagari font stack, `time-to-select`, `time-to-first-action`, `panel-opens`, `alert-ack-latency` | M1, M4 | Survey 1 |
| F18 | 60 fps Perf Ladder & `< 250 KB` Bundle Budget | `2048→1024→512→ghost→15fps PiP` + `PERF` chip; `< 250 KB` gz UI shell excl. Three.js | M1, M3, M4 | Survey 1, 2 |
| F19 | Unit & Integration Tests Preservation/Migration | Keep 44 Wasm/shield + 13 API/schema tests green; migrate 3 RTL HUD tests in `apiAndSchemas.test.tsx`; add v5.1 unit tests | M2, M4 | Survey 3 |
| F20 | Opaque-Box E2E Suite & Final Hardening | Playwright Tiers 1–4 suite (`TEST_INFRA.md` -> `TEST_READY.md`), contrast/grayscale/keyboard/a11y/1080p perf verification, Phase 1 pass + Phase 2 Tier 5 adversarial hardening | E2E Track, M5 | Survey 1, 3 |

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| E2E | E2E Testing Track | Requirement-driven opaque-box Playwright test infrastructure + Tiers 1–4 cases (`TEST_INFRA.md` -> `TEST_READY.md`), contrast/grayscale/a11y/perf harnesses | none | PLANNED |
| M1 | Platform Foundation, Tokens, i18n & Zustand Store | Install Blueprint v6 / Zustand / `@google/genai` / `@playwright/test`; `tokens.css`, `layout.tsx`, `globals.css`, `next.config.ts`, `types/v51.ts`, `i18n/strings.ts`, `formatters.ts`, `telemetry.ts`, `c2Store.ts` | none | IN_PROGRESS |
| M2 | Engine History Buffer, Audit Export & Gemini/NIM AI | `historyBuffer.ts`, `battlefieldSim.ts` (`−60s..0s` snapshots + structured audit trail), `cotExporter.ts`, `schemas.ts`, `geminiClient.ts`, `nvidiaNim.ts`, `fallbackPredictor.ts`, `/api/{triage,assess,whatif}`, engine unit tests | M1 | PLANNED |
| M3 | WebGL2 Spatial Scene, MIL-STD-2525D, Shaders & Perf Ladder | `Shaders.ts` (amber viewshed), `MilStd2525d.ts`, `TacticalArena.tsx` (100vw×100vh, context-loss recovery, MIL-STD-2525D markers, 30s/dotted trails, <=55% belief clouds, dashed blue paths + pips + MCTS branches, >40 declutter, 400ms fly-to, multi-entity raycast/hover/Shift-drag/contextmenu, dynamic scissored PiP + optical parity, 60fps degradation ladder) | M1 | PLANNED |
| M4 | v5.1 Spatial Chrome, Inspector, Drawers, Dock & A11y UI | `C2Dashboard.tsx`, `chrome/`, `drawers/`, `inspector/`, `dock/`, `overlays/`, `TacticalSummaryTable`, `apiAndSchemas.test.tsx` migration + unit tests, `npm test`/`lint`/`build` + `< 250 KB` gz bundle check | M1, M2, M3 | PLANNED |
| M5 | Final Milestone: E2E Pass (Tiers 1–4) & Tier 5 Hardening | Phase 1: pass 100% of `TEST_READY.md` (Tiers 1–4 + contrast + grayscale + a11y + 1080p perf); Phase 2: Tier 5 white-box adversarial coverage hardening (`Challenger -> Worker -> Reviewer`); final `npm test`/`lint`/`build`/bundle verification | M4, E2E | PLANNED |

## Interface Contracts

### Shared Types (`src/types/v51.ts`, owned by M1)
- `SelectedEntity`:
  - `{ kind: "track"; id: number }`
  - `{ kind: "node"; id: NodeId }`
  - `{ kind: "house"; id: number }`
  - `{ kind: "civilFlight"; id: string }`
  - `{ kind: "sensor"; id: string; nodeId: NodeId; modality: "RADAR" | "ACOUSTIC" | "RF" | "EOIR" }`
  - `{ kind: "multi"; items: Array<{ kind: "track" | "node" | "house" | "civilFlight" | "sensor"; id: string | number }> }`
- `ArmableEffectorKey`: `"OPTICAL_DAZZLE" | "DIRECTED_ENERGY_HEL" | "HARD_KILL_VLS_MISSILE" | "HARD_KILL_35MM_CIWS" | "SOFT_KILL_EW_JAM"` (keys `1..4` map strictly to `[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS`; `SOFT_KILL_EW_JAM` remains accessible via `[5]` or inline button in Inspector/Assets/ContextMenu without conflicting with `1-4`).
- `OperatorAuditEntry`:
  - `{ id: string; timestampIso: string; simTimeSec: number; action: "ARM" | "CONFIRM" | "DISARM" | "AUTO_DISARM" | "ROE_VETO" | "RED_TEAM_MUTATION"; trackId?: number; effector?: EffectorAction; nodeId?: NodeId; authorized: boolean; reason: string; operatorMode: "STANDARD" }`
- `TrackHistoryFrame`:
  - `{ simTimeSec: number; tracks: FusedTrack[]; nodes: NodeStateSnapshot[]; interceptors: InterceptorSnapshot[]; events: TimelineTickEvent[] }`
- `TimelineTickEvent`:
  - `{ id: string; simTimeSec: number; kind: "DETECTION" | "CUSUM_CHANGE" | "ROE_VETO" | "ENGAGEMENT" | "REGIME"; trackId?: number; label: string; severity: "info" | "caution" | "critical" }`
- `NotificationTier`: `"critical" | "warning" | "info"`
- `PipCorner`: `"bottom-right" | "bottom-left" | "top-right" | "top-left"`
- `PerfTier`: `0 | 1 | 2 | 3 | 4` (`0`: 2048 particles, `1`: 1024 particles, `2`: 512 particles, `3`: ghost sampling, `4`: 15 fps PiP; any tier `> 0` activates navbar `PERF` badge).

### M1 (`c2Store.ts`) ↔ M2 (`BattlefieldSimulation` & AI Routes)
- `BattlefieldSimulation.recordHistoryFrame()` captures snapshots at `5 Hz` across a `60s` ring buffer (`300` frames) and exposes `getSnapshotAtOffsetSec(offsetSec: number)` for `offsetSec ∈ [-60, 0]`, plus `getTrackHistoryTrail(trackId: number, windowSec = 30)` returning `{ x, y, z, timeSec, coasting: boolean }[]`.
- `BattlefieldSimulation.recordAuditEntry(entry)` appends to an unbounded `auditTrail: OperatorAuditEntry[]` (also returned by `getAuditTrail()` and serialized in `exportIntelligenceReport()` and `generateCotXml(..., auditTrail)`).
- `AiSourceSchema` in `src/engine/schemas.ts` is `z.enum(["gemini", "nvidia-nim", "deterministic-fallback"])`.
- `TriageDecisionSchema`, `AssessApiResponseSchema`, and `WhatIfPerturbationSchema` include backward-compatible optional/defaulted `generatedAtIso`, `confidence`, `conformalCoverage`, `counterfactualFlip`, and `citations` fields so existing API callers and tests remain valid while v5.1 UI renders `AI` tag, timestamp, conformal/confidence, flip condition, and interactive `Evidence` row links.
- AI provider precedence on `/api/triage`, `/api/assess`, `/api/whatif`: if `GEMINI_API_KEY` is configured -> Gemini (`@google/genai`) -> fallback to NVIDIA NIM (`NVIDIA_NIM_API_KEY`) -> fallback to deterministic `RULE-BASED` (`deterministic-fallback`); or if only NIM key is present -> NIM -> deterministic fallback. Never throws.

### M1 (`c2Store.ts`) ↔ M3 (`TacticalArena.tsx`)
- `TacticalArena` reads `ArenaProps` / Zustand selectors without forcing React re-renders during 60fps animation:
  - `snapshotRef`: live or scrubbed `ArenaSnapshot` (including historical trail segments with `coasting` flag, belief cloud particles capped `<= 55%` opacity, predicted path + 5s pips + numbered MCTS branches, active highlighted sensor cone `highlightedSensorNodeId`, `timelineMode: "LIVE" | "HISTORICAL" | "PREDICTED" | "WHAT-IF"`).
  - `pipLayout`: `{ corner: PipCorner; expanded: boolean; minimized: boolean; mode: PipMode }` -> `TacticalArena` computes exact `setViewport` / `setScissor` coordinates from canvas dimensions (`320×180` or expanded) and skips PiP render when `minimized === true` or throttles to 15 fps when `perfTier >= 4`.
  - Callbacks emitted to Zustand store: `onSelectEntity`, `onMultiSelectEntities`, `onHoverEntity` (120ms debounced), `onContextMenuRequest` (`screenX, screenY, hitEntity?, worldPos?`), `onWebGlContextLost(lost: boolean)`, `onPerfTierChange(tier: PerfTier, fps: number)`.
  - Camera actions: `flyToEntity` (`400ms` ease-out cubic, instant cut when `prefers-reduced-motion: reduce`), `resetOverview` (`Home`).

### M4 (UI Shell) ↔ M1 / M2 / M3
- `C2Dashboard.tsx` drives the 20 Hz simulation tick in a single loop, pushes `arenaSnapshotRef.current` at 20 Hz, updates countdown store slice at `10 Hz`, and updates text/table/inspector store slice at `4 Hz`.
- All user-visible strings route through `src/i18n/strings.ts` and `src/utils/formatters.ts` (`Intl.NumberFormat('en-IN')`).
- UI shell client bundle size (excluding `three`) is checked after `npm run build` and must stay `< 250 KB` gzipped.

## Code Layout
```
dashboard/
├── PROJECT.md
├── TEST_INFRA.md                  # E2E Testing Track
├── TEST_READY.md                  # E2E Testing Track
├── playwright.config.ts           # E2E Testing Track / Verification
├── package.json
├── next.config.ts
├── samples/dronerf_sample_raid.csv
├── src/
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── api/{triage,assess,whatif,predict-intent,classify,environment}/route.ts
│   ├── styles/tokens.css          # M1: bp6-dark v5.1 token ramp, scrims, reduced-motion
│   ├── types/v51.ts               # M1: shared v5.1 domain/UI contracts
│   ├── i18n/strings.ts            # M1: externalized UI string table (en-IN / hi-ready)
│   ├── utils/
│   │   ├── formatters.ts          # M1: Intl.NumberFormat('en-IN') & coord/time formatters
│   │   └── telemetry.ts           # M1: UX session telemetry tracker
│   ├── store/c2Store.ts           # M1: Zustand store
│   ├── engine/                    # M2 (Wasm & shield_kernel.* untouched)
│   │   ├── historyBuffer.ts
│   │   ├── geminiClient.ts
│   │   ├── battlefieldSim.ts
│   │   ├── cotExporter.ts
│   │   ├── schemas.ts
│   │   ├── nvidiaNim.ts
│   │   ├── fallbackPredictor.ts
│   │   └── ...
│   └── components/
│       ├── TacticalArena.tsx      # M3
│       ├── Shaders.ts             # M3
│       ├── MilStd2525d.ts         # M3
│       ├── C2Dashboard.tsx        # M4
│       ├── chrome/                # M4: ModeStrip, TopNavbar, ToolRail
│       ├── drawers/               # M4: LayersDrawer, AssetsDrawer, DataDrawer, AnalyticsDrawer, RedTeamDrawer
│       ├── inspector/             # M4: EntityInspector, OverviewTab, EvidenceTab, TimelineTab, ProvenanceTab, EffectorFooter
│       ├── dock/                  # M4: BottomDock, TimelineScrubber, WhatIfBar, MapLegend
│       └── overlays/              # M4: OmnibarModal, ContextMenuOverlay, HotkeysDialog, NotificationLayer, TacticalSummaryTable, PipPodOverlay, WebGlRecoveryBanner
└── tests/
    ├── shield.test.ts             # Preserved + extended (M2)
    ├── wasmKernel.test.ts         # Preserved (M2)
    ├── apiAndSchemas.test.tsx     # Migrated & extended (M4)
    └── e2e/                       # Playwright E2E, contrast, grayscale, a11y, perf (E2E Track)
```
