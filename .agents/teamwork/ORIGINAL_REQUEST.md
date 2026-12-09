# Original User Request

## 2026-12-09T03:56:17Z

Upgrade the existing BHARAT-SHIELD Next.js + Three.js tactical Counter-UAS dashboard in-place from its current 3-column HUD to **BHARAT-SHIELD v5.1**, a Palantir Gotham / Blueprint-style full-bleed (`100vw × 100vh`) spatial WebGL2 interface with floating translucent dark Blueprint surfaces, redundant MIL-STD-2525D symbology, a 360px tabbed Entity Inspector, a bidirectional `−60s … +15s` timeline with What-If wargaming, a `⌘/Ctrl+K` Omnibar, arm-then-confirm effectors, AI transparency across Gemini (`@google/genai`) and NVIDIA NIM with deterministic fallback, WCAG 2.2 AA accessibility, and automated unit + Playwright browser verification.

Working directory: c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard
Integrity mode: demo

## Explicit User-Specified Technical Constraints
- **UI Framework & State:** Install and use Blueprint v6 (`@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`) for native React 19 support with Blueprint dark theme (`bp6-dark`) overridden exclusively by the v5.1 dark-gray CSS token ramp (`--bg-canvas` `#111418`, `--surface-rail`/`card`/`popover`/`hover`, solid text tokens `#E5E8EB`, `#ABB3BF`, `#8F99A8`, `#738091`, 30px/24px controls, 2px radius, tabular monospace numerals, and 24px canvas gradient scrims), paired with `zustand` for single-source-of-truth global selection state.
- **Map Symbology:** Authoritative **MIL-STD-2525D** frames (diamond hostile, rectangle friendly, circle/square civil, quatrefoil unknown) combined with redundant non-color encodings (Hostile `▲` solid outline, Civil `●` + `🔒 WEAPONS LOCKED`, Prediction dashed blue 40% fill `PRED`, Caution `◆`/hatched amber `ROE`/`SHADOW`/`CHANGE`, Unknown `■` `UNK`).
- **Scope Decisions:** Dark-only UI (no light briefing theme), single-operator mode (no multi-operator cursors), standard operational mode (no read-only Briefing Mode toggle), and export the operator action & ROE audit trail inside CoT XML and JSON report exports.
- **AI Providers:** Support both `@google/genai` (Gemini) and existing NVIDIA NIM routes (`NVIDIA_NIM_API_KEY`) for triage, tactical assessment, and What-If parsing, automatically falling back to deterministic `RULE-BASED` summaries in `EDGE-ONLY` or offline conditions without layout shift.

## Requirements

### R1. Full-Bleed Spatial Chrome, Tool Rail & Floating Pods
- Replace the 3-column layout with a `100vw × 100vh` WebGL2 canvas and exactly **five initial on-screen elements** leaving the central 60% unobstructed:
  1. **4px fixed top mode strip** (`SIMULATION · EXERCISE` amber-neutral peripheral cue) + **36px compact top status Navbar** (wordmark, Raipur weather/IFF sector pill, `SIMULATION` badge, `⌘K` Omnibar trigger, interactive `CONFORMAL` and `COST-EXCHANGE` Tags with breakdown popovers, `EDGE-ONLY` toggle, `Scene: Day / Night` optical toggle, audio mute `[M]`, active `PERF` degradation badge when triggered, and Notification Center bell with count).
  2. **48px collapsed left icon rail** with 5 tooltip-labeled tools (`◫ Layers [L]`, `◎ Assets [A]`, `⇪ Data [D]`, `∿ Analytics [Y]`, `⚠ Red-Team [R]`), enforcing the single `320px` tool-panel drawer rule (`Esc` or clicking active icon closes; every panel footer shows a 1-line description and `"What does this show?"` link; Red-Team scenario/sabotage mutations require a Blueprint `Dialog` confirmation).
  3. **360px top-right Entity Inspector** (auto-focused on highest-threat track with an `Auto-selected` note; never jumps on re-ranking—shows `"New top threat: ... [Select]"` dock chip instead; collapses to 40px header when unselected).
  4. **Bottom dock (`max-w 760px`)** combining the bidirectional timeline and What-If bar.
  5. **Bottom-left Map Legend chip** (collapsed button on steady state, auto-expanded once on first launch to a 240px card documenting all MIL-STD-2525D frames, glyphs, hatches, dashes, scale bar, and compass).
