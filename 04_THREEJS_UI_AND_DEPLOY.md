# BHARAT-SHIELD v4.0 — Three.js 3D Arena, Accessible HUD & PromptWars Deployment

- **Target Framework:** Next.js 15 (App Router) + React 19 + Three.js (`three`) + Tailwind CSS + Vitest
- **Deployment Target:** Vercel (Public Production URL)
- **Repository Rules:** Public GitHub repository ending in `.git`, 1 branch (`main`), total footprint $< 2\text{ MB}$ (hard limit: $10\text{ MB}$).

---

## 1. Three.js Procedural 3D Multi-Node Battlefield (`src/components/TacticalArena.tsx`)

To keep the repository well under $2\text{ MB}$ and maintain a smooth $60\text{ FPS}$ on integrated laptop graphics without external `.glb` model downloads, every tactical node, sensor beam, predicted flight path, covariance sphere, and kinetic engagement is constructed procedurally using Three.js primitives (`BufferGeometry`, `LineSegments`, `Points`, and additive materials).

### 1.1 Procedural 3D Models & Cascade Damage Visuals for the 6 Battery Nodes

| Node ID | Procedural 3D Geometry | Live Animation & Damage Visuals |
| :--- | :--- | :--- |
| **NODE-01 (X-TAR3D Radar)** | Flatbed trailer chassis + elevating mast + rotating planar phased-array panel + translucent volumetric scan wedge (`ConeGeometry` / sector arc) | Array rotates continuously at $60\text{ rpm}$; scan wedge sweeps the terrain. When destroyed (`HP <= 0`): rotation halts, scan wedge vanishes, and dark smoke + orange spark particles spawn on the mast. |
| **NODE-02 (MSU EO/IR + 30 kW HEL)** | Armored chassis + 2-axis azimuth/elevation gimbal sphere + twin optical apertures + laser beam director lens | Gimbal tracks the selected target smoothly; fires a sharp cyan/crimson additive beam (`CylinderGeometry`) during HEL dwell. When destroyed: gimbal droops and laser channel locks out. |
| **NODE-03 (ESM RF DF + Jammer)** | Tactical mast with stacked dipole rings + directional phased-array jammer panels + expanding translucent RF interference wave rings | Emits pulsing electromagnetic wave rings toward jammed targets. When destroyed: mast tilts collapsed (`rotation.z = 1.2 rad`) and RF wave rings stop. |
| **NODE-04 (SkyKnight VLS)** | 8×8 tactical carrier chassis with elevated 12-cell vertical launch canister box | Opens canister hatch, spawns exhaust plume, and launches 6-DoF interceptor mesh with white trajectory ribbon (`THREE.Line`). When destroyed: launch cells char dark grey. |
| **NODE-05 (35 mm CIWS Gun)** | Armored cupola turret + twin-barrel Oerlikon revolver cannon | Turret slews to ballistic lead angle; fires high-velocity tracer streaks + expanding tungsten airburst cloud (`Points`) at intercept point. |
| **NODE-06 (Skymaster C2 Bunker)** | Central reinforced command container with tactical mesh antennas at `(0, 0, 0)` | Connected to `NODE-01..05` via glowing ground-hugging tactical datalink lines. When any node is damaged/destroyed: its datalink line switches from cyan to pulsing dashed red. |

### 1.2 Predictive Visualization & Ground-Truth Firewall in 3D

- **Dashed Predicted Flight Paths & Breach Cones:** For every confirmed track, Three.js draws a dashed trajectory projection (`THREE.LineDashedMaterial`) showing where the drone will be over the next $12\text{ seconds}$ and highlighting the predicted Closest Point of Approach ($t_{\text{CPA}}$) at the targeted battery node.
- **Live 3D Covariance Uncertainty Spheres:** Surrounds each estimated track with a translucent sphere whose radius scales dynamically with `track.uncertaintyRadiusM`. When **NODE-01 (Radar)** is destroyed, operators visually watch those uncertainty spheres expand in real time as tracks enter `COASTING`.
- **Ground-Truth BDA Overlay (`[T]` Key):** Toggles the isolated C++ `truth_buffer` ghost wireframes on/off so judges can inspect actual miss distances ($d_{\text{miss}}$) and prove the tracker never cheated.

---

## 2. Single-Screen C2 Dashboard Layout & WCAG Accessibility

