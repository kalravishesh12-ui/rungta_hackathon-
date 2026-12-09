# Dispatch Assignment: Survey Explorer 3 (APIs, AI Providers, Exports, Tests & Verification Tooling)

- **Role**: Survey Explorer 3 (`teamwork_preview_explorer`)
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_survey_3`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Target Codebase**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`

## Objective
Read `ORIGINAL_REQUEST.md` in full. Survey API routes (`app/api/`), Zod schemas, AI integrations (NVIDIA NIM / Gemini), CoT XML & JSON export logic, sample data (`dashboard/samples/dronerf_sample_raid.csv`), ESLint/Vitest/Playwright configs, and existing tests (`dashboard/tests/`) to map:
1. All API endpoints, request/response schemas, AI prompts/fallbacks, and environment variables.
2. Existing CoT XML and JSON export formats and how operator action & ROE audit trails should be integrated.
3. Existing Vitest tests (`shield.test.ts`, `wasmKernel.test.ts`, `apiAndSchemas.test.tsx`), lint rules, build scripts, and whether Playwright / Chromium / bundle analysis tools are currently available on the system. Run baseline `npm test`, `npm run lint`, and check installed Playwright/browser availability (read-only verification) so we know the exact starting baseline!

## Output Requirements
- Maintain `progress.md` in your working directory with `Last visited: <UTC timestamp>`.
- Write `handoff.md` in your working directory with complete API/Schema/Export/Test/Tooling findings and baseline test/lint status.
- Send a concise summary message with the path to `handoff.md` via `send_message` to `4e011f96-6fcb-4377-938f-63b4e4409389`.

## 2026-12-09T03:57:53Z
Survey the `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard` codebase focusing on API routes, AI providers (NVIDIA NIM / Gemini), Zod schemas, CoT XML & JSON exports, `dashboard/samples/dronerf_sample_raid.csv`, ESLint/Vitest/Playwright configs, and existing tests in `dashboard/tests/`. Also run read-only baseline checks (`npm test`, `npm run lint`, Playwright availability check) without modifying any code.
Maintain `progress.md` and write `handoff.md` in your working directory, then notify parent `4e011f96-6fcb-4377-938f-63b4e4409389` via `send_message` with the path to `handoff.md` and a concise summary.
