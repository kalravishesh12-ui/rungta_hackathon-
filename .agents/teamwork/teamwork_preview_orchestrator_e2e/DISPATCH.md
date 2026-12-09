# Dispatch Assignment: E2E Testing Track Orchestrator

- **Archetype**: `teamwork_preview_orchestrator` (E2E Testing Track Orchestrator)
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_orchestrator_e2e`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Project Scope Document**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
- **Target Codebase**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`
- **Integrity Mode**: `demo`

## Scope (E2E Testing Track)
Create the comprehensive, requirement-driven, **opaque-box** E2E Playwright test suite for BHARAT-SHIELD v5.1 derived from `ORIGINAL_REQUEST.md` and `PROJECT.md § Feature Inventory` (F1–F20), NOT from implementation internals.

1. **Test Infrastructure (`TEST_INFRA.md`, `playwright.config.ts`)**:
   - Create `dashboard/TEST_INFRA.md` following the Project Pattern `TEST_INFRA.md` template.
   - Create `dashboard/playwright.config.ts` configured for `http://127.0.0.1:3000` with `webServer` (`npm run build && npm run start` or `npm run dev`), Chromium desktop `1920×1080` + responsive viewports (`>=2560`, `1366×768`, `1024×768`, `800×900`), and cached `%LOCALAPPDATA%\ms-playwright` browser compatibility (check `npx --no-install playwright --version` `1.65.2`).
   - NOTE: Do NOT run `npm install` or modify `dashboard/package.json` — Milestone M1 owns `package.json` and is installing `@playwright/test` concurrently. Write clean TypeScript specs under `tests/e2e/`.

2. **4-Tier Test Suite (`tests/e2e/`)**:
   Follow the Test Case Design Methodology strictly across all `N = 20` inventoried features (`F1..F20`), targeting at least:
   - **Tier 1 (Feature Coverage, >= 5 per feature -> >= 100 checks/cases)**: Initial 5-zone full-bleed load & central 60% unobstructed check, top Navbar controls/popovers, left rail drawers (`L/A/D/Y/R`) & single-drawer rule, PiP pod drag/expand/minimize, `⌘K` Omnibar, ContextMenu, polymorphic Entity Inspector tabs (`Overview`, `Evidence`, `Timeline`, `Provenance`), arm-then-confirm effectors + ROE vetoes, CoT XML + JSON audit trail export, `−60s..+15s` timeline + `"Return to LIVE"`, What-If bar, MIL-STD-2525D symbology + Legend, Gemini/NIM/`EDGE-ONLY` `RULE-BASED` fallback (zero layout shift), stale/degraded/WebGL-loss states, 3-tier notifications, Tactical Summary table, `en-IN` formatting, telemetry.
   - **Tier 2 (Boundary & Corner Cases, >= 5 per feature)**: Empty tracks, >40 objects decluttering, timeline extremes (`−60s`, `0s`, `+15s`), 4s arm timeout / `Esc` disarm / mid-arm ROE veto auto-disarm, malformed CSV upload in Data drawer (`samples/dronerf_sample_raid.csv` vs invalid CSV), `EDGE-ONLY` offline mode, viewport boundaries (`2560`, `1920`, `1366`, `1024`, `<1024`), `>2×` staleness threshold (`◆`), critical notification rate-limit (`<= 1 per 3s`).
   - **Tier 3 (Cross-Feature Combinations, >= 20 pairwise cases)**: Map click -> Inspector `Evidence` -> `"Show on map"` cone -> Arm `1..4` -> `Enter` -> CoT XML audit export; `⌘K` Omnibar -> Track -> Timeline scrub `−30s` -> `"Return to LIVE"`; Red-Team `Dialog` mutation -> CUSUM `◆` -> Warning toast -> Notification Center export; `EDGE-ONLY` + What-If + `Scene: Day/Night`.
   - **Tier 4 (Real-World Application Scenarios, >= 10 E2E scenarios)**:
     1. Full operator keyboard-only + screen-reader DOM workflow (select track -> `Evidence` tab -> arm & confirm effector -> scrub timeline -> `Layers` (`L`) -> preview & export CoT XML via `Data` (`D`) -> Tactical Summary table select).
     2. Automated WCAG 2.2 AA contrast audit verifying all text/background token pairs achieve `>= 4.5:1` (including worst-case bright FLIR canvas scrims).
     3. Automated Playwright grayscale / color-blindness screenshot check (`filter: grayscale(100%)` / emulation) confirming every semantic accent (`Hostile`, `Civil`, `Predict`, `Caution`, `Unknown`) remains unambiguously distinguishable by MIL-STD-2525D glyph/outline/hatch/label without color.
     4. `1920×1080` performance benchmark verifying smooth rendering + active degradation ladder (`PERF` chip) and `< 250 KB` gz UI shell bundle budget verification script/check.
     5. DroneRF sample CSV drag-and-drop raid ingest (`dashboard/samples/dronerf_sample_raid.csv`) + bird ROE veto check + audit export.
     6. `SEAD_RAID`, `BLINDED_RADAR`, `DARK_SWARM`, `SATURATION_WAVE` Red-Team scenarios with Blueprint `Dialog` confirmation.
     7. `prefers-reduced-motion` behavioral check + responsive layout across viewports.

3. **Coordination (`TEST_READY.md`)**:
   - Publish `dashboard/TEST_READY.md` following the Project Pattern `TEST_READY.md` template once the test infrastructure and Tiers 1–4 specs are written, lint-clean, and verified (note: tests will naturally execute against the v5.1 app in Milestone M5 once M4 completes, so verify spec syntax/typecheck/lint/structure cleanly and run a dry-run `--list` check with Playwright!).

## Exclusive Write Ownership
ONLY create/modify: `TEST_INFRA.md`, `TEST_READY.md`, `playwright.config.ts`, `tests/e2e/**`.
Do NOT modify `package.json` or any `src/` files.

## Process Requirements
Follow Project Pattern strictly (`Assess -> Decompose or 2B Iteration Loop` using `teamwork_preview_test_writer` / `teamwork_preview_explorer` / `teamwork_preview_reviewer` / `teamwork_preview_challenger` / `teamwork_preview_auditor`).
Pass `ORIGINAL_REQUEST.md` and `PROJECT.md` to every subagent. Include MANDATORY INTEGRITY WARNING in worker/test-writer prompts.
Send completion summary + `handoff.md` path to `4e011f96-6fcb-4377-938f-63b4e4409389`.
