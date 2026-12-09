# Dispatch Assignment: M1 Worker (`teamwork_preview_worker`)

- **Role**: M1 Platform Foundation Worker (`teamwork_preview_worker`)
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_worker_m1_1`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request (MANDATORY to read)**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Project Scope (MANDATORY to read)**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
- **Explorer & Spec Miner Reports (MANDATORY to read)**:
  - `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_1\handoff.md`
  - `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_2\handoff.md`
  - `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_spec_miner_m1_3\handoff.md`
- **Target Codebase**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`

## Mandatory Integrity Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_preview_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Objective & Exact Deliverables
Implement Milestone M1 cleanly in `dashboard/` while keeping all 60 existing Vitest tests, ESLint, and Next.js production build green:

1. **Install Dependencies (`package.json`, `package-lock.json`)**:
   - Run in `dashboard/`:
     - `npm install @blueprintjs/core@^6.24.0 @blueprintjs/icons@^6.17.0 @blueprintjs/select@^6.4.6 zustand@^5.1.0 @google/genai@^3.8.0`
     - `$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"; npm install -D @playwright/test@1.65.2` (pin `@playwright/test` to `1.65.2` matching cached `chromium-1255` in `%LOCALAPPDATA%\ms-playwright`, and verify `npx playwright --version`).
2. **Next.js Config (`next.config.ts`)**:
   - Keep `cacheComponents: true`, `partialPrefetching: true`, and `turbopack.rules`, and add `experimental.optimizePackageImports: ["@blueprintjs/core", "@blueprintjs/icons", "@blueprintjs/select", "zustand"]`.
3. **Fonts & Dark Root (`src/app/layout.tsx`)**:
   - Load `Geist`, `Geist_Mono`, and `Noto_Sans_Devanagari` (`subsets: ["devanagari"]`, `display: "swap"`, `preload: false`, `variable: "--font-devanagari"`).
   - Import `@blueprintjs/icons/lib/css/blueprint-icons.css` before `./globals.css` (and verify Turbopack build handles `.woff2` URLs cleanly).
   - Set `data-bp-color-scheme="dark"` and `bp6-dark` on `<html>` and `<body>`. Update title/metadata to `BHARAT-SHIELD v5.1`.
4. **Blueprint v6 + Tailwind v4 Cascade & v5.1 Token Ramp (`src/app/globals.css`, `src/styles/tokens.css`)**:
   - Implement exact CSS layering per `explorer_m1_1` (`@layer theme, base, blueprint, components, utilities;`, `@import "tailwindcss";`, `@import "@blueprintjs/core/lib/css/blueprint.css" layer(blueprint);`, `@import "@blueprintjs/select/lib/css/blueprint-select.css" layer(blueprint);`, `@import "../styles/tokens.css";`). If Turbopack rejects `@import "..." layer(blueprint)` during `npm run build`, switch to the `layout.tsx` import fallback documented in `explorer_m1_1` Caveat 1 while keeping `tokens.css` overrides winning over `.bp6-dark` `@supports (color: oklch(from ...))`.
   - Implement every exact token & contrast floor from `spec_miner_m1_3`:
     - `--bg-canvas: #111418`, `--surface-rail: rgba(17, 20, 24, 0.94)`, `--surface-card: rgba(28, 33, 39, 0.94)`, `--surface-popover: rgba(37, 42, 49, 0.97)`, `--surface-hover: #2F343C`
     - Solid text tokens `--text-primary: #E5E8EB`, `--text-secondary: #ABB3BF`, `--text-tertiary: #8F99A8`, `--text-muted: #738091` (solid `#111418`/disabled only)
     - Shade-5 semantic card text tokens (`#FA999C`, `#72CA9B`, `#8ABBFF`, `#FBB360`, `#FBD065`) + shade-4 stroke tokens
     - `24px` canvas gradient scrim utilities (`.scrim-edge-top`, `.scrim-edge-bottom`, `.scrim-edge-left`, `.scrim-edge-right`)
     - `--control-height: 30px`, `--control-height-sm: 24px`, `--control-height-lg: 40px`, `--bp-surface-border-radius: 2px`
     - `--border-active: #4C90F0` `2px` `:focus-visible` rings + `.bp6-dark .bp6-tooltip` dark override (no light tooltip inversion!)
     - `.tabular-nums` utility and `@media (prefers-reduced-motion: reduce)` suppressing `.bp6-skeleton` shimmer, transitions, and animations (`--bp-emphasis-motion-reduced: 1`).
5. **Shared Types, i18n, Formatters, Telemetry & Zustand Store**:
   - Implement `src/types/v51.ts` (including `SENSOR_CATALOG`, `MIL_STD_2525D_SPEC` constants from `spec_miner_m1_3`, `EFFECTOR_HOTKEY_MAP`, and all contracts from `explorer_m1_2` & `PROJECT.md`).
   - Implement `src/i18n/strings.ts` (`en-IN` and Devanagari `hi` externalized strings + `t()`).
   - Implement `src/utils/formatters.ts` (`Intl.NumberFormat('en-IN')` + coordinate/time/distance formatters).
   - Implement `src/utils/telemetry.ts` (`UxTelemetryTracker`, `uxTelemetry`, `window.__BHARAT_SHIELD_TELEMETRY__`).
   - Implement `src/store/c2Store.ts` (`createC2Store`, `useC2Store`, `evaluateEffectorRoe`, 10 Hz / 4 Hz slices, polymorphic + Shift multi-select, auto-select jump guard, 4s arm-then-confirm + ROE veto auto-disarm + audit trail, 3-tier coalescing notifications with 3s critical cap, single-open drawer + `handleEscape()` layer-peel, timeline `[-60, 15]`, PiP layout, health/staleness, perf state).
6. **Foundation Unit Tests (`tests/v51Foundation.test.ts`)**:
   - Test `c2Store` (selection, jump guard, multi-select, 4s arm/confirm/timeout/Esc/mid-arm ROE auto-disarm, audit trail, 3-tier notification coalescing & 3s critical cap, 10 Hz/4 Hz slices, timeline clamping), `formatters` (`en-IN`), `strings` (`en-IN` & `hi`), `telemetry`, and programmatic WCAG 2.2 AA contrast verification (`>= 4.5:1`) for all `tokens.css` pairs over solid `#111418` and worst-case FLIR `#FFF5B8` / `#FFFFFF`.

## Exclusive Write Ownership
ONLY create/modify: `package.json`, `package-lock.json`, `next.config.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/styles/tokens.css`, `src/types/v51.ts`, `src/i18n/strings.ts`, `src/utils/formatters.ts`, `src/utils/telemetry.ts`, `src/store/c2Store.ts`, `tests/v51Foundation.test.ts`.
Do NOT modify `src/components/*`, `src/engine/*`, `src/app/api/*`, or existing tests (`tests/shield.test.ts`, `tests/wasmKernel.test.ts`, `tests/apiAndSchemas.test.tsx`).

## Verification & Output Requirements
- Run `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`, and `npx playwright --version` in `dashboard/`, plus check that `node_modules/@blueprintjs/core/lib/css/blueprint.css` matches expectations.
- Maintain `progress.md` in your working directory with `Last visited: <UTC timestamp>`.
- Write `handoff.md` in your working directory documenting all created/modified files, exact commands run, and full output/results.
- Send concise summary + `handoff.md` path via `send_message` to `4e011f96-6fcb-4377-938f-63b4e4409389`.
