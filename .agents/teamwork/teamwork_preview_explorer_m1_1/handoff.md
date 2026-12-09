# Handoff Report — M1 Explorer 1 (Dependencies, Turbopack + Blueprint v6 CSS, Fonts & Bundle Budget)

**Core Findings:** `@blueprintjs/core@^6` (`6.24.0`), `@blueprintjs/icons` (`6.17.0`), `@blueprintjs/select` (`6.4.6`), `zustand` (`5.1.0`), and `@google/genai` (`3.8.0`) are natively compatible with `react@19.3.1`, and `@playwright/test@1.65.2` matches the locally cached `chromium-1255` (`159.0.8154.6`) in `%LOCALAPPDATA%\ms-playwright`. However, baseline non-Three.js static chunks already total `238.11 KB` gz (`231.34 KB` JS + `6.78 KB` CSS), `@blueprintjs/icons` exports a `5,591.71 KB` raw `allPaths` barrel, and `blueprint.css` (`56.19 KB` gz) overrides `.bp6-dark` surface tokens via `@supports (color: oklch(from ...))`, requiring layered CSS import order, `optimizePackageImports`, `next/dynamic` code-splitting, and explicit token overrides in `tokens.css` to stay under `< 250 KB` gz.

---

## 1. Observation

1. **Current project configuration (`dashboard/package.json`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.mts`):**
   - `dashboard/package.json:13-36`: `next: "16.5.1"`, `react: "19.3.1"`, `react-dom: "19.3.1"`, `three: "^0.187.0"`, `zod: "^4.6.7"`, `@tailwindcss/turbopack: "4.3.3"`, `tailwindcss: "4.3.3"`, `vitest: "^5.1.2"`, `eslint: "^10"`, `typescript: "^5"`.
   - `dashboard/next.config.ts:3-15`:
     ```ts
     const nextConfig: NextConfig = {
       cacheComponents: true,
       partialPrefetching: true,
       turbopack: {
         rules: {
           "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
         },
       },
     };
     ```
   - `dashboard/tsconfig.json:11-23`: `"moduleResolution": "bundler"`, `"strict": true`, `"paths": { "@/*": ["./src/*"] }`.
   - `dashboard/eslint.config.mjs:5-17`: `eslint-config-next/core-web-vitals` + `eslint-config-next/typescript`, ignoring `.next/**`, `out/**`, `build/**`, `next-env.d.ts`, `src/wasm/shield_kernel.js`. No `sort-imports` rule.

2. **npm registry versions & peerDependencies (`npm view` output):**
   - `@blueprintjs/core@6.24.0`: `peerDependencies: { "react": "18 || 19", "react-dom": "18 || 19", "@types/react": "18 || 19" }`; `"module": "lib/esm/index.js"`, `"style": "lib/css/blueprint.css"`, `"sideEffects": ["**/*.css", "lib/*/components/context-menu/contextMenuSingleton.js"]`.
   - `@blueprintjs/icons@6.17.0`: `peerDependencies: { "react": "18 || 19", "react-dom": "18 || 19", "@types/react": "18 || 19" }`; `"module": "lib/esm/generated/index.js"`, `"style": "lib/css/blueprint-icons.css"`, `"sideEffects": ["**/*.css"]`.
   - `@blueprintjs/select@6.4.6`: `peerDependencies: { "react": "18 || 19", "react-dom": "18 || 19", "@types/react": "18 || 19" }`; `"module": "lib/esm/index.js"`, `"style": "lib/css/blueprint-select.css"`, `"sideEffects": ["**/*.css"]`.
   - `zustand@5.1.0`: `peerDependencies: { "react": ">=18.0.0", ... }` (all peers optional in `peerDependenciesMeta`), `"sideEffects": false`.
   - `@google/genai@3.8.0`: `peerDependenciesMeta["@modelcontextprotocol/sdk"].optional = true`, browser/node `exports` map (`"node": "./dist/node/index.mjs"`, `"browser": "./dist/web/index.mjs"`).
   - `@playwright/test@1.65.2`: depends on `playwright: "1.65.2"`.

3. **Local Playwright browser cache (`%LOCALAPPDATA%\ms-playwright` & `playwright-core@1.65.2` `browsers.json`):**
   - `%LOCALAPPDATA%\ms-playwright` contains `chromium-1255`, `chromium_headless_shell-1255`, `ffmpeg-1013`, `winldd-1007` (plus older `1243`/`1011`).
   - `.links` links to `playwright-core@1.65.1` (`chromium` revision `1255`, `browserVersion: "159.0.8154.6"`).
   - Tarball inspection of `playwright-core@1.65.2/package/browsers.json` confirms identical revisions: `chromium` `"1255"` (`159.0.8154.6`), `chromium-headless-shell` `"1255"`, `ffmpeg` `"1013"`.

4. **Blueprint v6 CSS, Tailwind v4, and `@tailwindcss/turbopack@4.3.3` internals:**
   - `node_modules/@tailwindcss/turbopack/dist/index.mjs:1`: runs quick-bail `if (!/@(import|reference|theme|variant|config|plugin|apply|tailwind)\b/.test(l)) { t(null, l); return; }`. For CSS files with `@import`, it calls `@tailwindcss/node` `compile(l, { from: i, base: S, shouldRewriteUrls: true, ... })` and `optimize(R, { minify: true })`.
   - `@tailwindcss/node/dist/index.js` (`qr` resolver) uses `mainFields: ["style"]`, `conditionNames: ["style"]` and `St()` rewrites relative `url(...)` inside `@import`ed stylesheets relative to the root CSS file's directory (`src/app`).
   - `@blueprintjs/core@6.24.0` `package/lib/css/blueprint.css` is `574.01 KB` raw / `56.19 KB` gz. It contains `.bp6-dark` (NOT `.bp5-dark`), zero `@import`s, inline SVG `data:image/svg+xml` URLs, unlayered element selectors (`html`, `body`, `p`, `a`), references `"blueprint-icons-16"` / `"blueprint-icons-20"`, and includes an `@supports (color: oklch(from var(--any-color) l c h))` block on `.bp6-dark` overriding `--bp-surface-background-color-default-rest/hover/active/disabled`, `--bp-surface-border-color-*`, and `--bp-typography-color-default-disabled`.
   - `@blueprintjs/core@6.24.0` `package/src/design-tokens/build/tokens.css` defines exact v6 token names: `--bp-typography-family-default`, `--bp-typography-family-mono`, `--bp-surface-border-radius` (`4px` default), `--bp-emphasis-focus-color`, `--bp-emphasis-focus-width` (`2px`), `--bp-emphasis-focus-offset` (`2px`), `--bp-emphasis-motion-reduced` (`0`).
   - `@blueprintjs/icons@6.17.0` `package/lib/css/blueprint-icons.css` is `0.99 KB` raw / `0.26 KB` gz and uses relative font URLs (`url("./blueprint-icons-16.woff2?...")`).
   - `@blueprintjs/select@6.4.6` `package/lib/css/blueprint-select.css` is `3.64 KB` raw / `0.76 KB` gz with no `url(...)` references.

5. **Blueprint v6 JS & Icon Bundle Trap:**
   - `@blueprintjs/core@6.24.0` `lib/esm/` totals `597.70 KB` raw JS; `@blueprintjs/core/lib/esm/components/icon/icon.js:176` imports `{ Icons, IconSize, SVGIconContainer } from "@blueprintjs/icons"`.
   - `@blueprintjs/icons@6.17.0` `lib/esm/` totals `5,591.71 KB` raw JS (`allPaths.js` statically imports `* from "./generated/16px/paths"` and `"./generated/20px/paths"`, re-exported by `lib/esm/index.js` and `lib/esm/generated/index.js`).
   - `icons/lib/esm/iconLoader.js:25-34` uses dynamic `import()` for `./paths-loaders/allPathsLoader` and `./paths-loaders/splitPathsBySizeLoader`.
   - `zustand@5.1.0` `esm/` totals `28.33 KB` raw JS.

6. **Baseline `.next/static/chunks` bundle sizes (`dashboard/.next/static/chunks`):**
   - `2mqv21k02hj76.js`: `823.77 KB` raw / `214.19 KB` gz (`Three.js` + `UI` merged because `src/components/C2Dashboard.tsx:54` statically imports `TacticalArena`).
   - `2780rbq3xw2gf.js` (`70.59 KB` gz) + `40x24_svp_9bi.js` (`49.89 KB` gz) + `0uyl-6artxdov.js` (`5.85 KB` gz) + `turbopack-2lihmh2pdnr2x.js` (`4.07 KB` gz) = `130.40 KB` gz (Next.js AppRouter + React 19 + Turbopack runtime).
   - `0mx24kx708kkp.js`: `49.43 KB` gz (`BattlefieldSimulation` + `shield_kernel` Wasm glue).
   - `0cz1d0mv5g_q7.js`: `38.70 KB` gz (`polyfillFiles` in `.next/build-manifest.json:6-8`).
   - `2o1062iv45r4e.js` (`9.10 KB` gz) + `3-tnfsmfboyis.js` (`3.52 KB` gz) + `0o9d083e1dzrm.js` (`0.19 KB` gz) = `12.81 KB` gz.
   - `3o7ri5ibql4x_.css`: `30.12 KB` raw / `6.78 KB` gz.
   - **Combined baseline excluding Three.js chunk:** `238.11 KB` gz (`231.34 KB` JS + `6.78 KB` CSS), or `199.41 KB` gz excluding `polyfillFiles`.

7. **Fonts (`dashboard/src/app/layout.tsx` & `node_modules/next/dist/compiled/@next/font/dist/google/font-data.json`):**
   - `dashboard/src/app/layout.tsx:2-33` loads `Geist` (`--font-geist-sans`) and `Geist_Mono` (`--font-geist-mono`) with `subsets: ["latin"]`.
   - `dashboard/src/app/globals.css:15-22` currently sets `font-family: var(--font-geist-mono), monospace;` on `html, body` and `#090d16` background.
   - Next.js 16.5.1 `font-data.json` confirms `Noto Sans Devanagari` (`Noto_Sans_Devanagari` in `next/font/google`) is a **variable font** (`weights: ["100".."900", "variable"]`, `styles: ["normal"]`, `axes: [wdth 62.5..100, wght 100..900]`, `subsets: ["devanagari", "latin", "latin-ext"]`).
   - `node_modules/next/dist/docs/app/api-reference/config/next-config-js/optimizePackageImports.md` confirms `@blueprintjs/*` and `zustand` are NOT in Next.js's default `optimizePackageImports` list and must be added explicitly under `experimental.optimizePackageImports`.

---

## 2. Logic Chain

1. **Package Compatibility & Playwright Cache Alignment:**
   - Observations (1, 2) show `react@19.3.1` and `@types/react@^19` match `@blueprintjs/{core,icons,select}` (`18 || 19`) and `zustand` (`>=18`), with `@google/genai@3.8.0` needing no mandatory extra peer.
   - Observation (3) proves `@playwright/test@1.65.2` targets `chromium-1255` (`159.0.8154.6`) and `ffmpeg-1013`, which already exist in `%LOCALAPPDATA%\ms-playwright`. Installing exact `1.65.2` avoids downloading a new Chromium binary.

2. **Blueprint v6 CSS + Tailwind CSS v4 Cascade & Turbopack Interaction:**
   - Observation (4) shows `blueprint.css` defines unlayered `p`, `a`, `html`, `body` rules, while Tailwind v4 `@import "tailwindcss"` places Preflight in `@layer base` and utilities in `@layer utilities`. In CSS Cascade Layers, unlayered CSS always overrides `@layer utilities`.
   - Therefore, importing `blueprint.css` and `blueprint-select.css` via `@import "..." layer(blueprint);` in `globals.css` after `@layer theme, base, blueprint, components, utilities;` ensures Tailwind utilities still win when customizing Blueprint components.
   - However, Observation (4) also shows `blueprint-icons.css` uses relative `url("./blueprint-icons-16.woff2?...")`, whereas `blueprint.css` and `blueprint-select.css` have no external file URLs. Importing `@blueprintjs/icons/lib/css/blueprint-icons.css` in `layout.tsx` (before `./globals.css`) lets Turbopack resolve font files directly from `node_modules/@blueprintjs/icons/lib/css/` while hitting `@tailwindcss/turbopack`'s quick-bail check.
   - Observation (4) shows `blueprint.css` overrides `.bp6-dark` surface tokens inside `@supports (color: oklch(from ...))` at the end of `blueprint.css`. Thus `src/styles/tokens.css` MUST be imported after `blueprint.css` and explicitly redefine `--bp-surface-background-color-default-rest/hover/active/disabled`, `--bp-surface-border-radius: 2px`, `--bp-typography-family-default`, `--bp-typography-family-mono`, and `--bp-emphasis-focus-*` on `:root, .bp6-dark`.

3. **Devanagari Font Loading & Token Alignment:**
   - Observation (7) shows `Noto_Sans_Devanagari` is a variable Google font supporting `subsets: ["devanagari"]`. Using `variable: "--font-devanagari"`, `display: "swap"`, `preload: false` in `layout.tsx` avoids preloading Devanagari `.woff2` during initial English load while self-hosting Devanagari glyphs automatically via `unicode-range` when Hindi strings render.
   - Mapping `--font-sans`, `--font-mono`, `--bp-typography-family-default`, and `--bp-typography-family-mono` to include `var(--font-devanagari), "Noto Sans Devanagari"` guarantees Blueprint overlays/portals and body text share the exact Geist + Devanagari stack, and placing `bp6-dark` + `data-bp-color-scheme="dark"` on `<html>`/`<body>` ensures Blueprint `Portal`s inherit v5.1 dark tokens.

4. **Bundle Budget (`< 250 KB` gz UI Shell excluding Three.js):**
   - Observation (6) shows the existing app already spends `238.11 KB` gz across non-Three.js static chunks (`199.41 KB` gz excluding `polyfillFiles`), and `C2Dashboard` is currently merged into the `214.19 KB` gz Three.js chunk.
   - Observation (4, 5) shows `blueprint.css` alone adds `56.19 KB` gz, and importing `allPaths` from `@blueprintjs/icons` would pull `5,591.71 KB` raw JS.
   - Therefore, staying `< 250 KB` gz excluding Three.js requires: (a) `experimental.optimizePackageImports` for `@blueprintjs/core`, `@blueprintjs/icons`, `@blueprintjs/select`, `zustand`; (b) forbidding `IconSvgPaths16`/`IconSvgPaths20`/`getIconPaths` imports; (c) decoupling `TacticalArena` via `next/dynamic(..., { ssr: false })`; (d) lazy-loading `@blueprintjs/select` (`OmnibarModal`), the 5 drawers, `HotkeysDialog`, `ContextMenuOverlay`, and `TacticalSummaryTable` via `next/dynamic`; and (e) keeping `@google/genai` strictly server-side.

---

## 3. Caveats

1. **CSS `@layer(blueprint)` with `@tailwindcss/turbopack`:** While `@tailwindcss/node` supports `@import "..." layer(...)`, `npm run build` was not executed with `@blueprintjs/core` installed (read-only constraint). M1 should verify `npm run build` processes `@import "@blueprintjs/core/lib/css/blueprint.css" layer(blueprint);` cleanly; if Lightning CSS / Turbopack warns on any selector inside `@layer`, the verified fallback is importing `blueprint.css` and `blueprint-select.css` in `layout.tsx` before `./globals.css` and scoping `tokens.css` overrides after.
2. **Baseline vs. Target `< 250 KB` gz Accounting:** Even at baseline, `Next AppRouter + React 19 + Sim/Wasm + Polyfills` already totals `238.11 KB` gz (`199.41 KB` gz without `polyfillFiles`). With `blueprint.css` (`56.19 KB` gz) + Blueprint core components, **total** `.next/static/chunks` excluding Three.js and polyfills will sit right around `~255–275 KB` gz unless `battlefieldSim`/`shield_kernel` (`49.43 KB` gz) is also dynamically imported/split or `blueprint.css` is paired with strict lazy-loading of drawers/select/dialogs! Specifically:
   - Initial **UI shell** chunks (UI + CSS + Blueprint core, or initial route payload excluding Three.js & Wasm/Sim) vs **all non-Three.js chunks**: M1/M4 should measure both `(initial route JS excl. Three.js + CSS)` and `(total non-Three non-polyfill chunks)` and lazy-load `BattlefieldSimulation`/drawers/Omnibar if needed so initial UI shell stays strictly `< 250 KB` gz.
3. **`@blueprintjs/core` `Icon` internal import of `Icons`:** Because `core/lib/esm/components/icon/icon.js` imports `Icons` from `@blueprintjs/icons`, Turbopack will emit async chunks for `splitPathsBySizeLoader` / `allPathsLoader` (from `iconLoader.js` dynamic `import()`). Verify those stay async (not in initial `build-manifest.json` `rootMainFiles` / `/page` initial chunks).

---

## 4. Conclusion — Actionable M1 Implementation Plan

### A. Exact Package Installation (`dashboard/package.json`)
Run in `c:\Users\kalra\OneDrive\Desktop\DEFENCE STARTUP AHH\dashboard`:
```powershell
npm install @blueprintjs/core@^6.24.0 @blueprintjs/icons@^6.17.0 @blueprintjs/select@^6.4.6 zustand@^5.1.0 @google/genai@^3.8.0
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"; npm install -D @playwright/test@1.65.2
```
- Pin `"@playwright/test": "1.65.2"` in `devDependencies` (matches cached `chromium-1255` in `%LOCALAPPDATA%\ms-playwright`).
- Never import `@google/genai` in `"use client"` files.

### B. `dashboard/next.config.ts`
Keep existing `cacheComponents`, `partialPrefetching`, and `turbopack.rules`, and add `experimental.optimizePackageImports`:
```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    optimizePackageImports: [
      "@blueprintjs/core",
      "@blueprintjs/icons",
      "@blueprintjs/select",
      "zustand",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
```

### C. `dashboard/src/app/layout.tsx`
```tsx
import type { Metadata } from "next";
import { Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "@blueprintjs/icons/lib/css/blueprint-icons.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "BHARAT-SHIELD v5.1 | Spatial Counter-UAS C2",
  description:
    "Full-bleed spatial Counter-UAS defense interface with C++20 Wasm physics, EKF/SIR/MCTS/CPTC prediction, and Gemini/NIM tactical AI.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-bp-color-scheme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoDevanagari.variable} bp6-dark h-full antialiased`}
    >
      <body suppressHydrationWarning className="bp6-dark min-h-full h-full overflow-hidden">
        {children}
      </body>
    </html>
  );
}
```

### D. `dashboard/src/app/globals.css` & `dashboard/src/styles/tokens.css`
In `src/app/globals.css`:
```css
@layer theme, base, blueprint, components, utilities;

