# Spec: BHARAT-SHIELD UI/UX Repair — V1

Status: Approved scope (user approved the proposed plan in chat on 2026-12-09).

## Objective

Repair UI layout and interaction glitches across the supported desktop dashboard. At every supported viewport, navigation and operational controls must remain visible, reachable, and unblocked while drawers, the inspector, dock, PiP, notifications, and popovers are open.

## Commands

- Dev preview: `npm run dev -- --hostname 127.0.0.1`
- Lint: `npm run lint`
- Production build: `npm run build`

## Project Structure

- `src/components/chrome/` — status bar, rail, and mode strip.
- `src/components/drawers/` and `src/components/inspector/` — fixed panels and their scrollable content.
- `src/components/overlays/` — PiP, map legend, notifications, menus, dialogs, and accessible summary.
- `src/components/FutureScrubber.tsx` — bottom timeline and what-if dock.
- `src/styles/tokens.css` — shared layout, color, and accessibility tokens.
- `src/store/c2Store.ts` — UI state and notification coalescing.

## Code Style

Keep the current React/TypeScript component patterns and Blueprint/Tailwind styling. Prefer shared CSS tokens and responsive CSS layout rules over runtime DOM measurements. Preserve semantic controls and visible focus states.

```tsx
<aside className="fixed flex min-h-0 flex-col bg-[var(--surface-rail)]">
  <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
</aside>
```

## Testing Strategy

Review the live UI manually at 1024×768, 1280×800, 1440×900, and 1920×1080. Check each drawer, inspector states, expanded/collapsed PiP, legend, dock, active alerts, command palette, context menu, summary table, dialogs, and popovers. Run lint and a production build after implementation. Do not add dependencies or change simulation tests.

## Boundaries

- **Always:** Preserve the 1024px minimum, current tactical information and actions, dark token palette, single-open-drawer behavior, keyboard access, and the read-only notice below 1024px.
- **Ask first:** Change behavior below 1024px; alter operational action semantics or simulation/AI behavior; add dependencies.
- **Never:** Modify the C++/Wasm engine, API contracts, secrets, or unrelated configuration as part of this UI repair.

## Success Criteria

- The status bar remains one row within its 36px shell and never intercepts tool-rail clicks.
- No unintended overlap hides content or controls among the drawer, inspector, dock, legend, PiP, alerts, or floating overlays at supported viewports.
- Inspector and drawer content remain reachable with vertical scrolling and have no horizontal clipping.
- PiP and its restore control occupy a safe area and remain reachable after viewport resizing.
- Popovers position within the viewport without the Blueprint React 19 positioning warning.
- A sustained critical condition does not repeatedly inflate an alert count or announce duplicate assertive alerts every UI refresh.
- Keyboard focus remains visible and dialogs/menus close through the existing Escape priority.

## Out of Scope (Deferred)

- Full operational tablet and phone layouts below 1024px.
- Changes to simulation, engagement, AI, or data-export behavior.
- Visual rebranding or new dependencies.

## Open Questions

None for the approved scope.

## Approved Scope Extension: Playable Hostile Drone

User-requested on 2026-12-09: let the operator pilot an incoming hostile drone in a third-person view to experience the existing anti-drone defense response.

- Start and stop piloting the selected active hostile track from Red-Team controls.
- Use a third-person chase camera and keyboard flight controls: W/S throttle, A/D turn, Q/E descend/climb.
- Apply pilot inputs to the same C++/Wasm truth target that sensors and defenses already observe; preserve existing sensing, ROE, and engagement decisions.
- When piloting stops, restore the target's scenario autopilot and the prior camera mode. If defenses neutralize the drone, end piloting and report the outcome.
- Keep the feature simulation-only and preserve the supported 1024px minimum and narrow-width read-only notice.
