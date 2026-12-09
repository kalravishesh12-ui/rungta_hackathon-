# Handoff Report: M1 Spec Miner 3 — Blueprint v6 Tokens, WCAG 2.2 AA Contrast, Reduced Motion, Targets & MIL-STD-2525D Constants

**Type:** Hard Handoff  
**Agent:** `teamwork_preview_spec_miner` (`teamwork_preview_spec_miner_m1_3`)  
**Parent:** `4e011f96-6fcb-4377-938f-63b4e4409389`  
**Date:** 2026-12-09T04:37:00Z  

---

## 1. Observation

1. **Authoritative Requirements (`ORIGINAL_REQUEST.md` & `dashboard/PROJECT.md`):**
   - `ORIGINAL_REQUEST.md:11`: Requires `@blueprintjs/core@^6`, `@blueprintjs/icons`, `@blueprintjs/select` with `bp6-dark` overridden by the v5.1 dark-gray CSS token ramp (`--bg-canvas: #111418`, `--surface-rail`/`card`/`popover`/`hover`, solid text tokens `#E5E8EB`, `#ABB3BF`, `#8F99A8`, `#738091`, `30px`/`24px` controls, `2px` radius, tabular monospace numerals, `24px` canvas gradient scrims).
   - `ORIGINAL_REQUEST.md:12,34-35,63`: Requires MIL-STD-2525D frames (diamond hostile, rectangle friendly, circle/square civil, quatrefoil unknown) + redundant non-color encodings (`▲` solid outline hostile; `●` + `🔒 WEAPONS LOCKED` civil; dashed blue 40% fill `PRED` prediction; `◆`/hatched amber `ROE`/`SHADOW`/`CHANGE` caution; `■` `UNK` unknown), `<= 55%` belief clouds, and **amber** hatched viewshed radar-shadow polygons replacing crimson.
   - `ORIGINAL_REQUEST.md:43-44,57,62-63`: Requires `>= 4.5:1` contrast (`--text-muted` minimum) even against worst-case bright FLIR canvas scrims, `2px` `--border-active` focus rings, `>= 24×24px` targets (`40×40px` rail & effector buttons), ROE-vetoed buttons remaining focusable (`aria-describedby`), `prefers-reduced-motion` instant camera cuts + disabled shake/pulsing/shimmer, and `Intl.NumberFormat('en-IN')` + Devanagari font stack.
   - `dashboard/PROJECT.md:42,104`: Assigns `src/styles/tokens.css`, `src/app/globals.css`, `src/app/layout.tsx`, and `src/types/v51.ts` to Milestone M1.

2. **Existing Codebase (`dashboard/src/`):**
   - `dashboard/package.json:13-19`: Currently has `next@16.5.1`, `react@19.3.1`, `three@^0.187.0`, `zod@^4.6.7`. Blueprint v6, Zustand, `@google/genai`, and `@playwright/test` are not yet installed.
   - `dashboard/src/app/globals.css:1-28`: Tailwind v4 (`@import "tailwindcss";`), legacy `#090d16` / `#f1f5f9` colors, `#38bdf8` focus outline. No `tokens.css`, no `prefers-reduced-motion` rules, no `bp6-dark` overrides.
   - `dashboard/src/app/layout.tsx:1-34`: Loads `Geist` and `Geist_Mono` (`--font-geist-sans`, `--font-geist-mono`) with `subsets: ["latin"]`. Does not load `Noto_Sans_Devanagari` or set `bp6-dark`.
   - `dashboard/src/components/Shaders.ts:73-78`: Currently renders radar shadow hatched zone in crimson `vec3(0.75, 0.12, 0.22)` (to be replaced with amber in M3).
   - `dashboard/src/components/Shaders.ts:124-131`: FLIR LWIR shader maps normalized luminance to `cold = vec3(0.05, 0.07, 0.18)`, `mid = vec3(0.78, 0.22, 0.12)`, and **`hot = vec3(1.0, 0.96, 0.72)` (`#FFF5B8`)**. `TacticalArena.tsx:630-635` also adds `UnrealBloomPass(0.35, 0.45, 0.85)`, pushing bloom-saturated FLIR hot pixels up to **`#FFFFFF`**.
   - `dashboard/src/components/TacticalArena.tsx:1115,1147,1210,1213,1264,1386,1850,1863,1874,1908`: Contains active pulsing/spinning animations (`animate-pulse` on RWR warning, jamming static, dazzle white flash `bg-white/85`, `Math.sin(elapsed * 8)` ring scaling, `selRing.rotation.z`, datalink opacity pulsing).
   - `dashboard/src/engine/cotExporter.ts:49-53`: Existing CoT types are `a-f-A-C-F` (civil IFF), `a-n-A` (avian neutral), `a-h-A-M-F-Q` (hostile UAS), `a-f-G-U-C-A` (friendly battery nodes).