- Add a **`320×180` scissored PiP targeting pod** (`setScissor()` inset in the single WebGL2 renderer) draggable between corners, expandable `[⤢]`, minimizable `[×]` to a `40px` chip, showing live FPV/boresight state, `RWR LOCK` / `EW` / `DAZZLE` chips, and textual dazzle announcement in the pod header.
- Add **`⌘/Ctrl+K` Omnibar** searching entities (tracks, nodes, houses, civil flights, sensors), layers, actions, and settings with recent items first, and **right-click `ContextMenu`** on objects and terrain (`Select`, `Focus camera`, `Show evidence`, `Pin`, `Copy coordinates`, `Measure from here`, plus Red-Team-only `Spawn flanker here` on empty terrain).

### R2. Object-Centric Entity Inspector & Safe Effector Workflow
- Implement global object selection across map click, Shift+click / Shift+drag multi-select, Assets table row, Evidence sensor link, Tactical Summary table, and Omnibar result—supporting **Track**, **Node**, **Civilian House**, **Civil IFF Flight**, **Sensor**, and **Multi-select** views in the 360px Entity Inspector.
- For tracks, provide a sticky header (`[Pin] [Collapse] [×]`), four tabs (**`Overview`** with Bayesian goal posterior bar chart, `10 Hz` breach countdown ± uncertainty, MCTS recommendation + outcome delta, ROE Callout, and AI brief; **`Evidence`** with per-sensor `[RAD][ACO][RF-0][EO]` rows, freshness/weights, and `"Show on map"` sensor cone highlight; **`Timeline`** with object events that jump the dock playhead on click; **`Provenance`** with tracker/classifier/conformal model versions, last-calibrated time, freshness, and operator audit log), and a sticky footer (`[1] Dazzle`, `[2] HEL`, `[3] VLS`, `[4] CIWS`).
- Replace single-keypress kinetic activation with an **arm-then-confirm** pattern: pressing `1–4` or clicking arms an effector for 4 seconds (`2px` ring, countdown, `ARMED: <EFFECTOR>` header badge, polite live-region announcement); `Enter`, second click, or `400ms` touch press-and-hold commits; `Esc` or timeout disarms; ROE vetoes never arm, display inline reason (`aria-describedby`), auto-disarm if a veto triggers mid-arm, and log every commit + ROE state to the exportable audit trail (included in CoT XML and JSON reports).

### R3. Bidirectional Timeline (`−60s … +15s`), Simulation History & 3D Symbology
- Maintain a simulation history ring-buffer (`−60s` to `0s`) alongside `0s … +15s` predictive rollouts so the bottom dock timeline scrubs smoothly across `−60s … +15s` with a `NOW` marker, event ticks (detections, CUSUM `◆`, ROE vetoes hatched amber), widening uncertainty band, `PREDICTED` / `WHAT-IF` distinct dashed scene rendering/badges, and a `"Return to LIVE"` button whenever off `NOW`.
- Update the Three.js scene (`TacticalArena` & `Shaders`) to support MIL-STD-2525D markers, 2px white selection halos + ground rings drawn above clouds, 120ms hover tooltips, 30s fading history trails (dotted during sensor-lost intervals), blue belief clouds capped at 55% opacity, dashed blue predicted paths with 5s timestamp pips + numbered MCTS branch previews, **amber** hatched viewshed radar-shadow polygons (replacing crimson), zoom/density decluttering above 40 visible objects, and smooth `400ms` ease-out camera fly-to only on explicit focus/selection-jump actions (`Home` resets to `OVERVIEW`).

### R4. AI Transparency, System States & 3-Tier Notifications
- Tag every Gemini/NIM AI output with an `AI` Tag and timestamp, cap inspector overview briefs to 2 lines with `"Expand"`, link cited measurements to `Evidence` rows (highlighting on hover), show model confidence/conformal coverage and counterfactual flip conditions, never auto-arm effectors from AI, and render `RULE-BASED` summaries cleanly when offline/`EDGE-ONLY`.
- Handle all system states explicitly without blocking spinners or silent failures: Blueprint `Skeleton` loading while LOD1 terrain renders immediately, per-source stale chips (`◆` amber past 2× interval + dotted object outline), `DEGRADED` down-weighted sensor rows, `EDGE-ONLY` cached timestamps, empty track state, inline panel errors with retry, and automatic WebGL context-loss recovery banner.
- Implement the 3-tier coalescing notification system (`Critical` persistent top-center assertive `Callout` ≤ 1 per 3s; `Warning` 6s polite toast + Notification Center; `Info` 4s polite toast) with exportable Notification Center history.