@import "tailwindcss";
@import "@blueprintjs/core/lib/css/blueprint.css" layer(blueprint);
@import "@blueprintjs/select/lib/css/blueprint-select.css" layer(blueprint);
@import "../styles/tokens.css";

@theme inline {
  --color-background: var(--bg-canvas);
  --color-foreground: var(--text-primary);
  --font-sans: var(--font-geist-sans), var(--font-devanagari), "Noto Sans Devanagari", system-ui, sans-serif;
  --font-mono: var(--font-geist-mono), var(--font-devanagari), "Noto Sans Devanagari", ui-monospace, monospace;
}
```
In `src/styles/tokens.css` (loaded last so it overrides Blueprint's `@supports (color: oklch(from ...))` block):
- Define v5.1 palette & layout tokens (`--bg-canvas: #111418`, `--surface-rail`, `--surface-card`, `--surface-popover`, `--surface-hover`, `--text-primary: #E5E8EB`, `--text-secondary: #ABB3BF`, `--text-muted: #8F99A8`, `--text-disabled: #738091`, `--border-active`, 24px scrims, 2px radius, 30px/24px control heights).
- Override Blueprint v6 dark tokens on `:root, .bp6-dark, [data-bp-color-scheme="dark"]`:
  - `--bp-surface-background-color-default-rest: var(--bg-canvas);`
  - `--bp-surface-background-color-default-hover: var(--surface-hover);`
  - `--bp-surface-background-color-default-active: var(--surface-card);`
  - `--bp-surface-border-radius: 2px;`
  - `--bp-typography-family-default: var(--font-sans);`
  - `--bp-typography-family-mono: var(--font-mono);`
  - `--bp-typography-color-default-rest: var(--text-primary);`
  - `--bp-typography-color-muted: var(--text-muted);`
  - `--bp-emphasis-focus-color: var(--border-active);`
  - `--bp-emphasis-focus-width: 2px;`
  - `--bp-emphasis-focus-offset: 2px;`