3. **Authoritative Blueprint v6 Source (`palantir/blueprint` `develop`, `@blueprintjs/core@6.24.0`):**
   - `packages/core/src/common/classes.ts:36,49-50`: Namespace `NS = "bp6"`; `Classes.DARK = "bp6-dark"`, `Classes.THEME_ROOT = "bp6-theme-root"`.
   - `packages/core/src/design-tokens/sd.config.ts:177,831`: Dark theme selector is `[data-bp-color-scheme="dark"], .bp6-dark`; all CSS custom properties use prefix `--bp-` (`"bp-" + token.path.join("-")`), with component-level `--bp6-*` tokens (e.g., `--bp6-button-warning-rest` in `button/_common.scss:114`).
   - `packages/colors/src/_colors.scss:18-65` & `palette.tokens.json:13-67`:
     - Grayscale: `$black: #111418`, `$dark-gray1: #1c2127`, `$dark-gray2: #252a31`, `$dark-gray3: #2f343c`, `$dark-gray4: #383e47`, `$dark-gray5: #404854`, `$gray1: #5f6b7c`, `$gray2: #738091`, `$gray3: #8f99a8`, `$gray4: #abb3bf`, `$gray5: #c5cbd3`, `$light-gray3: #e5e8eb`, `$light-gray5: #f6f7f9`.
     - Dark-theme intent text colors (`themes/dark/typography.tokens.json:33-92`): primary `#8abbff` (`$blue5`), success `#72ca9b` (`$green5`), warning `#fbb360` (`$orange5`), danger `#fa999c` (`$red5`), muted `#abb3bf` (`$gray4`), default `#f6f7f9` (`$light-gray5`).
   - `packages/core/src/design-tokens/tokens/base/surface.tokens.json:55-61,182-186`: Default `--bp-surface-border-radius` is `4px` (must override to `2px`); `--bp-surface-spacing` is `4px`, yielding `.bp6-button` `min-height: 30px`, `.bp6-small` `24px`, `.bp6-large` `40px` (`components/button/_button.scss:18-19,68-76`).
   - `packages/core/src/components/tooltip/_tooltip.scss:83-94` & `_common.scss:15-16`: In `.bp6-dark`, Blueprint **inverts** `.bp6-tooltip` to light background `#e5e8eb` and dark text `#404854`. Must explicitly override in `tokens.css`/`globals.css` to enforce dark-only UI!
   - `packages/core/src/components/skeleton/_skeleton.scss:47-48` & `_common.scss:13`: `.bp6-skeleton` runs `1000ms linear infinite alternate skeleton-glow` without a `@media (prefers-reduced-motion: reduce)` rule in `_skeleton.scss`.
   - `packages/core/src/design-tokens/tokens/base/emphasis.tokens.json:11-49`: Exposes `--bp-emphasis-transition-duration` (`100ms`), `--bp-emphasis-focus-color`, `--bp-emphasis-focus-width` (`2px`), `--bp-emphasis-focus-offset` (`2px`), and `--bp-emphasis-motion-reduced` (`0` -> `1`).

