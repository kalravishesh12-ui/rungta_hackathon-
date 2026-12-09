# Survey Explorer 3 Handoff Report: APIs, AI Providers, Schemas, Exports, Tests & Tooling

**Core Summary:** The `dashboard/` codebase has 6 Next.js App Router API routes backed by Zod v4 schemas, NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`), Cloud Run/TypeScript ONNX doctrine weights, and deterministic fallbacks; baseline `npm test` (60/60) and `npm run lint` (0 errors) pass cleanly. To satisfy v5.1, `@google/genai`, `zustand`, `@blueprintjs/*@^6`, and `@playwright/test` must be installed, Gemini provider routing + `AiSourceSchema` + AI timestamps/evidence links added, `cotExporter.ts` and `exportIntelligenceReport()` extended with an operator action & ROE audit trail, and the 3 v5.0 HUD DOM tests in `tests/apiAndSchemas.test.tsx` migrated to v5.1 controls.

---

## 1. Observation

### 1.1 API Routes & AI Provider Integration

| Route | File & Lines | Request Schema | Response Schema | Upstream / Provider & Timeout | Fallback Mechanism |
|---|---|---|---|---|---|
| `POST /api/triage` | `src/app/api/triage/route.ts:75-131` | `TriageRequestSchema` | `TriageDecisionSchema` | `callNvidiaNemotronJson` (`NimRawTriageSchema`, `3500ms`, `maxTokens: 200`, `temp: 0.1`) | `computeDeterministicTriage()` (`route.ts:18-73`) |
| `POST /api/assess` | `src/app/api/assess/route.ts:110-167` | `AssessRequestSchema` | `AssessApiResponseSchema` | `callNvidiaNemotronJson` (`TacticalAssessmentSchema`, `8000ms`, `maxTokens: 520`, `temp: 0.2`) | `buildDeterministicAssessment()` (`route.ts:28-108`) |
| `POST /api/whatif` | `src/app/api/whatif/route.ts:92-138` | `WhatIfRequestSchema` | `WhatIfPerturbationSchema` | `callNvidiaNemotronJson` (`RawNimWhatIfSchema`, `2500ms`, `maxTokens: 200`, `temp: 0.1`) | `deterministicParseWhatIf()` (`route.ts:20-90`) |
| `POST /api/predict-intent` | `src/app/api/predict-intent/route.ts:9-62` | `ClassifyRequestSchema` | `ClassifyResponseSchema` | `CLOUD_RUN_ML_URL/predict-intent` (`2000ms` when env set) | `classifyDoctrineDeterministic()` (`src/engine/doctrineClassifier.ts:33-76`) |
| `POST /api/classify` | `src/app/api/classify/route.ts:1` | Re-exports `POST` from `../predict-intent/route` | Same as above | Same as above | Same as above |
| `GET /api/environment` | `src/app/api/environment/route.ts:40-141` | None | `EnvironmentFeedSchema` | Open-Meteo (`2000ms`) + `api.adsb.lol/v2/point/21.2514/81.6296/40` (`2000ms`) | `raipur-fallback` weather + `raipur-replay-fallback` (`AIC652`, `IGO418`) |

- **NVIDIA NIM client (`src/engine/nvidiaNim.ts:3-109`):**
  - Endpoint: `https://integrate.api.nvidia.com/v1/chat/completions`, default model `nvidia/nemotron-3.5-lightning-30b-a3b`.
  - Uses `chat_template_kwargs: { enable_thinking: false }` and `response_format: { type: "json_object" }`.
  - Strips markdown code fences via `extractJsonContent()` (`lines 20-30`), parses JSON, validates with `options.schema.safeParse()`, and never throws (returns `{ ok: false, reason, rateLimited }`).
- **Gemini (`@google/genai`) status:**
  - `grep_search` for `gemini|genai` across `dashboard/` (excluding `node_modules`/`.next`) returned zero matches in `src/`, `tests/`, or `package.json`.
- **Environment variables:**
  - `.env.example:3-4` documents `NVIDIA_NIM_API_KEY` and `NVIDIA_NIM_MODEL`.
  - `.env.local` defines `NVIDIA_NIM_API_KEY` and `NVIDIA_NIM_MODEL`.
  - `src/app/api/predict-intent/route.ts:24` checks `process.env.CLOUD_RUN_ML_URL`.
- **Client-side AI orchestration (`src/components/C2Dashboard.tsx`):**
  - `EDGE-ONLY` / `commsDeniedRef` (`lines 421-425`, `494-520`, `667-691`) bypasses `/api/triage`, `/api/assess`, `/api/predict-intent`, and `/api/whatif`, calling `buildDeterministicTriageBrief`, `buildDeterministicC2Brief`, `classifyEdgeDoctrine` (`src/engine/fallbackPredictor.ts`), and inline regex parsing for What-If.
  - Event-triggered triage (`lines 456-559`) fires once per track reaching `confirmedHits >= 3` via `triageCalledRef`.

### 1.2 Zod Schemas (`src/engine/schemas.ts:1-250`)
- `AiSourceSchema` (`line 3`): `z.enum(["nvidia-nim", "deterministic-fallback"])` — does not yet include a Gemini source enum value.
- `NodeIdSchema` (`lines 5-12`): 6 nodes (`RADAR_XTAR3D`, `EOIR_HEL_MSU`, `ESM_RF_JAMMER`, `VLS_SKYKNIGHT`, `CIWS_35MM_GUN`, `C2_SKYMASTER`).
- `ThreatClassSchema` (`lines 21-30`): 8 classes including `AVIAN_BIOLOGICAL`, `CIVIL_IFF_AIRCRAFT`, `UNKNOWN_UNVERIFIED`.
- `RaidDoctrineSchema` (`lines 32-37`): `SEAD_HUNTER`, `DARK_SWARM`, `DECOY_FEINT`, `CIVIL_IFF`.
- `EffectorActionSchema` (`lines 39-46`): `SOFT_KILL_EW_JAM`, `OPTICAL_DAZZLE`, `DIRECTED_ENERGY_HEL`, `HARD_KILL_VLS_MISSILE`, `HARD_KILL_35MM_CIWS`, `TRACK_AND_MONITOR`.
- `ProbabilitySchema` (`lines 63-66`): normalizes `1 < val <= 100` percentages to `0..1`.
- `TriageDecisionSchema` (`lines 75-87`), `AssessApiResponseSchema` (`lines 130-137`), `WhatIfPerturbationSchema` (`lines 170-180`): currently lack `generatedAtIso` timestamp, model confidence / conformal coverage fields, or counterfactual flip conditions required by v5.1 R4.
- `SensorCsvRowSchema` (`lines 207-218`) & `DroneRfPolarRowSchema` (`lines 220-229`): validate Cartesian and polar CSV/JSON telemetry uploads.
- No `AuditTrailEntrySchema` exists in `schemas.ts` yet.

### 1.3 CoT XML, GeoJSON & JSON Exports
- **CoT XML (`src/engine/cotExporter.ts:32-85`):**
  - `localToWgs84(pos)` (`lines 12-18`) maps local meters onto Raipur/Bhilai datum (`21.2514°N, 81.6296°E`, HAE `295.0 + pos.y`).
  - `generateCotXml(tracks, nodes, mctsPlan?)` emits `<bharatShieldCotFeed generatedAt="...">` with `<event version="2.0" ...>` entries for non-destroyed tracks (`targetStatusObs !== 2`, types `a-f-A-C-F`, `a-n-A`, `a-h-A-M-F-Q`) and all 6 battery nodes (`a-f-G-U-C-A`).
  - Currently has **no** parameter or XML section for operator arm/confirm/ROE-veto audit trail.
- **GeoJSON (`src/engine/cotExporter.ts:87-128`):**
  - `generateGeoJson(tracks, nodes, mctsPlan?)` emits a `FeatureCollection` of Point features for active tracks and battery nodes.
- **Full C2 JSON (`src/engine/battlefieldSim.ts:1124-1153`):**
  - `exportIntelligenceReport()` returns `{ generatedAtIso, scenarioId, waveNumber, simTimeSec, bda, conformalStatus, mctsPlan, shadowWhatIf, tracks, nodes, engagementLog: this.logs }`.
  - `this.logs` (`pushLog` at `lines 478-486`) is capped at 40 entries and stores unstructured `{ id, timeSec, level, message }` strings rather than structured operator arm/confirm/ROE-state audit events.
- **UI wiring (`src/components/DataIngestModal.tsx:143-174`, `src/components/C2Dashboard.tsx:799-835`):**
  - Downloads `bharat-shield-cot-w${wave}.xml`, `bharat-shield-w${wave}.geojson`, and `bharat-shield-v5-report-w${wave}.json`.

### 1.4 Sample Telemetry (`dashboard/samples/dronerf_sample_raid.csv`)
- 7 lines (header + 5 rows): `timestamp,trackId,rangeM,azRad,elRad,snrDb,rfPowerW,acousticHz`.
- Rows:
  - `0`: `0.05,0,2150,2.11,0.16,24.2,2.4,132` (RF + acoustic hostile)
  - `1`: `0.10,1,1920,1.18,0.19,22.8,0.0,158` (RF-silent acoustic drone)
  - `2`: `0.15,2,2380,-0.62,0.18,21.5,1.9,144` (RF + acoustic hostile)
  - `3`: `0.20,3,890,0.78,0.21,11.2,0.0,0` (Flagged `isBird` by `battlefieldSim.ts:318`: `acousticHz === 0 && rfPowerW === 0 && snrDb < 14`)
  - `4`: `0.25,4,1480,-2.05,0.14,19.4,0.0,164` (RF-silent acoustic drone)
- `DataIngestModal.tsx:6-11` duplicates this CSV string as `SAMPLE_DRONERF_CSV` and parses via `parseDroneRfCsvText()` (`lines 13-35`) using `DroneRfPolarRowSchema`.

### 1.5 Tooling, Configs, Existing Tests & Baseline Execution
- **`package.json` (`lines 13-36`):**
  - Dependencies: `next` `16.5.1`, `react` `19.3.1`, `react-dom` `19.3.1`, `three` `^0.187.0`, `zod` `^4.6.7`.
  - DevDependencies: `@tailwindcss/turbopack` `4.3.3`, `@testing-library/dom` `^10.4.2`, `@testing-library/react` `^16.3.3`, `eslint` `^10`, `eslint-config-next` `16.5.1`, `jsdom` `^31.0.1`, `tailwindcss` `4.3.3`, `typescript` `^5`, `vite-tsconfig-paths` `^6.1.1`, `vitest` `^5.1.2`.
  - Missing per `ORIGINAL_REQUEST.md`: `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`, `@google/genai`, `@playwright/test`.
- **Configs:**
  - `vitest.config.mts`: `jsdom` environment, `@vitejs/plugin-react`, `vite-tsconfig-paths`, includes `tests/**/*.test.ts` and `tests/**/*.test.tsx`.
  - `eslint.config.mjs`: `eslint-config-next/core-web-vitals` + `eslint-config-next/typescript`; ignores `.next/**`, `out/**`, `build/**`, `next-env.d.ts`, `src/wasm/shield_kernel.js`.
  - `next.config.ts`: `cacheComponents: true`, `partialPrefetching: true`, `turbopack` `.css` rule using `@tailwindcss/turbopack`.
  - `tsconfig.json`: `strict: true`, `jsx: "react-jsx"`, path alias `@/* -> ./src/*`.
  - No `playwright.config.*` exists yet.
- **Existing tests (`dashboard/tests/`):**
  - `tests/shield.test.ts` (20 tests, 504 lines): EKF covariance/gating, CPA, TEWA cascade, ROE locks (`checkRoeAuthorization`), terrain/LOS, LinUCB RL, CoT XML/GeoJSON, `fallbackPredictor`.
  - `tests/wasmKernel.test.ts` (24 tests, 513 lines): C++20 Wasm physics, PRNG parity, ground-truth firewall, J/S burn-through, 30 kW HEL, APN, Sadovskii blast, scenarios, conformal prediction, 1500-rollout MCTS, shadow What-If, acoustic mesh, optical dazzle, DroneRF polar ingest.
  - `tests/apiAndSchemas.test.tsx` (16 tests, 570 lines): Zod contracts + API routes (13 tests) and 3 `C2Dashboard` RTL tests (`lines 352-380`, `433-528`, `530-543`) that assert v5.0 UI text (`BHARAT-SHIELD v5.0`, `NEMOTRON C2 PREDICTIVE BRIEF`, `CPTC CONFORMAL`, `NEMOTRON "WHAT-IF" WAR-GAMING`, `WEAPONS FREE — AUTO-ENGAGE`, `Fire TIER-2B OPTICAL DAZZLE`, `LINUCB RL POLICY`, etc.).
- **Read-only baseline command outputs:**
  - `npm test` (run in `dashboard/`): exit code `0` — `Test Files 3 passed (3)`, `Tests 60 passed (60)` in `16.51s`.
  - `npm run lint` (run in `dashboard/`): exit code `0` — `eslint` passed with 0 errors/warnings.
  - Playwright availability check: `require.resolve('playwright')` reported `local-pw: missing`; `npx --no-install playwright --version` printed `Version 1.65.2`; `%LOCALAPPDATA%\ms-playwright` exists and contains `chromium-1243`, `chromium-1255`, `chromium_headless_shell-1243`, `chromium_headless_shell-1255`, `ffmpeg-1011`, `ffmpeg-1013`, `winldd-1007`.

---

## 2. Logic Chain
1. Because all 60 existing Vitest tests and ESLint pass cleanly on baseline, any regressions introduced during v5.1 refactoring will be immediately distinguishable from pre-existing issues.
2. All 6 API routes already validate inputs/outputs with Zod and fall back deterministically without throwing, so adding `@google/genai` (Gemini) alongside `nvidiaNim.ts` can follow the exact same non-throwing provider pattern—provided `AiSourceSchema` (`schemas.ts:3`) and response metadata (`generatedAtIso`, model confidence/conformal context, counterfactual flip condition) are extended without breaking existing `/api/triage`, `/api/assess`, `/api/whatif`, `/api/predict-intent`, `/api/classify`, and `/api/environment` callers.
3. Because `generateCotXml` (`cotExporter.ts:32`) currently serializes only tracks and nodes while `exportIntelligenceReport()` (`battlefieldSim.ts:1124`) only includes a 40-entry string log (`this.logs`), v5.1 must introduce a dedicated unbounded/ring-buffered structured audit trail (recording arm, confirm, disarm, and ROE veto decisions + timestamps + track/effector/reason) and pass it into both `generateCotXml` (e.g., `<auditTrail>` / `<bharatShieldAudit>` element in `<detail>` or root) and `exportIntelligenceReport()` (`auditTrail` field) without breaking existing CoT `<event version="2.0">` assertions in `tests/shield.test.ts:436-440`.
4. Because `tests/apiAndSchemas.test.tsx` couples 13 API/schema tests with 3 v5.0 `C2Dashboard` UI assertion tests (`lines 352-380`, `433-528`, `530-543`), migrating to v5.1 will preserve all 13 API/schema tests and all 44 engine/Wasm tests untouched while updating only the 3 UI tests (plus adding new v5.1 interaction, arm-then-confirm, audit export, and Playwright E2E/a11y/contrast/performance tests).
5. Because Playwright CLI `1.65.2` and Chromium binaries already exist in `%LOCALAPPDATA%\ms-playwright`, adding `@playwright/test` to `dashboard/package.json` will enable headless browser verification (including WebGL2, contrast, color-blindness/grayscale, keyboard-only navigation, and `PERF` degradation) cleanly offline/with cached browsers if matched to the cached revision or configured via `executablePath` / matching `@playwright/test` version.

---

## 3. Caveats
- `npm run build` was intentionally NOT executed to avoid mutating `.next/` artifacts during read-only survey.
- `.env.local` values were NOT read (only variable names were checked: `NVIDIA_NIM_API_KEY`, `NVIDIA_NIM_MODEL`); validity/quota of live keys was not tested over network.
- `C2Dashboard.tsx` (`handleExportReport` at `lines 799-807`) is currently monolithic and embeds v5.0 modal/rail callbacks; UI component decomposition is covered by Survey Explorers 1/2.
- `npx --no-install playwright --version` returned `1.65.2`, whereas `chromium-1255` is cached in `%LOCALAPPDATA%\ms-playwright`; if a different `@playwright/test` version is installed in `package.json`, it may attempt to download a new Chromium revision unless pinned or pointed to the cached executable.

---

## 4. Conclusion & Integration Recommendations
1. **AI Provider Architecture (`src/engine/schemas.ts`, `src/engine/nvidiaNim.ts`, new `src/engine/geminiClient.ts` or unified `aiProvider.ts`):**
   - Install `@google/genai` and extend `AiSourceSchema` (`schemas.ts:3`) to `z.enum(["nvidia-nim", "gemini", "deterministic-fallback"])`.
   - Support `GEMINI_API_KEY` (and optional `GEMINI_MODEL` / `AI_PROVIDER` selector) with automatic fallback chain (e.g., primary configured provider -> secondary provider if configured -> deterministic fallback) while honoring `EDGE-ONLY` mode with zero network calls and zero layout shift.
   - Add `generatedAtIso` (timestamp) and optional structured citations / counterfactual flip fields to `AssessApiResponseSchema`, `TriageDecisionSchema`, and `WhatIfPerturbationSchema` (all defaulting/backward-compatible with existing tests).
2. **Audit Trail in CoT XML & JSON Exports (`src/engine/battlefieldSim.ts`, `src/engine/cotExporter.ts`, `src/engine/schemas.ts`):**
   - Define `OperatorAuditEntry` (id, timestampIso, simTimeSec, action: `ARM | CONFIRM | DISARM | AUTO_DISARM | ROE_VETO`, trackId, effector, authorized, roeReason, nodeId?).
   - Store a dedicated audit trail array on `BattlefieldSimulation` (or Zustand store synced with sim) that is NOT truncated at 40 generic log lines.
   - Extend `generateCotXml(tracks, nodes, mctsPlan?, auditTrail?)` to embed XML-escaped `<auditTrail>` / `<auditEntry .../>` elements inside `<bharatShieldCotFeed>` while keeping every existing `<event version="2.0" ...>` attribute intact.
   - Include `auditTrail` in `exportIntelligenceReport()` (and optionally `generateGeoJson` properties/metadata).
3. **Sample Data & Validation:**
   - Keep `samples/dronerf_sample_raid.csv` and `DroneRfPolarRowSchema` / `SensorCsvRowSchema` validation in the v5.1 Data drawer (`[D]`), preserving the 5-frame polar load & bird detection contract tested in `tests/wasmKernel.test.ts:498-511`.
4. **Tests & Verification Tooling:**
   - Preserve `tests/shield.test.ts` (20 tests), `tests/wasmKernel.test.ts` (24 tests), and the 13 API/schema tests in `tests/apiAndSchemas.test.tsx`.
   - Update only the 3 `C2Dashboard` UI assertion blocks in `tests/apiAndSchemas.test.tsx` (`lines 352-380`, `433-528`, `530-543`) for v5.1 controls.
   - Add `@playwright/test` + `playwright.config.ts` (targeting `http://127.0.0.1:3000` with `webServer`) for R1–R5 E2E, WCAG 2.2 AA contrast, grayscale/color-blindness screenshot, keyboard-only navigation, and `1920×1080` `PERF` budget checks.

---

## 5. Verification Method
Run the following read-only commands in `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard` to independently verify all baseline observations:
- `npm test` — Expected: exit `0`, 3 test files, 60 tests passing.
- `npm run lint` — Expected: exit `0`, zero ESLint errors.
- `node -e "console.log(require.resolve('playwright'))"` — Expected: throws `Cannot find module 'playwright'` (confirms not yet in `dashboard/node_modules`).
- `npx --no-install playwright --version` — Expected: `Version 1.65.2`.
- Inspect `src/app/api/{triage,assess,whatif,predict-intent,classify,environment}/route.ts`, `src/engine/{nvidiaNim,schemas,cotExporter,battlefieldSim}.ts`, `samples/dronerf_sample_raid.csv`, and `tests/{shield.test.ts,wasmKernel.test.ts,apiAndSchemas.test.tsx}`.
- **Invalidation conditions:** Any package installation, `.env.local` change, or edits to `src/` or `tests/` will supersede this baseline snapshot.