To maximize points on Accessibility and Code Quality, the interface uses semantic HTML landmarks (`<header>`, `<main>`, `<aside>`, `<section>`), high-contrast WCAG AAA tactical colors (`#090D16` background, `#38BDF8` cyan friendly, `#F43F5E` crimson hostile, `#FBBF24` amber degraded), `aria-live="assertive"` regions for inbound node breach alerts, and full keyboard navigation.

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ <header> BHARAT-SHIELD v4.0 | SKYMASTER BMC2 | SCENARIO: SEAD RAID | [PAUSE]     │
├───────────────────────┬──────────────────────────────────┬───────────────────────┤
│ <aside> LEFT PANEL    │ <main> CENTER 3D VIEWPORT        │ <aside> RIGHT PANEL   │
│ DISTRIBUTED NODES (6) │                                  │ SELECTED TRACK & AI   │
│                       │   Three.js 3D Tactical Arena     │                       │
│ [●] NODE-01 X-TAR3D   │   - 6 Independent 3D Units       │ TRACK-02 (94% Hostile)│
│     HP: 100% | ONLINE │   - Live Datalink Mesh           │ Class: SEAD_HUNTER    │
│ [●] NODE-02 MSU/HEL   │   - Dashed Predicted Trajectories│ Target: NODE-01 Radar │
│     HP: 100% | ONLINE │   - EKF Uncertainty Spheres      │ Breach ETA: 11.4s     │
│ [▲] NODE-03 ESM/JAM   │   - HEL Beams & VLS Interceptors │ Pred. Pk: 91% (HEL)   │
│     HP: 42%  | DEGRAD │                                  │                       │
│ [●] NODE-04 SKYKNIGHT │                                  │ [GEMINI C2 BRIEF]     │
│     AMMO: 10/12       │                                  │ "Inbound SEAD drone   │
│ [●] NODE-05 35MM CIWS │                                  │ targeting NODE-01..." │
│     AMMO: 240 rds     │                                  │ Cascade Risk: High    │
│ [●] NODE-06 C2 BUNKER │                                  │                       │
│     LINK: 20ms        │                                  │ [ROE POLICY: LOCKED]  │
│                       │                                  │ [1] EW JAM            │
│                       │                                  │ [2] 30kW LASER        │
│                       │                                  │ [3] VLS MISSILE       │
│                       │                                  │ [4] 35MM AHEAD BURST  │
└───────────────────────┴──────────────────────────────────┴───────────────────────┘
```

### Keyboard Shortcuts & ARIA Controls

- **`ArrowUp` / `ArrowDown`:** Cycle through active confirmed tracks (`aria-selected`).
- **`1`:** Authorize & Engage Tier 1 Soft-Kill EW Jammer (NODE-03).
- **`2`:** Authorize & Engage Tier 2 30 kW High-Energy Laser (NODE-02).
- **`3`:** Authorize & Launch SkyKnight VLS Interceptor (NODE-04).
- **`4`:** Authorize & Fire 35 mm AHEAD CIWS Burst (NODE-05).
- **`T`:** Toggle isolated Ground-Truth BDA overlay.
- **`Space`:** Pause / Resume simulation.

---

## 3. Automated Unit Test Suite (`tests/shield.test.ts` — PromptWars Criterion #4)

Including a fast, deterministic `vitest` suite covering physics equations, EKF covariance growth on node failure, CPA breach prediction, and ROE policy locks directly boosts your Testing score.

```typescript
// tests/shield.test.ts
import { describe, it, expect } from "vitest";
import { PredictiveEkfTracker } from "../src/engine/ekfPredictor";
import { predictClosestApproach, recommendOptimalEffector, checkRoeAuthorization } from "../src/engine/tewaPolicy";

