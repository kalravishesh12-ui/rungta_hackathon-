# Dispatch Assignment — spec_miner_e2e_1

- **Agent Type:** `teamwork_preview_spec_miner`
- **Working Directory:** `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_spec_miner_e2e_1`
- **Parent Conversation ID:** `68e3ae3f-a60a-4886-8129-1fa85206f17f`
- **Milestone:** E2E Testing Track — Phase 0 Spec Mining & `TEST_INFRA.md` Blueprint

## Mandatory Reads
1. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md` (verbatim requirements — authoritative source)
2. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md` (Feature Inventory F1–F20, Interface Contracts, Code Layout)
3. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\samples\dronerf_sample_raid.csv`
4. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\package.json` & `dashboard\src\app\api\*` & `dashboard\tests\apiAndSchemas.test.tsx`

## Objective
Perform requirement-driven, opaque-box specification mining for the BHARAT-SHIELD v5.1 E2E Testing Track so that `TEST_INFRA.md` and the 4-tier Playwright E2E suite can be constructed independently of implementation internals:
1. Map all 20 features (`F1`–`F20` in `PROJECT.md`) back to exact user requirements in `ORIGINAL_REQUEST.md` (R1–R5 + Acceptance Criteria).
2. Design the 4-Tier opaque-box test catalog satisfying the Project Pattern minimum thresholds (`N = 20` features):
   - **Tier 1 (Feature Coverage):** `>= 5` test cases per feature (`>= 100` total) — happy-path equivalence classes using simplest observable verification channels (DOM role/aria/label, URL/API response, canvas/WebGL presence, computed styles).
   - **Tier 2 (Boundary & Corner Cases):** `>= 5` test cases per feature (`>= 100` total) — limits, empty/max inputs, stale `> 2x`, 4000ms arm expiry, `−60s..+15s` bounds, viewport breakpoints (`>=2560`, `1920`, `1366`, `1024`, `<1024`), negative/invalid CSV & malformed input handling.
   - **Tier 3 (Cross-Feature Pairwise Combinations):** `>= 20` test cases covering major feature pairs sharing state/data/control flow (e.g., `⌘K` Omnibar + Entity Inspector + Effector Arming, Timeline Scrub + What-If + ROE Veto, Red-Team Sabotage + Sensor Staleness + Notifications, `EDGE-ONLY` + AI Brief + Evidence Highlight, PiP Pod + Day/Night Optical Mode + Dazzle).
   - **Tier 4 (Real-World Application Scenarios):** `>= 10` realistic end-to-end operator workflows (`max(5, N/2) = 10`), including full keyboard-only + screen-reader workflow, CoT XML + JSON audit trail export verification, `dronerf_sample_raid.csv` drag-and-drop replay, multi-track threat prioritization & arm-confirm engagement, and 1080p performance benchmark + active `PERF` degradation ladder.
3. Specify exact automated audit harnesses required by Acceptance Criteria:
   - Automated WCAG 2.2 AA contrast audit (`>= 4.5:1` even over `#FFF5B8` / `#FFFFFF` FLIR canvas scrims).
   - Automated Playwright grayscale / desaturated screenshot & symbology check confirming `Hostile`, `Civil`, `Predict`, `Caution`, `Unknown` remain distinguishable by MIL-STD-2525D glyph/outline/hatch/label.
   - Automated central-60% unobstructed canvas geometry assertion at `1920×1080` on initial load (only 5 chrome zones visible).
   - Automated Playwright keyboard-only + ARIA/DOM accessibility audit (`Skip to track list` Tactical Summary table, `1–4` + `Enter`, `L/A/D/Y/R`, `⌘/Ctrl+K`, `Esc` layer-peel, `aria-describedby` on ROE-vetoed buttons).
   - Automated `1920×1080` performance & `< 250 KB` gz non-Three.js bundle budget check.
4. Recommend concrete `playwright.config.ts` settings, directory layout under `dashboard/tests/e2e/`, stable user-facing selectors (ARIA roles, accessible names, labels, Blueprint classes — NO implementation-private test IDs unless explicitly documented as accessibility/semantic contracts), and a single test runner command.

## Scope Boundaries
- Read-only specification mining ONLY. Do NOT edit `dashboard/` files.
- Write `progress.md` and `handoff.md` in your working directory, and report completion via `send_message` to `68e3ae3f-a60a-4886-8129-1fa85206f17f`.