4. **WCAG 2.2 AA Verification (Node IEEE-754 sRGB relative luminance computations):**
   - Computed exact relative luminances ($L$):
     - `#E5E8EB`: $L = 0.80369$ (max $L_{\text{bg}}$ for 4.5:1 = $0.13971$)
     - `#ABB3BF`: $L = 0.44660$ (max $L_{\text{bg}}$ for 4.5:1 = $0.06035$)
     - `#8F99A8`: $L = 0.31449$ (max $L_{\text{bg}}$ for 4.5:1 = $0.03100$)
     - `#738091`: $L = 0.21128$ (max $L_{\text{bg}}$ for 4.5:1 = $0.00806$)
   - Solid surface luminances: `#111418` ($L=0.00685$), `#1C2127` ($L=0.01481$), `#252A31` ($L=0.02271$), `#2F343C` ($L=0.03387$).

---

## 2. Logic Chain

1. **Why `#738091` Fails on Elevated/Translucent Surfaces & How to Guarantee `>= 4.5:1` Everywhere:**
   - Because `#738091` has $L = 0.21128$, WCAG 2.2 AA `>= 4.5:1` mathematically requires $L_{\text{bg}} \le 0.00806$.
   - Even **solid** `#1C2127` ($L=0.01481$) yields only `4.03:1` against `#738091`, solid `#252A31` yields `3.59:1`, and solid `#2F343C` yields `3.12:1`. Only solid `#111418` (`4.60:1`) or `rgba(17, 20, 24, >= 0.990)` over FLIR `#FFF5B8` / `#FFFFFF` (`>= 4.50:1`) satisfies `4.5:1` for `#738091`.
   - Conversely, `#8F99A8` ($L_{\text{bg,max}} = 0.03100$) achieves `6.41:1` on `#111418`, `5.62:1` on `#1C2127`, `5.01:1` on `#252A31`, and passes `>= 4.5:1` over worst-case FLIR `#FFF5B8` / `#FFFFFF` when:
     - `--surface-rail`: `rgba(17, 20, 24, 0.94)` (`5.59:1` / `5.54:1`; min $\alpha = 0.875$ over `#FFFFFF`)
     - `--surface-card`: `rgba(28, 33, 39, 0.94)` (`4.78:1` / `4.73:1`; min $\alpha = 0.925$ over `#FFFFFF`)
     - `--surface-popover`: `rgba(37, 42, 49, 0.97)` (`4.61:1` / `4.59:1`; min $\alpha = 0.964$ over `#FFFFFF`)
   - On `--surface-hover` (`#2F343C`, $L=0.03387$), `#8F99A8` is `4.35:1`; therefore hovered rows/items MUST use `--text-secondary` (`#ABB3BF`, `5.92:1`) or `--text-primary` (`#E5E8EB`, `10.18:1`).
   - Therefore, `--text-muted` (`#738091`) MUST be restricted to **solid `#111418` (`--bg-canvas`)** (or `rgba(17, 20, 24, 0.94)` stacked on a `>= 0.88` `#111418` scrim -> `>= 4.52:1`) OR disabled/decorative text (exempt under WCAG 1.4.3), while all readable secondary/muted labels on cards, drawers, inspector tabs, and popovers use `--text-tertiary` (`#8F99A8`) or `--text-secondary` (`#ABB3BF`).

2. **Blueprint v6 CSS Override Strategy (`tokens.css` & `globals.css`):**
   - Importing `blueprint.css` and `blueprint-icons.css` first, then `tokens.css` targeting `:root, .bp6-dark, [data-bp-color-scheme="dark"]`, cleanly overrides `--bp-surface-border-radius: 2px`, `--bp-surface-background-color-default-rest`, `--bp-typography-color-*`, `--bp-emphasis-focus-*`, and dark-inverts `.bp6-tooltip` so no light-mode leakage occurs.