describe("BHARAT-SHIELD Predictive Tracker & Node Cascade", () => {
  it("expands track uncertainty sphere when NODE-01 Radar is destroyed", () => {
    const tracker = new PredictiveEkfTracker();
    tracker.updateFromObservation({
      targetIndex: 0,
      detected: true,
      rangeM: 2500,
      azimuthRad: 0.2,
      elevationRad: 0.1,
      snrDb: 19.5,
      rfDetected: false,
      dt: 0.1,
    });
    const initialUnc = tracker.getTracks()[0].uncertaintyRadiusM;

    // Simulate 2 seconds with radar offline (no detections)
    for (let i = 0; i < 20; i++) {
      tracker.updateFromObservation({
        targetIndex: 0,
        detected: false,
        rangeM: 0,
        azimuthRad: 0,
        elevationRad: 0,
        snrDb: 0,
        rfDetected: false,
        dt: 0.1,
      });
    }

    const coastingTrack = tracker.getTracks()[0];
    expect(coastingTrack.status).toBe("COASTING");
    expect(coastingTrack.uncertaintyRadiusM).toBeGreaterThan(initialUnc * 2);
  });

  it("accurately predicts Closest Point of Approach (t_CPA, d_CPA) to NODE-01 Radar", () => {
    const cpa = predictClosestApproach(
      { x: -180, y: 120, z: 1120 }, // 1000 m north of NODE-01 (-180, 0, 120)
      { x: 0, y: -12, z: -100 },    // Diving south at 100 m/s
      { x: -180, y: 0, z: 120 }
    );
    expect(cpa.tCpaSeconds).toBeCloseTo(10.0, 0);
    expect(cpa.dCpaMeters).toBeLessThan(15);
  });

  it("reroutes effector recommendation from EW Jammer to 30 kW Laser for RF-silent dark drones", () => {
    const baseNodes = {
      RADAR_XTAR3D:  { id: "RADAR_XTAR3D" as const, label: "Radar", pos: { x: -180, y: 0, z: 120 }, hp: 100, maxHp: 100, strategicWeight: 0.9, ammo: 0 },
      EOIR_HEL_MSU:  { id: "EOIR_HEL_MSU" as const, label: "HEL", pos: { x: 110, y: 0, z: 90 }, hp: 120, maxHp: 120, strategicWeight: 0.85, ammo: 999 },
      ESM_RF_JAMMER: { id: "ESM_RF_JAMMER" as const, label: "Jammer", pos: { x: -90, y: 0, z: -160 }, hp: 80, maxHp: 80, strategicWeight: 0.8, ammo: 999 },
      VLS_SKYKNIGHT: { id: "VLS_SKYKNIGHT" as const, label: "VLS", pos: { x: 210, y: 0, z: -140 }, hp: 150, maxHp: 150, strategicWeight: 0.85, ammo: 12 },
      CIWS_35MM_GUN: { id: "CIWS_35MM_GUN" as const, label: "CIWS", pos: { x: 40, y: 0, z: 190 }, hp: 180, maxHp: 180, strategicWeight: 0.75, ammo: 240 },
      C2_SKYMASTER:  { id: "C2_SKYMASTER" as const, label: "C2", pos: { x: 0, y: 0, z: 0 }, hp: 250, maxHp: 250, strategicWeight: 1.0, ammo: 0 },
    };

    const action = recommendOptimalEffector({
      rangeM: 2200,
      rfDetected: false, // Dark fiber-optic drone
      speedMps: 38,
      nodes: baseNodes,
    });
    expect(action).toBe("DIRECTED_ENERGY_HEL");
  });

  it("enforces deterministic ROE locks against unapproved actions and biological birds", () => {
    expect(
      checkRoeAuthorization({
        operatorApproved: false,
        confirmedHits: 5,
        isBiologicalBird: false,
        effectorNodeHp: 100,
        ammoRemaining: 10,
      }).authorized
    ).toBe(false);

    expect(
      checkRoeAuthorization({
        operatorApproved: true,
        confirmedHits: 5,
        isBiologicalBird: true,
        effectorNodeHp: 100,
        ammoRemaining: 10,
      }).authorized
    ).toBe(false);
  });
});
```

---

## 4. Four One-Click Tactical Scenarios for Judges

- **Scenario 1 — SEAD Radar-Hunter Raid (Default):** 2 anti-radiation kamikaze drones dive specifically toward **NODE-01 (X-TAR3D Radar)**, 1 loitering munition targets **NODE-06 (C2 Bunker)**, and 1 biological bird decoy tests ROE discipline.
- **Scenario 2 — Blinded Radar Degraded Mode (NODE-01 Offline):** Starts with **NODE-01** already hit and smoking (`0 HP`), demonstrating passive RF + EO/IR cueing and 30 kW laser interception without radar range data.
- **Scenario 3 — Dark Fiber-Optic Swarm:** 4 RF-silent drones ($P_{\text{tx}} = 0\text{ W}$) immune to **NODE-03** EW jamming, forcing TEWA escalation to **NODE-02 (30 kW Laser)** and **NODE-05 (35 mm AHEAD CIWS)**.
- **Scenario 4 — Saturation Wave:** 6 concurrent multi-axis targets testing Closest Point of Approach ($t_{\text{CPA}}$) breach prioritization across all 6 battery nodes.

---

## 5. PromptWars Final Pre-Submission Checklist (9 December 2026)

- [ ] **Check-In:** Arrive at B Block (Rungta International Skills University, R1 Campus) at 8:00 AM (closes 9:15 AM sharp) with college/school ID card, charger, WhatsApp phone, and breakfast/lunch.
- [ ] **Mandatory Tooling:** Built inside Google Antigravity with Gemini API (`@google/genai`) as primary intelligence and TypeSafe Jev as supporting triage.
- [ ] **GitHub Repository Rules:** Public repo ending in `.git`, 1 branch (`main`), total size $< 10\text{ MB}$ (`node_modules/` and `.next/` ignored; repo $< 2\text{ MB}$).
- [ ] **Security & Testing:** `GEMINI_API_KEY` and `TYPESAFE_API_KEY` stored only in Vercel Environment Variables; `npx vitest run` passing with zero errors.
- [ ] **Public LinkedIn Post:** Published publicly before 2:00 PM naming Challenge 2: Intelligence & Prediction, Google Antigravity, Gemini API, and your live Vercel link.
- [ ] **2-Attempt Strategy:** Submit Attempt 1 at 2:00 PM sharp, review the AI grader's parameter breakdown, patch the lowest-scoring parameters, verify all links in a private tab on mobile data, and submit Attempt 2 before 5:00 PM (remember: only your latest score counts, not your highest).
