# Dispatch Assignment: M1 Spec Miner 3 (Blueprint v6 Tokens, WCAG 2.2 AA Contrast & Reduced Motion Spec)

- **Role**: `teamwork_preview_spec_miner`
- **Working Directory**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_spec_miner_m1_3`
- **Parent Conversation ID**: `4e011f96-6fcb-4377-938f-63b4e4409389`
- **Authoritative Request**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md`
- **Project Scope**: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`

## Objective
Mine exact visual, token, contrast, and accessibility specifications from `ORIGINAL_REQUEST.md` and `dashboard/src/app/globals.css` / `dashboard/src/components/Shaders.ts` for Milestone M1:
1. Exact v5.1 dark-gray CSS token ramp (`--bg-canvas: #111418`, `--surface-rail`, `--surface-card`, `--surface-popover`, `--surface-hover`, solid text tokens `#E5E8EB`, `#ABB3BF`, `#8F99A8`, `#738091`, `--border-active`, `30px`/`24px` control heights, `2px` radius, `tabular-nums`, `24px` canvas gradient scrims) and Blueprint v6 `bp6-dark` CSS class/variable overrides.
2. Verify WCAG 2.2 AA contrast math (`>= 4.5:1`) for every foreground/background token pair, including worst-case bright FLIR LWIR canvas luminance behind translucent surfaces + 24px gradient scrims! Identify exact alpha/opacity and solid surface values needed so `#738091` (muted) and `#8F99A8` / `#ABB3BF` / `#E5E8EB` pass `>= 4.5:1` everywhere.
3. Document exact `@media (prefers-reduced-motion: reduce)` rules, `>= 24×24` / `40×40` target size rules, and MIL-STD-2525D semantic color + non-color token constants.

## Output
Maintain `progress.md`, write `handoff.md` in your working directory, and send a concise summary with `handoff.md` path to `4e011f96-6fcb-4377-938f-63b4e4409389`.

## 2026-12-09T04:03:17Z
You are M1 Spec Miner 3 (`teamwork_preview_spec_miner`).
Working directory: `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_spec_miner_m1_3`
Parent conversation ID: `4e011f96-6fcb-4377-938f-63b4e4409389`

MANDATORY: Read `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md` and `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`, plus your `DISPATCH.md` at `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_spec_miner_m1_3\DISPATCH.md`.
Extract exact Blueprint v6 `bp6-dark` v5.1 token ramp CSS variables, WCAG 2.2 AA `>= 4.5:1` contrast math (including bright FLIR scrim worst-case), `prefers-reduced-motion` rules, target size constraints, and MIL-STD-2525D semantic constants. Do NOT modify code.
Maintain `progress.md`, write `handoff.md` in your working directory, and send a concise summary with `handoff.md` path to `4e011f96-6fcb-4377-938f-63b4e4409389`.