3. **Semantic Accents Over Dark Translucent Surfaces (Shade-5 Text vs Shade-4 Stroke):**
   - Over `--surface-card` (`rgba(28, 33, 39, 0.94)`) + `#FFFFFF`, Blueprint shade-4 accents (`#E76A6E` `4.33:1`, `#32A467` `4.31:1`, `#4C90F0` `4.25:1`) are just below `4.5:1` for small text but exceed `3.0:1` for graphical/border contrast (WCAG 1.4.11). Shade-5 accents (`#FA999C` `6.55:1`, `#72CA9B` `6.90:1`, `#8ABBFF` `6.89:1`, `#FBB360` `7.60:1`, `#FBD065` `9.28:1`) pass `>= 4.5:1` for all text sizes everywhere.

---

## Features Discovered

| # | Category | Feature | Description | Inputs | Outputs | Error Behavior | Discovered Via |
|---|----------|---------|-------------|--------|---------|----------------|----------------|
| 1 | Tokens / Theme | Blueprint v6 Dark Scope & CSS Layering | Import `normalize.css`, `blueprint-icons.css`, `blueprint.css`, `blueprint-select.css`, then `tokens.css`; apply `.bp6-dark` + `data-bp-color-scheme="dark"` on root | `<html className="bp6-dark" data-bp-color-scheme="dark">` | Dark scrollbar (`color-scheme: dark`), `bp6-*` component styling, `--bp-*` tokens active | If `.bp6-dark` omitted, Blueprint falls back to light `:root` surfaces | `sd.config.ts:177`, `_dark-theme.scss:12-16`, `classes.ts:49` |
| 2 | Tokens / Surfaces | v5.1 Surface Ramp & Alpha Floors | `--bg-canvas: #111418`; `--surface-rail: rgba(17,20,24,0.94)`; `--surface-card: rgba(28,33,39,0.94)`; `--surface-popover: rgba(37,42,49,0.97)`; `--surface-hover: #2F343C` | CSS custom properties under `.bp6-dark` | Translucent floating chrome maintaining `>= 4.5:1` for `#8F99A8`/`#ABB3BF`/`#E5E8EB` even over FLIR `#FFF5B8` / `#FFFFFF` | Lower alphas (`<0.875` rail, `<0.925` card, `<0.964` popover) fail WCAG 2.2 AA against FLIR peak | `_colors.scss:18-24`, `Shaders.ts:127`, contrast script |
| 3 | Tokens / Scrims | 24px Canvas Gradient Scrims | 24px feathered edge scrims (`linear-gradient` from `rgba(17,20,24,0.90)` to `transparent`) behind chrome edges & canvas-adjacent HUD text | `--scrim-edge-24`, `--scrim-bg-top/bottom/left/right` | Smooth edge contrast transition over bright terrain/FLIR pixels without blocking central 60% | Without scrim, `#ABB3BF`/`#E5E8EB` canvas labels over `#FFF5B8` drop below `2.1:1` | `ORIGINAL_REQUEST.md:11,62`, contrast script |
| 4 | Tokens / Text | Solid Text Token Hierarchy | `--text-primary: #E5E8EB`; `--text-secondary: #ABB3BF`; `--text-tertiary: #8F99A8`; `--text-muted: #738091` (solid `#111418` / disabled only) | Solid hex colors (zero text alpha) | `#E5E8EB` (`11.07–15.02:1`), `#ABB3BF` (`5.92–8.73:1`), `#8F99A8` (`4.59–6.41:1` on rail/card/popover) | `#738091` is `4.03:1` on `#1C2127` and `3.39:1` on `card/WHT`; prohibited for readable card text | `ORIGINAL_REQUEST.md:11`, `_colors.scss:27-34`, `_typography.scss:99` |
| 5 | Tokens / Blueprint Overrides | `--bp-*` Token & Tooltip Overrides | Override `--bp-surface-border-radius: 2px`, `--bp-surface-background-color-default-rest: #111418`, `--bp-typography-color-default-rest: #E5E8EB`, `--bp-typography-color-muted: #ABB3BF`, `--bp-emphasis-focus-color: #4C90F0`, and force `.bp6-tooltip` dark | CSS overrides after `blueprint.css` | Forces `2px` crisp corners on `.bp6-card`/`.bp6-button`/`.bp6-popover`/`.bp6-tag`/`.bp6-input`/`.bp6-dialog`; keeps tooltips dark-only | Default BP6 uses `4px` radius and inverts `.bp6-tooltip` to `#E5E8EB` bg in `.bp6-dark` | `surface.tokens.json:58`, `_tooltip.scss:83-94`, `tooltip/_common.scss:15-16` |
| 6 | Typography / i18n | Devanagari Font Stack & Tabular Numerals | Load `Geist`, `Geist_Mono`, `Noto_Sans_Devanagari`; apply `--bp-typography-family-default` / `mono` + `font-variant-numeric: tabular-nums` | `next/font/google` + `.tabular-nums` | Zero jitter on `10 Hz` countdowns, coordinates, INR formatting (`Intl.NumberFormat('en-IN')`), Devanagari glyph coverage | Missing `Noto Sans Devanagari` causes fallback tofu/metric mismatch for Hindi strings | `ORIGINAL_REQUEST.md:11,44`, `layout.tsx:5-13`, `typography.tokens.json:14-30` |
| 7 | Controls / Geometry | Control Heights, Chrome Dimensions & Targets | `4px` mode strip, `36px` navbar, `48px` rail, `320px` single drawer, `360px` inspector, `760px` max dock, `240px` legend card, `320×180` PiP; `30px` default / `24px` `.bp6-small` / `40px` `.bp6-large` rail & effector buttons | `--control-height: 30px`, `--control-height-sm: 24px`, `--control-height-lg: 40px` | All interactive pointer targets `>= 24×24px` (WCAG 2.2 SC 2.5.8); rail & effector buttons `40×40px` | Native HTML `disabled` removes ROE-vetoed buttons from focus order; must use `aria-disabled="true"` | `ORIGINAL_REQUEST.md:11,19-25,43,57`, `_button.scss:18-19,68-76` |
| 8 | Accessibility / Focus | `--border-active` Focus Rings | Visible `2px solid var(--border-active)` (`#4C90F0` / high-contrast `#8ABBFF`) with `outline-offset: 2px` on `:focus-visible`; `--bp-emphasis-focus-width: 2px` | Keyboard Tab / Shift+Tab navigation | Meets WCAG 2.2 SC 1.4.11 (`>= 3.0:1`: `#4C90F0` is `4.25–5.76:1`, `#8ABBFF` is `6.34–9.35:1`) & SC 2.4.11 | Never apply `.bp6-focus-disabled` permanently to suppress keyboard focus rings | `ORIGINAL_REQUEST.md:43`, `_focus-states.scss:12-25`, `emphasis.tokens.json:27-44` |
| 9 | Accessibility / Motion | `@media (prefers-reduced-motion: reduce)` Rules | Set `--bp-emphasis-transition-duration: 0ms`, `--bp-emphasis-motion-reduced: 1`; disable `.bp6-skeleton` shimmer, Blueprint overlay/drawer/toast/tab transitions, Tailwind `animate-pulse`/`spin`, 3D ring pulsing/rotation, dazzle flash; instant `0ms` camera cut | OS / browser `prefers-reduced-motion: reduce` | All status changes remain readable via static badges/text (`OPTICAL DAZZLE BLIND`, `RWR LOCK`) with zero motion sickness triggers | Unhandled in Blueprint `_skeleton.scss` and current `TacticalArena.tsx:1850-1908` | `ORIGINAL_REQUEST.md:44`, `PROJECT.md:81`, `emphasis.tokens.json:45-49`, `_skeleton.scss:32-48`, `TacticalArena.tsx:1115,1147,1386,1850-1908` |
| 10 | Symbology / MIL-STD-2525D | Hostile Constant Set | Frame: Diamond (45° square); Text/Badge: `#FA999C` (`6.55:1` on card/WHT); Stroke/3D: `#E76A6E` (`4.33:1` card/WHT, `>=3.0:1` UI); Glyph: `▲`; Outline: Solid; Label: `HOSTILE`; CoT: `a-h-A-M-F-Q` | `SEAD_RADAR_HUNTER`, `LOITERING_MUNITION`, `SWARM_FPV_KAMIKAZE`, `ISR_QUADCOPTER`, `DECOY_CHAFF_DRONE` | Distinguishable in grayscale via diamond frame + `▲` + solid border + `HOSTILE` label | Existing `#F43F5E` is `4.41:1` on `#1C2127`; use `#FA999C` for text & `#E76A6E`/`#F43F5E` for 3D/stroke | `ORIGINAL_REQUEST.md:12,63`, `cotExporter.ts:53`, `schemas.ts:21-27` |
| 11 | Symbology / MIL-STD-2525D | Friendly Constant Set | Frame: Rectangle (1.5:1); Text/Badge: `#8ABBFF` (`6.89:1` card/WHT); Stroke/3D: `#4C90F0` (`4.25:1` card/WHT); Outline: Solid; Label: `FRIEND` / `NODE-01..06`; CoT: `a-f-G-U-C-A` | 6 Battery Nodes (`RADAR_XTAR3D` .. `C2_SKYMASTER`) | Distinguishable in grayscale via rectangle frame + `NODE-0X` code | None | `ORIGINAL_REQUEST.md:12`, `cotExporter.ts:77`, `tewaPolicy.ts:41-121` |
| 12 | Symbology / MIL-STD-2525D | Civil / Neutral Constant Set | Frame: Circle (civil IFF air) / Square (civilian houses & avian); Text: `#72CA9B` (`6.90:1` card/WHT); Stroke/3D: `#32A467` / `#10B981`; Glyph: `●` + `🔒 WEAPONS LOCKED` (civil IFF) or `NEUTRAL`/`AVIAN`; CoT: `a-f-A-C-F` / `a-n-A` | `CIVIL_IFF_AIRCRAFT`, `AVIAN_BIOLOGICAL`, `CIVILIAN_HOUSES` | Unambiguous ROE protection without color via circle/square + `●` + `🔒 WEAPONS LOCKED` | `AVIAN_BIOLOGICAL` uses Neutral square (`a-n-A`), `CIVIL_IFF_AIRCRAFT` uses Circle + lock badge | `ORIGINAL_REQUEST.md:12,63`, `cotExporter.ts:49-58` |
| 13 | Symbology / MIL-STD-2525D | Unknown / Unverified Constant Set | Frame: Quatrefoil (4-lobed cloverleaf); Text: `#FBD065` (`9.28:1` card/WHT) or `#ABB3BF` (`6.44:1`); Glyph: `■`; Label: `UNK`; CoT: `a-u-A` | `UNKNOWN_UNVERIFIED`, tentative tracks | Distinguishable in grayscale via quatrefoil + `■` + `UNK` | Must render `UNK` + quatrefoil even before classification completes | `ORIGINAL_REQUEST.md:12,63`, `schemas.ts:29` |
| 14 | Symbology / Tactical Overlays | Prediction & Caution Constants | **Predict**: `#8ABBFF` / `#4C90F0`, dashed line (`4 3`), `40%` fill badge `PRED` / `WHAT-IF`, 3D belief cloud opacity `<= 0.55` (`0.55` max). **Caution**: `#FBB360` (`7.60:1`) / `#EC9A3C` (`6.00:1`) / `#FBBF24` (3D amber `vec3(0.98,0.75,0.14)`), glyph `◆`, 45° diagonal hatch, labels `ROE` / `SHADOW` / `CHANGE` / `STALE`, dotted outline when coasting/stale | Predicted paths, MCTS branches, viewshed radar-shadow, CUSUM, ROE vetoes, stale sources (`>2×` interval) | Replaces old crimson viewshed (`Shaders.ts:77`) with amber hatched zone; preserves grayscale legibility via dash/hatch/`◆` | Belief cloud opacity `> 0.55` fails spec; crimson viewshed fails colorblind/semantic separation | `ORIGINAL_REQUEST.md:12,34-35,40,63`, `Shaders.ts:73-78` |

