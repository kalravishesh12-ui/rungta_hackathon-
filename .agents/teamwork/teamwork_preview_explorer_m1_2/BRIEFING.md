# BRIEFING — 2026-12-09T04:06:00Z

## Mission
Explore `dashboard/` (read-only) to design exact TypeScript contracts (`src/types/v51.ts`), Zustand store (`src/store/c2Store.ts`), i18n strings (`src/i18n/strings.ts`), `en-IN` formatters (`src/utils/formatters.ts`), and UX telemetry (`src/utils/telemetry.ts`) for BHARAT-SHIELD v5.1 Milestone M1.

## 🔒 My Identity
- Archetype: teamwork_preview_explorer
- Roles: Explorer, Investigator, Synthesizer
- Working directory: c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_2
- Original parent: 4e011f96-6fcb-4377-938f-63b4e4409389
- Milestone: M1

## 🔒 Key Constraints
- Read-only investigation of `dashboard/` — do NOT modify source code in `dashboard/`
- Only write metadata/reports to `.agents/teamwork/teamwork_preview_explorer_m1_2/`
- Preserve all existing C++ Wasm, EKF, TEWA, Zod, and API route contracts

## Current Parent
- Conversation ID: 4e011f96-6fcb-4377-938f-63b4e4409389
- Updated: 2026-12-09T04:06:00Z

## Investigation State
- **Explored paths**: `dashboard/package.json`, `tsconfig.json`, `src/engine/{schemas,tewaPolicy,terrain,cotExporter,scenarios,ekfPredictor,wasmKernel,battlefieldSim,rlPolicy,fallbackPredictor,nvidiaNim,audioEngine}.ts`, `src/components/{C2Dashboard,IntelligenceRail,FutureScrubber,TacticalArena,Shaders,DataIngestModal}.tsx`, `src/app/api/environment/route.ts`, `tests/apiAndSchemas.test.tsx`
- **Key findings**:
  - `tsconfig.json` has `strict: true` and `@/*` -> `./src/*`. Next 16.5.1 + React 19.3.1 + Tailwind 4 + Vitest 5.1.2.
  - Current `C2Dashboard.tsx` stores ~25 `useState` hooks + `HudState` updated every 50ms (20 Hz).
  - `schemas.ts` defines `NodeId`, `NodeStatus`, `ThreatClass`, `EffectorAction`, `CivilAircraft`, `EnvironmentFeed`, `TriageDecision`, `AssessApiResponse`, `WhatIfPerturbation`, `ClassifyResponse`.
  - `tewaPolicy.ts` defines `BatteryNodeState`, `TrackTewaAssessment`, `checkRoeAuthorization` (needs `operatorApproved`, `confirmedHits`, `isBiologicalBird`, `isFriendlyIff`, `effectorNodeHp`, `ammoRemaining`, `collateralHouseId`).
  - `terrain.ts` defines `CIVILIAN_HOUSES` (14 radial houses `id: 0..13`, `HOUSE-00..HOUSE-13`) and `TimeOfDay` (`0 | 1 | 2`).
  - `battlefieldSim.ts` already implements `engageTrack`, `runShadowWhatIf`, `getTracks()`, `getNodes()`, `getMctsPlan()`, `getConformal()`, `getRlStats()`, `getBdaMetrics()`, `getWaveSummary()`, `exportIntelligenceReport()`.
  - `TacticalArena.tsx` consumes `snapshotRef: React.RefObject<TacticalArenaSnapshot | null>` to avoid 60 fps React re-renders.
- **Unexplored areas**: None for M1 data contracts; `TacticalArena.tsx` internals (lines 121-1992) belong to M3.

## Key Decisions Made
- Separate Zustand simulation state into `countdown` slice (10 Hz) and `telemetry` slice (4 Hz) while keeping `arenaSnapshotRef` at 20 Hz for WebGL2.
- Provide `createC2Store()` factory alongside `useC2Store` singleton for clean Vitest unit testing.
- Map `ArmableEffectorKey` strictly so `1..4` arm Dazzle/HEL/VLS/CIWS and `5`/inline arms EW Jam, with `checkRoeAuthorization` + range/RF checks evaluated before arming and re-evaluated on tick for auto-disarm.
- Implement 3-tier notification coalescing by `sourceKey` with 3s critical rate limit, 6s warning TTL, 4s info TTL, and exportable history.

## Artifact Index
- `DISPATCH.md` — Assignment brief
- `BRIEFING.md` — Working memory
- `progress.md` — Liveness heartbeat
- `handoff.md` — Final 5-component design handoff
