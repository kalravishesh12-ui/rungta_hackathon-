# BHARAT-SHIELD UI/UX Repair Implementation Plan

**Goal:** Eliminate UI occlusion, clipping, and blocked interactions throughout the supported dashboard shell.

**Architecture:** Keep the full-bleed canvas and current controls. Use shared responsive layout tokens to reserve safe areas for fixed panels, compact controls at the 1024px minimum, and anchor floating UI within the remaining canvas. Keep simulation and AI contracts unchanged.

**Tech Stack:** Next.js 16.5.1, React 19.3.1, TypeScript, Tailwind CSS 4, Blueprint.js 6, Zustand.

**Spec:** `docs/specs/ui-ux-repair.md`

## Global Constraints

- Supported operational viewport remains ≥1024 CSS pixels; narrower viewports remain read-only.
- Preserve existing tactical actions, keyboard shortcuts, selected-state behavior, and dark token palette.
- Add no dependencies and do not modify the simulation engine or API contracts.
- Use CSS layout and shared tokens for fixed shell geometry; avoid layout reads during render.

## Review Focus

- 1024×768 with a drawer open: header and dock must not cover rail controls or drawer/inspector actions.
- Any supported viewport with drawer plus expanded legend: the legend must not cover drawer content.
- Desktop with inspector and PiP expanded: PiP must occupy the remaining safe zone.
- Active critical alerts plus top chrome: alerts must not cover navigation or steal its pointer targets.
- Resize from compact to wide and back: PiP visibility and panel geometry must recover without stale minimized state.

---

### Task 1: Keep the status bar in one row

**Files:** `src/components/chrome/TopNavbar.tsx`, `src/styles/tokens.css`

- [x] Keep the 36px status bar on one row at supported widths. Use compact icon controls and an accessible metrics popover for secondary details when needed.
- [x] Keep the tool rail below the status bar with no header child extending into its hit area.
- [x] Verify at 1024×768, 1280×800, 1440×900, and 1920×1080; click all five rail buttons at 1024×768 and confirm their drawers open.

### Task 2: Reserve room for the drawer, inspector, and dock

**Files:** `src/components/chrome/ToolRail.tsx`, `src/components/FutureScrubber.tsx`, `src/components/inspector/EntityInspector.tsx`, `src/styles/tokens.css`

- [x] Place the dock in the central safe zone at 1024–1365px and keep its timeline and what-if controls usable in the reduced width.
- [x] Keep drawer and inspector actions clear of the dock; make panel content scroll vertically and prevent inspector tab overflow at 320px.
- [x] Verify each drawer at 1024×768, the Red-Team drawer at 1280×800, and lower drawer content, inspector tabs, and effector actions in the local preview.

### Task 3: Keep the map legend clear of the drawer

**Files:** `src/components/overlays/MapLegend.tsx`, `src/components/chrome/ToolRail.tsx`, `src/styles/tokens.css`

- [x] Hide the legend while any drawer is open so its translucent surface cannot bleed through or compete with drawer content; restore it when the drawer closes.
- [x] Verify at 1024×768 with Layers open and confirm the legend can be reopened after closing the drawer.

### Task 4: Place PiP and notifications in safe areas

**Files:** `src/components/overlays/PipPodOverlay.tsx`, `src/components/overlays/NotificationLayer.tsx`, `src/components/overlays/WebGlRecoveryBanner.tsx`, `src/components/C2Dashboard.tsx`

- [x] Anchor expanded PiP and its restore chip in the central safe area; auto-minimize below 1366px and restore on widening unless the user manually changed the minimized state.
- [x] Migrate legacy Blueprint popovers to `PopoverNext` and position notification content within the computed safe lane.
- [x] Verify at 1024×768, 1440×900, and 1920×1080 with expanded/minimized PiP, active alerts, and notification center open; no positioning warnings appeared.

### Task 5: Prevent repeated alert noise and preserve keyboard access

**Files:** `src/components/C2Dashboard.tsx`, `src/components/overlays/ContextMenuOverlay.tsx`, `src/components/overlays/TacticalSummaryTable.tsx`, `src/components/overlays/HotkeysDialog.tsx`, `src/components/overlays/OmnibarModal.tsx`

- [x] Emit one critical alert per sustained breach track and reset its dedupe state when the breach clears or the simulation state resets.
- [x] Keep context menus inside the central safe area, give modal portals priority over floating PiP, and provide a keyboard-operable PiP corner control.
- [x] Verify context menu bounds and Escape dismissal, drawer Escape behavior, hotkeys dialog layout, and command/modal stacking; the summary panel now uses the same safe-area geometry and scrolls in both axes.

### Task 6: Final UI review

**Files:** No source files unless the review finds a regression.

- [x] Review the dashboard shell at 1024×768, 1280×800, 1440×900, and 1920×1080 with drawers, inspector, dock, PiP, critical alerts, notifications, legend, and modal surfaces.
- [x] Run `npm run lint` and `npm run build` after source edits.
- [x] Confirm no unintended intersections in reviewed combinations, no inspector-tab clipping, and no Blueprint popover warnings. Leave behavior below 1024px unchanged.

### Task 7: Playable third-person hostile drone

**Files:** `cpp/shield_kernel.cpp`, `cpp/build_wasm.sh`, `src/engine/wasmKernel.ts`, `src/engine/battlefieldSim.ts`, `src/components/C2Dashboard.tsx`, `src/components/TacticalArena.tsx`, `src/components/drawers/RedTeamDrawer.tsx`, `src/components/drawers/LayersDrawer.tsx`, tests.

- [ ] Add a bounded pilot-input API to the Wasm truth-target simulation so the player steers the same incoming target seen by sensors and defenses; stopping control restores scenario autopilot.
- [ ] Add start/stop controls for the selected active hostile, a third-person chase camera, keyboard flight HUD, and key handling that does not trigger dashboard shortcuts while piloting.
- [ ] Verify control bounds, mode transitions, neutralization handling, and return to autopilot with regression tests.
- [ ] Verify the pilot flow and existing defense response in Playwright at 1024×768 and 1920×1080; run lint, full unit tests, E2E, and production build after rebuilding Wasm.