---

## Edge Cases

| # | Feature | Input | Observed Behavior |
|---|---------|-------|-------------------|
| 1 | Worst-Case FLIR LWIR + Bloom Scrim | `OpticalShaderMode === "FLIR_LWIR"` hot peak `vec3(1.0, 0.96, 0.72)` (`#FFF5B8`) or bloom `#FFFFFF` behind floating card/rail/popover | `#738091` fails `4.5:1` on `#1C2127`/`#252A31`/`#2F343C` even at `1.0` opacity (`4.03`, `3.59`, `3.12`) and on `#111418` below `0.990` alpha. `#8F99A8` passes `>= 4.5:1` over `#FFFFFF` at `alpha >= 0.875` (`#111418`), `>= 0.925` (`#1C2127`), `>= 0.964` (`#252A31`). |
| 2 | Stacked 24px Edge Scrim + Translucent Chrome | `rgba(17,20,24,0.94)` rail over `rgba(17,20,24,0.85)` scrim over `#FFFFFF` | Effective alpha `0.991`, yielding `>= 4.52:1` for `#738091`, `>= 6.32:1` for `#8F99A8`, `>= 8.61:1` for `#ABB3BF`, `>= 14.81:1` for `#E5E8EB`. |
| 3 | Hover State Contrast Drop | Hovering a row/button changes background to `--surface-hover` (`#2F343C`) | `#8F99A8` drops to `4.35:1` (`< 4.5:1`) on `#2F343C`; components must use `#ABB3BF` (`5.92:1`) or `#E5E8EB` (`10.18:1`) on hovered items. |
| 4 | Blueprint v6 Dark Tooltip Inversion | Rendering `<Tooltip>` inside `.bp6-dark` without override | Blueprint `_tooltip.scss:83-94` applies `#E5E8EB` light background + `#404854` dark text; must override `.bp6-dark .bp6-tooltip` to `var(--surface-popover)` and `var(--text-primary)` to satisfy "Dark-only UI". |
| 5 | ROE-Vetoed Effector Keyboard Focus | User Tabs to ROE-vetoed `[1]..[4]` effector button | Native `disabled` removes button from Tab order and breaks `aria-describedby` discovery; must use `aria-disabled="true"` + `aria-describedby` + `cursor: not-allowed`. |
| 6 | Reduced Motion During Optical Dazzle | `selectedTrack.dazzled === true` with `prefers-reduced-motion: reduce` | White `animate-pulse bg-white/85` PiP overlay flash is suppressed; static `"OPTICAL DAZZLE BLIND"` badge and header announcement remain visible. |
| 7 | Grayscale / Colorblind Audit | Desaturated viewport (`filter: grayscale(100%)` / Playwright check) | Hostile (diamond + `▲` + solid), Friendly (rectangle + `NODE-0X`), Civil (circle + `●` + `🔒 WEAPONS LOCKED`), Neutral/Avian (square), Unknown (quatrefoil + `■` + `UNK`), Predict (dashed + 40% fill + `PRED`), Caution (45° hatch + `◆` + `ROE`/`SHADOW`/`CHANGE`) remain 100% distinguishable. |

