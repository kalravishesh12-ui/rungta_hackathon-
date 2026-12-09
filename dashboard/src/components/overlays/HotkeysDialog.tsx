"use client";

import { Dialog, HTMLTable } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";

const HOTKEY_ROWS: ReadonlyArray<[string, string]> = [
  ["⌘ / Ctrl + K", "Open Omnibar Command Palette"],
  ["Space", "Pause / resume simulation (outside text/slider focus)"],
  ["← / → (Shift)", "Step focused timeline slider 1s / 5s"],
  ["Esc", "Close layer-by-layer: Omnibar → dialog → drawer → armed → selection"],
  ["L  A  D  Y  R", "Toggle Layers, Assets, Data, Analytics, or Red-Team drawer"],
  ["1 – 4, Enter", "Arm effector [1–4] for 4s; Enter or 2nd click confirms"],
  ["[  /  ]", "Previous / next track by threat rank"],
  ["T", "Jump timeline playhead to NOW"],
  ["Home", "Reset 3D camera to OVERVIEW"],
  ["V  /  N", "Toggle Drone FPV / Node Boresight camera mode"],
  ["W/S · A/D · Q/E", "Pilot selected hostile: speed, turn, altitude (Red-Team)"],
  ["M", "Mute / unmute tactical audio"],
  ["?", "Open / close this keyboard cheat sheet"],
];

export function HotkeysDialog() {
  const hotkeysOpen = useC2Store((s) => s.hotkeysOpen);
  const setHotkeysOpen = useC2Store((s) => s.setHotkeysOpen);

  return (
    <Dialog
      isOpen={hotkeysOpen}
      onClose={() => setHotkeysOpen(false)}
      title="Keyboard Shortcuts (?)"
      portalClassName="v51-dialog-portal"
      style={{ width: 520 }}
      className="bp6-dark !max-w-[92vw] !bg-[var(--surface-popover)] !text-[var(--text-primary)]"
    >
      <div className="max-h-[70vh] overflow-auto p-3">
        <HTMLTable compact striped className="w-full text-[12px]">
          <thead>
            <tr>
              <th>Key</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {HOTKEY_ROWS.map(([key, desc]) => (
              <tr key={key}>
                <td>
                  <kbd className="rounded-[2px] border border-[var(--surface-border-strong)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                    {key}
                  </kbd>
                </td>
                <td className="text-[var(--text-secondary)]">{desc}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      </div>
    </Dialog>
  );
}
