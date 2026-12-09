# Dispatch Assignment — explorer_m1_r2_3

- **Agent Type:** `teamwork_preview_explorer`
- **Working Directory:** `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_r2_3`
- **Parent Conversation ID:** `68e3ae3f-a60a-4886-8129-1fa85206f17f`
- **Milestone:** M1 Iteration 2 (Remediation Analysis — Formatters & i18n Strings)

## Mandatory Reads
1. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md` (verbatim requirements)
2. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
3. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_challenger_m1_2\handoff.md`
4. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_reviewer_m1_2\handoff.md`

## Objective
Investigate `dashboard/src/utils/formatters.ts`, `dashboard/src/i18n/strings.ts`, `dashboard/tests/v51Foundation.test.ts`, and any callers/contracts across `dashboard/src/` to produce a concrete remediation strategy for M1 Worker 2 covering:
1. `formatWgs84(lat, lon)` range validation (`lat ∈ [-90, 90]`, `lon ∈ [-180, 180]`, finite check -> `"--"`).
2. Normalizing `-0` after rounding in `formatInr`, `formatInrCompact`, `formatNumberIn`, `formatPercent`, `formatDistanceM`, `formatSpeedMps`, `formatCountdownSec`, `formatSimOffsetSec` so values like `-0` or `-0.4` never render `"-₹0"`, `"-0"`, or `"-0 m"`.
3. Validating/clamping `decimals` in `formatNumberIn` (finite integer clamped to `[0, 20]`, defaulting safely on `NaN`) so `Intl.NumberFormat` never throws `RangeError`.
4. Rejecting non-ISO / ambiguous strings like `"1"` in `formatIsoTimeUtc` (requiring ISO-8601 date/time format) while keeping valid ISO timestamps working cleanly.
5. Guarding `t(key, params)` in `strings.ts` when an unknown key is passed at runtime with `params` (no `TypeError` on `undefined.replace`).

## Scope Boundaries
- Read-only exploration ONLY. Do NOT edit source code or tests.
- Write `progress.md` and `handoff.md` in your working directory, and report completion via `send_message` to `68e3ae3f-a60a-4886-8129-1fa85206f17f`.