---

## 3. Caveats

- `@blueprintjs/core@^6` is not yet installed in `dashboard/node_modules`; Blueprint v6 token names (`--bp-*`, `--bp6-*`) and SCSS behaviors were verified directly from the upstream `palantir/blueprint` `develop` branch (`@blueprintjs/core@6.24.0`). After M1 installs `@blueprintjs/core@^6`, spot-check `node_modules/@blueprintjs/core/lib/css/blueprint.css` for `.bp6-tooltip` and `--bp-*` variable names.
- `Noto Sans Devanagari` rendering assumes `next/font/google` network availability at build time or local font fallback in offline environments (`sans-serif` fallback).
- Contrast math assumes sRGB compositing (`alpha * fg + (1 - alpha) * bg`) per standard CSS blending and WCAG 2.2 relative luminance formula; `backdrop-filter: blur()` does not alter worst-case uniform `#FFF5B8` / `#FFFFFF` luminance.

---

## 4. Conclusion

M1 implementation of `src/styles/tokens.css`, `src/app/globals.css`, `src/app/layout.tsx`, and `src/types/v51.ts` (MIL-STD-2525D & semantic constants) MUST adopt the exact verified values above:
1. Scope `.bp6-dark` + `data-bp-color-scheme="dark"` at the root, load Blueprint v6 CSS before `tokens.css`, override `--bp-surface-border-radius: 2px` and dark-mode `.bp6-tooltip` inversion.
2. Use `--surface-rail: rgba(17, 20, 24, 0.94)`, `--surface-card: rgba(28, 33, 39, 0.94)`, `--surface-popover: rgba(37, 42, 49, 0.97)`, `--surface-hover: #2F343C`, `--bg-canvas: #111418`, and `24px` `#111418` edge gradient scrims so `#E5E8EB`, `#ABB3BF`, and `#8F99A8` pass `>= 4.5:1` even over worst-case FLIR `#FFF5B8` / `#FFFFFF`. Restrict `#738091` exclusively to solid `#111418` (`4.60:1`) or disabled/incidental states.
3. Enforce `>= 24×24px` targets (`40×40px` rail & effector buttons), `aria-disabled="true"` for focusable ROE-vetoed buttons, `2px solid var(--border-active)` (`#4C90F0`/`#8ABBFF`) `:focus-visible` rings, comprehensive `@media (prefers-reduced-motion: reduce)` CSS + WebGL2 instant-cut rules, and the complete MIL-STD-2525D shape + glyph + hatch/dash + color constant table.

