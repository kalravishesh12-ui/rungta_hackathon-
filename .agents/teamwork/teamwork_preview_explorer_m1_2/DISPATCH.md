# Dispatch Assignment: M1 Explorer 2 (Zustand Store, Shared Types, Formatters & Telemetry)

- **Role**: `teamwork_preview_explorer`
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_2`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Project Scope**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`

## Objective
Inspect `dashboard/src/engine/schemas.ts`, `dashboard/src/engine/tewaPolicy.ts`, `dashboard/src/engine/battlefieldSim.ts`, `dashboard/src/engine/terrain.ts`, `dashboard/src/components/C2Dashboard.tsx`, and `dashboard/src/components/IntelligenceRail.tsx` to design exact TypeScript contracts for Milestone M1:
1. `src/types/v51.ts`: Exact types aligned with `FusedTrack`, `NodeId`, `EffectorAction`, `CIVILIAN_HOUSES`, civil flights, and sensors, plus `SelectedEntity`, `ArmableEffectorKey`, `OperatorAuditEntry`, `NotificationItem` (3 tiers), `PipLayoutState`, `PerfTier`, `LayerVisibilityState`, `TrackHistoryFrame`, `TimelineTickEvent`, and `SystemHealthState`.
2. `src/store/c2Store.ts`: Complete Zustand store design covering polymorphic selection + Shift multi-select + pinning, auto-select jump guard (`Auto-selected` + `"New top threat: ... [Select]"`), 4s arm-then-confirm state machine + ROE veto auto-disarm + audit trail, single-open `320px` drawer (`layers | assets | data | analytics | redteam`), inspector tabs & sensor cone highlight, `−60s..+15s` timeline state, PiP corner/expand/minimize, 3-tier coalescing notification queue (Critical <= 1 per 3s, Warning 6s, Info 4s, exportable history), `4 Hz` text / `10 Hz` countdown snapshot separation, and system health/staleness tracking.
3. `src/i18n/strings.ts`, `src/utils/formatters.ts` (`Intl.NumberFormat('en-IN')`), and `src/utils/telemetry.ts` (`time-to-select`, `time-to-first-action`, `panel-opens`, `alert-ack-latency`).

## Output
Maintain `progress.md`, write `handoff.md` in your working directory, and send a concise summary with `handoff.md` path to `4e011f96-6fcb-4377-938f-63b4e4409389`.
