# BHARAT-SHIELD v4.0 — Distributed Networked C-UAS System Blueprint

- **Reference Architecture:** Modular Networked Air Defense Battery (modeled on Rheinmetall Oerlikon Skynex & DRDO–BEL D4 distributed node topology)
- **Target Event:** PromptWars x Rungta University (9 December 2026 — R1 Campus, Bhilai)
- **Challenge Theme:** Challenge 2 — Intelligence & Prediction ("Make Data Think")
- **Final Hybrid Stack:** C++20 (WebAssembly Single-File Kernel) + Strict TypeScript & Zod + Gemini API (`@google/genai`, Primary) + TypeSafe Jev (Supporting Triage) + Next.js & Three.js on Vercel
- **Repository Compliance:** Public GitHub repo ending in `.git`, 1 branch (`main`), total footprint $< 2\text{ MB}$ (hard limit: $10\text{ MB}$).

---

## 1. Core Architectural Shift: Distributed 6-Node Battery (No Single Monolith)

In modern military air defense (such as Oerlikon Skynex and DRDO–BEL D4), a Counter-UAS battery is never a single vehicle with every sensor and weapon bolted onto one chassis. Instead, it is a spatially dispersed network of six independent tactical nodes connected over a tactical mesh datalink.

Because each node has independent coordinates, structural health (HP), armor rating, and datalink latency, enemy strikes create realistic cascade failures:

- If a SEAD kamikaze drone destroys **NODE-01 (X-TAR3D Radar)**, wide-area 3D sweeps go blind ($P_d = 0$), forcing the C2 tracker into **COASTING** mode (expanding 3D uncertainty spheres) while rerouting detection to **NODE-03 (Passive RF DF)** and **NODE-02 (EO/IR Optics)**.
- If **NODE-03 (ESM/Jammer)** is destroyed, soft-kill EW jamming ceases and the battery must expend finite 30 kW Laser dwell time or SkyKnight VLS / 35 mm AHEAD ammunition.

### Physical Battery Nodes in the 3D Tactical Arena

| Node ID | Tactical Unit Name | Real-World Counterpart | Role, Sensor Envelope & Effector | Default Grid Offset $(x, z)$ | Max HP & Armor |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NODE-01** | X-TAR3D Search Radar | Oerlikon X-TAR3D / DRDO X-Band Radar | Primary 3D pulse-Doppler surveillance & track-while-scan ($R_{\max} = 25\text{ km}$, $60\text{ rpm}$ sweep) | `(-180 m, +120 m)` | 100 HP (45 kPa soft array; high EM signature) |
| **NODE-02** | MSU EO/IR + 30 kW HEL | Oerlikon Multi-Sensor Unit + DRDO D4 Laser | Cooled MWIR thermal + daylight EO gimbal + LRF + 30 kW High-Energy Laser ($R_{\max} = 3\text{ km}$) | `(+110 m, +90 m)` | 120 HP (70 kPa armored optical turret) |
| **NODE-03** | ESM RF DF + Jammer Mast | DRDO D4 Passive RF / C2-GNSS Jammer | Passive RF interferometer ($9\text{ kHz–}8\text{ GHz}$) + directional C2/GNSS soft-kill jammer ($R_{\max} = 6\text{ km}$) | `(-90 m, -160 m)` | 80 HP (35 kPa exposed dipole mast) |
| **NODE-04** | SkyKnight VLS Launcher | Halcon / Rheinmetall SkyKnight VLS | 12-cell vertical launcher firing 6-DoF micro-missiles ($R_{\max} = 10\text{ km}$, $30\text{ G}$ APN guidance) | `(+210 m, -140 m)` | 150 HP (95 kPa armored canister pod) |
| **NODE-05** | 35 mm AHEAD CIWS Gun | Oerlikon 35 mm Revolver Gun Mk3 | Rapid-fire programmable airburst turret ($1,000\text{ rpm}$, $152$ tungsten sub-projectiles/rd, $R_{\max} = 4\text{ km}$) | `(+40 m, +190 m)` | 180 HP (120 kPa hardened cupola) |
| **NODE-06** | Skymaster C2 Bunker | Oerlikon Skymaster BMC2 Node | Central EKF fusion, predictive TEWA engine, Gemini/Jev AI triage & human operator console | `(0 m, 0 m)` (Defended Core) | 250 HP (160 kPa reinforced shelter) |

---

## 2. Granular Subsystem Damage & Cascade Failure Matrix

Every simulated drone detonation evaluates scaled blast distance $Z = R / W_{\text{TNT}}^{1/3}$ and Sadovskii overpressure $\Delta P(Z)$ against all six nodes independently:

- **NODE-01 (X-TAR3D Radar) Destroyed (`HP <= 0`):**
  - **Immediate Effect:** 3D radar scan wedge collapses; `radar_online = false` in C++ kernel.
  - **Predictive Cascade:** Active tracks lose range/Doppler updates and enter `COASTING`; 3D covariance uncertainty spheres expand dynamically until cued onto **NODE-02 (EO/IR)** or triangulated by **NODE-03 (Passive RF)**.