### R5. WCAG 2.2 AA Accessibility, Performance Budgets, i18n & Telemetry
- Enforce semantic landmarks (`<header>`, `<nav>`, `<main>`, `<aside>`, dock/live `role="region"`), visible `2px` `--border-active` focus rings, keyboard map (`⌘/Ctrl+K`, `Space`, `←/→` & `Shift+←/→` on slider, `Esc` layer-peel, `L/A/D/Y/R`, `V`, `N`, `M`, `Home`, `[/]`, `T`, `?` Hotkeys dialog, `1–4` + `Enter`), `>= 24×24` targets (`40×40` rail/effector buttons), and a hidden-until-focus `"Skip to track list"` **Tactical Summary** sortable accessible table mirroring selection/threat/ETA/ROE.
- Honor `prefers-reduced-motion` (cut camera instead of ease, disable shake/pulsing/shimmer), format currency/numbers via `Intl.NumberFormat('en-IN')` with Devanagari-capable font stack and externalized string table ready for Hindi, and instrument session UX telemetry (`time-to-select`, `time-to-first-action`, `panel-opens`, `alert-ack-latency`).
- Sustain 60 fps at `1920×1080` (2,048 particles, ≤ 40 tracks) with automatic graceful degradation (`2048 → 1024 → 512` particles → ghost sampling → 15 fps PiP) announcing a top-bar `PERF` chip; throttle inspector DOM updates to `4 Hz` text / `10 Hz` countdown; keep UI shell bundle `< 250 KB` gz excluding Three.js; and adapt cleanly across `>= 2560`, `1920`, `1366–1919`, `1024–1365`, and `< 1024` viewports.

## Verification Resources
- Existing Vitest suite in `dashboard/tests/` (`shield.test.ts`, `wasmKernel.test.ts`, `apiAndSchemas.test.tsx`) — preserve all C++ Wasm physics, EKF, TEWA, Zod, and API route contracts while migrating `apiAndSchemas.test.tsx` HUD assertions to v5.1 controls.
- Sample telemetry fixture in `dashboard/samples/dronerf_sample_raid.csv` for Data drawer drag-and-drop validation tests.

## Acceptance Criteria

### Functional & UX Verification (Unit + Headless Browser E2E)
- [ ] On initial load (`1920×1080`), only the 5 specified chrome zones are visible (`4px` strip, `36px` top bar, `48px` rail, `360px` inspector, bottom dock + collapsed Legend chip) and zero UI overlays obscure the central 60% of the viewport.
- [ ] Operator can select a track, inspect its Bayesian goal posterior, countdown, ROE status, and AI/rule-based recommendation in one view without opening a left drawer; selecting across map, Assets, Evidence, Tactical Summary, and `⌘K` Omnibar updates the single global selection.
- [ ] Bidirectional timeline spans `−60s` to `+15s`, displays `NOW` marker + event ticks, switches cleanly between historical trails, `PREDICTED`, and `WHAT-IF` overlays, and offers `"Return to LIVE"` when scrubbed away from `NOW`.
- [ ] Single keypress `1–4` only arms an effector for 4 seconds without firing; `Enter` or second click commits and writes to the audit trail (verified in exported CoT XML and JSON); ROE-vetoed buttons remain focusable and expose inline `aria-describedby` reasons.
- [ ] Every AI string displays an `AI` tag, timestamp, and interactive Evidence link; `EDGE-ONLY` mode switches cleanly to `RULE-BASED` fallback with zero layout shift.
- [ ] Stale data source (>2× interval) and degraded sensor conditions appear in UI indicators within 2 seconds.

### Accessibility, Visual Contrast, Symbology & Performance
- [ ] Automated contrast audit verifies all text/background token pairs achieve `>= 4.5:1` (`--text-muted` minimum) even against worst-case bright FLIR canvas scrims.
- [ ] Automated Playwright grayscale / color-blindness screenshot check confirms every semantic accent (`Hostile`, `Civil`, `Predict`, `Caution`, `Unknown`) remains unambiguously distinguishable by MIL-STD-2525D glyph/outline/hatch/label without color.
- [ ] Automated Playwright keyboard-only + screen-reader DOM test completes: select track → open `Evidence` tab → arm & confirm effector → scrub timeline → open `Layers` (`L`) → preview & export CoT XML via `Data` (`D`), plus navigate & select via the Tactical Summary table.
- [ ] `npm test`, `npm run lint`, and `npm run build` pass cleanly in `dashboard/`, UI shell gzipped bundle (excluding Three.js) stays `< 250 KB`, and headless browser benchmark at `1920×1080` verifies smooth rendering and active degradation ladder (`PERF` chip).