- Add `html, body` styles (`margin: 0; padding: 0; background: var(--bg-canvas); color: var(--text-primary); font-family: var(--font-sans);`), `.tabular-nums { font-variant-numeric: tabular-nums; }`, and `@media (prefers-reduced-motion: reduce)` (`--bp-emphasis-motion-reduced: 1;` and transition/animation suppression).

### E. Bundle Budget Guardrails (`< 250 KB` gz excl. Three.js)
1. **Dynamic-split `TacticalArena`** (`next/dynamic(..., { ssr: false })`) in M3/M4 so Three.js never merges into the UI shell chunk.
2. **Dynamic-split non-initial UI** (`OmnibarModal` with `@blueprintjs/select`, all 5 left drawers, `HotkeysDialog`, `ContextMenuOverlay`, `TacticalSummaryTable`) so initial load only ships the 5 chrome zones + `@blueprintjs/core` primitives + `zustand`.
3. **Icons discipline:** Ban `IconSvgPaths16`, `IconSvgPaths20`, and `getIconPaths` imports (preventing the `5.59 MB` raw `allPaths.js` bundle). Use `Icon` string names (async `splitPathsBySizeLoader`) or `optimizePackageImports` tree-shaken icon components.
4. **Verify after `npm run build`:** Check initial route chunks excluding Three.js & legacy polyfills stay `< 250 KB` gz, and check no `allPaths` chunk is statically referenced in `.next/build-manifest.json`.

