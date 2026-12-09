# Dispatch Assignment — explorer_m1_r2_1

- **Agent Type:** `teamwork_preview_explorer`
- **Working Directory:** `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_r2_1`
- **Parent Conversation ID:** `68e3ae3f-a60a-4886-8129-1fa85206f17f`
- **Milestone:** M1 Iteration 2 (Remediation Analysis — Store & Telemetry)

## Mandatory Reads
1. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md` (verbatim requirements)
2. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
3. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_challenger_m1_2\handoff.md`
4. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_reviewer_m1_1\handoff.md`
5. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_auditor_m1_1\handoff.md`
6. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\tests\_challenger_m1_1_probe.test.ts`

## Objective
Investigate `dashboard/src/utils/telemetry.ts`, `dashboard/src/store/c2Store.ts`, `dashboard/src/types/v51.ts`, `dashboard/tests/v51Foundation.test.ts`, and `dashboard/tests/_challenger_m1_1_probe.test.ts` to produce a concrete, safe remediation strategy for M1 Worker 2 covering:
1. Unifying the clock source (`Date.now()` vs `performance.now()`) across `telemetry.ts` (`getNowMs()`, `sessionStartedAtMs`) and `c2Store.ts` (`selectEntity`, `armEffector`, `toggleDrawer`, `acknowledgeNotification`, etc.), plus guarding `recordAlertAck` against non-finite `appearedAtMs`.
2. `c2Store.ts` arm/veto/timeline/jump-guard edge cases identified by `auditor_m1_1`, `reviewer_m1_1`, and `_challenger_m1_1_probe.test.ts`:
   - Zeroing `countdown.armedRemainingMs: 0` (and emitting `DISARM` if replacing a previously armed effector, or documenting exact contract) when `armEffector` hits ROE veto or invalid track while another effector is armed.
   - Guarding `setTimelineOffsetSec` against `NaN`/`Infinity`.
   - Checking `evaluateEffectorRoe` resilience to `NaN` track coordinates and per-track vs battery-wide `collateralHouseId` handling.
   - Handling destroyed selected track (`targetStatusObs === 2`) in `syncTelemetrySlice` jump guard (`pendingTopThreat`) and `selectEntity(null)` vs `inspectorCollapsed` behavior.
3. Which valuable regression assertions from `tests/_challenger_m1_1_probe.test.ts` should be incorporated into `tests/v51Foundation.test.ts` before deleting the temporary `_challenger_m1_1_probe.test.ts` file.

## Scope Boundaries
- Read-only exploration ONLY. Do NOT edit source code or tests.
- Write `progress.md` and `handoff.md` in your working directory, and report completion via `send_message` to `68e3ae3f-a60a-4886-8129-1fa85206f17f`.