---

## 5. Verification Method

1. **Contrast Math Re-verification:** Run the Node IEEE-754 sRGB luminance script against `tokens.css` variables (confirm `#8F99A8 >= 4.5:1` on `rail`/`card`/`popover` over `#FFF5B8` & `#FFFFFF`, `#ABB3BF >= 4.5:1` on `hover`, `#738091 >= 4.5:1` on `#111418`, and shade-5 semantic text `>= 4.5:1`).
2. **Blueprint v6 Token Audit (post-install in M1):** Inspect `dashboard/node_modules/@blueprintjs/core/lib/css/blueprint.css` for `--bp-surface-border-radius`, `.bp6-dark`, and `.bp6-tooltip`.
3. **Browser E2E / A11y Checks (M5):** Playwright computed-style contrast audit under `FLIR_LWIR` optical mode, grayscale screenshot visual check, `emulateMedia({ reducedMotion: 'reduce' })` animation/camera check, and keyboard-only Tab traversal across ROE-vetoed (`aria-disabled="true"`) effector buttons.
4. **Invalidation Conditions:** Any change to FLIR shader `hot` color in `Shaders.ts`, lowering surface opacity below the verified floors (`0.875` rail, `0.925` card, `0.964` popover), or placing `#738091` readable text onto `#1C2127`/`#252A31`/`#2F343C` invalidates WCAG 2.2 AA compliance.