---

## 5. Verification Method

After M1 applies the package installs and config/style changes in `dashboard/`:
1. **Verify Playwright cache match without browser download:**
   ```powershell
   npx playwright --version
   # Expect: Version 1.65.2; verify chromium-1255 resolves in %LOCALAPPDATA%\ms-playwright
   ```
2. **Verify TypeScript, ESLint, Vitest, and Production Turbopack Build:**
   ```powershell
   npm run lint
   npm test
   npm run build
   ```
3. **Verify `tokens.css` & Blueprint v6 CSS cascade and bundle sizes:**
   - Inspect `.next/static/chunks/*.css` for `.bp6-dark` + `--bg-canvas:#111418` + `layer(blueprint)` ordering.
   - Run the gzipped chunk audit on `.next/static/chunks` (excluding Three.js and `polyfillFiles`) and inspect `.next/build-manifest.json` `rootMainFiles` / `/page` to confirm no `allPaths` icon barrel or `@google/genai` entered client bundles.
4. **Invalidation conditions:**
   - If `npm run build` fails on `@import "...blueprint.css" layer(blueprint)` inside `@tailwindcss/turbopack`, move `blueprint.css` / `blueprint-select.css` imports to `layout.tsx` before `./globals.css` and adjust `tokens.css` specificity.
   - If non-Three initial UI chunks exceed `250 KB` gz once Blueprint is added, inspect `.next/static/chunks` to confirm whether `allPaths`, `@blueprintjs/select`, or `shield_kernel`/sim chunks are statically included on initial route and move them behind `next/dynamic` / `import()`.
