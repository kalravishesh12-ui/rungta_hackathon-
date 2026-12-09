# Capability Map: BHARAT-SHIELD UI/UX Repair

Status: Approved scope (user approved the proposed UI repair plan in chat on 2026-12-09).

| Module ID | Responsibility | Depends on |
|---|---|---|
| `chrome-layout` | Single-row status bar; responsive safe zones for the rail, drawer, inspector, legend, and dock | — |
| `overlay-placement` | PiP, notifications, popovers, summary panel, context menu, and dialog placement above the shell | `chrome-layout` |
| `interaction-polish` | Keyboard/focus behavior and duplicate alert feedback under sustained conditions | `chrome-layout`, `overlay-placement` |

Build order: `chrome-layout` → `overlay-placement` → `interaction-polish` → viewport review.
