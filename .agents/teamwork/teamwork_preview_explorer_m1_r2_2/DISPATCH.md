# Dispatch Assignment — explorer_m1_r2_2

- **Agent Type:** `teamwork_preview_explorer`
- **Working Directory:** `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_explorer_m1_r2_2`
- **Parent Conversation ID:** `68e3ae3f-a60a-4886-8129-1fa85206f17f`
- **Milestone:** M1 Iteration 2 (Remediation Analysis — CSS Tokens, Tooltip Overrides & WCAG 2.2 AA Contrast)

## Mandatory Reads
1. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\ORIGINAL_REQUEST.md` (verbatim requirements)
2. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard\PROJECT.md`
3. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_challenger_m1_2\handoff.md`
4. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_reviewer_m1_1\handoff.md`
5. `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\.agents\teamwork\teamwork_preview_reviewer_m1_2\handoff.md`

## Objective
Investigate `dashboard/src/styles/tokens.css`, `dashboard/src/app/layout.tsx`, `dashboard/src/app/globals.css`, `node_modules/@blueprintjs/core/lib/css/blueprint.css`, and `dashboard/tests/v51Foundation.test.ts` to produce a concrete remediation strategy for M1 Worker 2 covering:
1. Overriding ALL Blueprint dark-mode light-tooltip inversion child selectors in `tokens.css` (`.bp6-tooltip.bp6-dark` + `.bp6-dark .bp6-tooltip` for `.bp6-popover-content`, `.bp6-popover-arrow-fill`, `.bp6-popover-arrow-border` with `fill-opacity: 1`, `.bp6-heading`, `.bp6-text-muted`, `a`, `.bp6-key`, `kbd`, `.bp6-code`).
2. Fixing WCAG 2.2 AA contrast failures identified by `challenger_m1_2`:
   - `--text-tertiary` on `--surface-hover` (`4.35:1 < 4.5:1` -> verify exact luminance math so `--text-tertiary` and `--text-secondary` pass `>= 4.5:1` over `--surface-hover`, `--surface-rail`, `--surface-card`, `--surface-popover` composited over `#111418`, `#FFF5B8`, and `#FFFFFF`).
   - Addressing `--text-muted` (`#738091`) and `.scrim-edge-*` contrast rules (verify exact stop opacities/colors or documented token usage constraints so text placed on `.scrim-edge-*` and floating cards/popovers/hover rows meets `>= 4.5:1` even against `#FFF5B8` FLIR and `#FFFFFF` bloom).
3. Expanding the programmatic contrast & compiled-CSS test in `tests/v51Foundation.test.ts` to cover `--surface-hover`, scrim stops, and tooltip child dark-override rules.

## Scope Boundaries
- Read-only exploration ONLY. Do NOT edit source code or tests.
- Write `progress.md` and `handoff.md` in your working directory, and report completion via `send_message` to `68e3ae3f-a60a-4886-8129-1fa85206f17f`.
