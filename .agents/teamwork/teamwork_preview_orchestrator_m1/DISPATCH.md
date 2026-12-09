# Dispatch Assignment: Sub-Orchestrator M1 (Platform Foundation, Tokens, i18n & Zustand Store)

- **Archetype**: `teamwork_preview_orchestrator` (Sub-orchestrator)
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_orchestrator_m1`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Project Scope Document**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
- **Target Codebase**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`
- **Integrity Mode**: `demo`

## Scope (Milestone M1)
Implement the foundational platform layer for BHARAT-SHIELD v5.1 with ZERO breaking changes to existing v5.0 components/tests (`npm test` 60/60, `npm run lint`, and `npm run build` must all pass cleanly at M1 completion):

1. **Dependencies (`package.json`, `package-lock.json`)**:
   - Install `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, and `@playwright/test` (note: `npx --no-install playwright --version` is `1.65.2` and `%LOCALAPPDATA%\ms-playwright` already has cached Chromium `1243`/`1255` — match or configure cleanly so no browser download failure occurs).
   - Verify React `19.3.1` + Next.js `16.5.1` Turbopack compatibility.
   - Configure `next.config.ts` (`experimental.optimizePackageImports: ["@blueprintjs/core", "@blueprintjs/icons", "@blueprintjs/select"]` or equivalent tree-shaking so UI shell stays `< 250 KB` gz excluding `three`).

2. **Blueprint Dark Theme & v5.1 CSS Token Ramp (`src/styles/tokens.css`, `src/app/globals.css`, `src/app/layout.tsx`)**:
   - Update `src/app/layout.tsx` to include a Devanagari-capable font stack (`Noto_Sans_Devanagari` alongside `Geist` and `Geist_Mono` via `next/font/google` or clean CSS font fallback) and update title/metadata to `BHARAT-SHIELD v5.1`.
   - Import Blueprint v6 CSS (`@blueprintjs/core/lib/css/blueprint.css`, `@blueprintjs/icons/lib/css/blueprint-icons.css`, `@blueprintjs/select/lib/css/blueprint-select.css`) without breaking existing Tailwind v4 utilities.
   - Define `bp6-dark` v5.1 dark-gray CSS token overrides in `src/styles/tokens.css`:
     - `--bg-canvas: #111418`, `--surface-rail`, `--surface-card`, `--surface-popover`, `--surface-hover`
     - Solid text tokens `#E5E8EB`, `#ABB3BF`, `#8F99A8`, `#738091` (verify WCAG 2.2 AA `>= 4.5:1` contrast on all surfaces and worst-case FLIR scrims)
     - 30px / 24px control heights, `2px` border radius, `tabular-nums` monospace numerals, `24px` canvas gradient scrims
     - Semantic accents + `--border-active` `2px` focus rings
     - `@media (prefers-reduced-motion: reduce)` disabling animations/transitions/shimmer/pulse.

3. **Shared Types, i18n, Formatters & UX Telemetry (`src/types/v51.ts`, `src/i18n/strings.ts`, `src/utils/formatters.ts`, `src/utils/telemetry.ts`)**:
   - Define `src/types/v51.ts` matching `PROJECT.md § Interface Contracts` (`SelectedEntity`, `ArmableEffectorKey`, `OperatorAuditEntry`, `TrackHistoryFrame`, `TimelineTickEvent`, `NotificationItem`, `NotificationTier`, `PipCorner`, `PipLayoutState`, `PerfTier`, `LayerVisibilityState`, `SystemHealthState`, `SourceFreshness`).
   - Create `src/i18n/strings.ts` with externalized UI strings (en-IN ready for Hindi locale switching, including sample Hindi labels/fallback support) and `src/utils/formatters.ts` using `Intl.NumberFormat('en-IN')` for INR costs and tabular numeric/coordinate/timestamp formatting.
   - Create `src/utils/telemetry.ts` instrumenting session UX metrics (`time-to-select`, `time-to-first-action`, `panel-opens`, `alert-ack-latency`).

4. **Zustand Global Store (`src/store/c2Store.ts`)**:
   - Single-source-of-truth Zustand store covering:
     - Polymorphic selection (`selectedEntity`, `multiSelectedEntities`, `pinnedEntity`, `selectEntity`, `toggleMultiSelect`, `setMultiSelect`, `pinEntity`, `clearSelection`)
     - Auto-selection jump guard (`autoSelectedBanner`, `pendingTopThreatId`, `applyAutoSelectionOnInit`, `notifyTopThreatChange` without jumping!)
     - 4s arm-then-confirm state machine (`armedEffector`, `armEffector`, `confirmArmedEffector`, `disarmEffector`, `autoDisarmIfVetoed`, `auditTrail` entries)
     - Single-open 320px left rail drawer (`activeDrawer`: `null | "layers" | "assets" | "data" | "analytics" | "redteam"`)
     - Entity Inspector state (`inspectorCollapsed`, `inspectorTab`: `"overview" | "evidence" | "timeline" | "provenance"`, `highlightedSensorNodeId`)
     - Bidirectional timeline (`timelineOffsetSec` in `[-60, 15]`, `isPlaying`, `whatIfActive`, `returnToLive`)
     - PiP layout (`corner`, `expanded`, `minimized`, `mode`, `dazzleStatus`)
     - 3-tier coalescing notifications (`Critical` <= 1 per 3s persistent assertive, `Warning` 6s, `Info` 4s, Notification Center history + JSON export)
     - System modes & health (`edgeOnly`, `sceneLighting`: `"DAY" | "NIGHT"`, `opticalMode`, `muted`, `perfTier`, `fps`, `webGlContextLost`, `sourceFreshness`, `degradedSensors`)
     - Throttled HUD snapshot slices (`countdownState` for 10 Hz, `telemetryTextState` for 4 Hz).

5. **Unit Tests**:
   - Add unit tests (e.g. `tests/v51Foundation.test.ts`) verifying Zustand selection/jump-guard, arm-then-confirm 4s timeout & ROE veto auto-disarm, 3-tier notification coalescing (<=1 critical per 3s), `Intl.NumberFormat('en-IN')` formatters, and contrast ratios of CSS token pairs (`>= 4.5:1`).

## Exclusive Write Ownership
ONLY modify/create: `package.json`, `package-lock.json`, `next.config.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/styles/tokens.css`, `src/types/v51.ts`, `src/i18n/strings.ts`, `src/utils/formatters.ts`, `src/utils/telemetry.ts`, `src/store/c2Store.ts`, `tests/v51Foundation.test.ts`.
Do NOT edit `src/components/*`, `src/engine/*`, `src/app/api/*`, or existing tests (`tests/shield.test.ts`, `tests/wasmKernel.test.ts`, `tests/apiAndSchemas.test.tsx`).

## Process Requirements
Follow Project Pattern 2B strictly (you may assess M1 fits one Explorer->Worker->Reviewer->Challenger->Auditor cycle):
- Record `BRIEFING.md`, `progress.md`, `GATE_STATUS.md` in your working directory.
- Pass `ORIGINAL_REQUEST.md` and `PROJECT.md` paths to all subagents.
- Include the MANDATORY INTEGRITY WARNING verbatim in the Worker prompt.
- Require `npm test`, `npm run lint`, and `npm run build` verification in Worker & Reviewer reports.
- Do NOT advance without a `CLEAN` Forensic Auditor verdict and `APPROVE` from all Reviewers & Challengers.
- Update `PROJECT.md` M1 status when done and send concise completion message with path to your `handoff.md` to `4e011f96-6fcb-4377-938f-63b4e4409389`.