- **NODE-02 (MSU EO/IR + 30 kW HEL) Destroyed (`HP <= 0`):**
  - **Immediate Effect:** Optical airframe classification, laser rangefinding, and zero-cost 30 kW laser interception go offline.
  - **Predictive Cascade:** Battery loses its primary countermeasure against RF-silent ("dark") fiber-optic/autonomous drones.
- **NODE-03 (ESM RF DF + Jammer) Destroyed (`HP <= 0`):**
  - **Immediate Effect:** Passive RF bearing detection and directional C2/GNSS soft-kill jamming go offline.
  - **Predictive Cascade:** All hostile tracks require kinetic ammunition (**NODE-04 VLS** or **NODE-05 35 mm CIWS**).
- **NODE-04 (SkyKnight VLS) or NODE-05 (35 mm CIWS) Destroyed (`HP <= 0`):**
  - **Immediate Effect:** Respective kinetic firing channel is locked out of the TEWA weapon-target assignment matrix.
- **NODE-06 (Skymaster C2 Bunker) Damaged (`HP < 50%`):**
  - **Immediate Effect:** Datalink latency jumps from 20 ms to 450 ms, injecting staleness into EKF state updates; if `HP <= 0`, battery command fails.

---

## 3. Surgical C++20 + TypeScript Hybrid Architecture

To maximize performance and ground-truth isolation without risking WebAssembly bundler bloat on Vercel:

- **C++20 WebAssembly Kernel (`cpp/shield_kernel.cpp` $\rightarrow$ `src/wasm/shield_kernel.js`):**
  - Compiled with `emcc -O3 -sSINGLE_FILE=1` (~35 KB embedded module).
  - Enforces a strict **Ground-Truth Firewall**: true target positions remain in private C++ memory; TypeScript reads only noisy sensor observations (`obs_buffer`) during engagement, exposing `truth_buffer` strictly when the operator toggles the post-engagement BDA overlay.
  - Executes X-band Radar Range Equation SNR, Swerling I RCS, EW $J/S$ burn-through, 30 kW HEL thermal fluence, and 200 Hz 3D Augmented Proportional Navigation (APN) guidance.
- **TypeScript Predictive Fusion & TEWA Engine (`src/engine/`):**
  - **Extended Kalman Filter (`ekfPredictor.ts`):** Fuses noisy spherical radar, bearing-only RF, and EO/IR angles into 9-state kinematic tracks + $3\times 3$ position covariance matrices.
  - **Node-Aware CPA Breach Predictor (`tewaPolicy.ts`):** Predicts Closest Point of Approach ($t_{\text{CPA}}, d_{\text{CPA}}$) against every surviving battery node, forecasts Kill Probability ($P_k$) before launch, and enforces deterministic Human-in-the-Loop Rules of Engagement (ROE).
- **Dual-Speed AI Intelligence (`src/app/api/`):**
  - **TypeSafe Jev (`/api/triage` — Supporting Role):** Evaluates track kinematics in $< 200\text{ ms}$ via typed primitives (`Choice`, `Score`, `Noul`) with an automatic deterministic physics fallback.
  - **Gemini API (`/api/assess` — Primary Intelligence):** Uses `@google/genai` (`gemini-2.5-flash` with Zod `responseJsonSchema`) to generate structured tactical assessments citing sensor evidence, predicted breach times, and cascade risks.
- **Three.js Procedural 3D Arena & Accessible HUD (`src/components/`):**
  - Renders all 6 distinct 3D battery units, glowing datalink mesh lines, radar sweep cone, dashed predicted drone trajectories, expanding covariance spheres, and laser/EW/missile effects—paired with full WCAG ARIA landmarks and keyboard hotkeys.

---

## 4. Document Series Index

- [`01_SYSTEM_BLUEPRINT.md`](./01_SYSTEM_BLUEPRINT.md) *(This file)* — Distributed 6-node architecture, cascade failure matrix, hybrid stack split & PromptWars alignment.
- [`02_CPP_PHYSICS_ENGINE.md`](./02_CPP_PHYSICS_ENGINE.md) — Exact C++20 physics equations, ground-truth firewall, SoA memory pools, and single-file Wasm kernel code.
- [`03_TS_DECISION_AND_AI.md`](./03_TS_DECISION_AND_AI.md) — TypeScript EKF tracker, node-aware CPA breach predictor, Zod contracts, Gemini API + TypeSafe Jev routes, and ROE policy locks.
- [`04_THREEJS_UI_AND_DEPLOY.md`](./04_THREEJS_UI_AND_DEPLOY.md) — Procedural Three.js 3D unit models, accessible C2 dashboard layout, 30+ vitest unit tests, and PromptWars submission checklist.
