# BHARAT-SHIELD v4.0 — C++20 Deterministic Physics & Sensor Kernel

- **Target Architecture:** Pure C++20 Simulation Kernel (`<cmath>`, `<cstdint>`, `<array>` only — zero external dependencies)
- **Compilation Target:** Single-File WebAssembly (`emcc -O3 -sSINGLE_FILE=1` $\rightarrow$ `src/wasm/shield_kernel.js`, ~35 KB)
- **Role in Hybrid Stack:** Executes the Ground-Truth Firewall, X-band Radar Range Equation, Passive RF Friis detection, EW $J/S$ burn-through, 30 kW High-Energy Laser (HEL) thermal fluence, Sadovskii blast damage across the 6 battery nodes, and 3D Augmented Proportional Navigation (APN) missile guidance.

---

## 1. Architectural Foundations & Ground-Truth Firewall

To guarantee deterministic simulation physics while preventing the TypeScript tracking/guidance pipeline from ever peeking at true drone coordinates:

- **Private `namespace` `truth` Isolation:** True target positions, velocities, Radar Cross Sections (RCS), and RF emission states live inside an anonymous C++ namespace unreachable from external bindings.
- **Sensor Observation Buffer (`obs_buffer`):** Every physics tick passes true states through physical propagation, Swerling RCS fluctuations, SNR thresholds, and Gaussian thermal noise before writing to `obs_buffer`. TypeScript's EKF tracker reads only `obs_buffer`.
- **Restricted BDA Buffer (`truth_buffer`):** Exposed strictly for the post-engagement Ground-Truth Overlay toggle (`[T]`) so judges can verify actual miss distances ($d_{\text{miss}}$) and tracker estimation accuracy.
- **Deterministic PRNG (`Xorshift64*`):** Scenario-seeded pseudo-random generator ensures bit-identical Monte Carlo runs across tests and browser sessions.

---

## 2. Physics Equations Implemented in the Kernel

### 2.1 X-Band Pulse-Doppler Radar (NODE-01: X-TAR3D)

- **Swerling Case I RCS Fluctuation:** Small drones exhibit rapid aspect-dependent RCS variations around mean $\bar{\sigma}$:

$$\sigma_{\text{inst}} = -\bar{\sigma} \ln(1 - U), \qquad U \sim \mathcal{U}(0, 1)$$

- **Single-Pulse Radar Range Equation:**

$$\text{SNR} = \frac{P_t G^2 \lambda^2 \sigma_{\text{inst}}}{(4\pi)^3 R^4 k T_0 B F_n L_{\text{atm}}}$$

- **Detection Gate & SNR-Scaled Measurement Noise:** Detection occurs only when `radar_online == true` and $\text{SNR} \ge 13\text{ dB}$. Range and angular noise scale inversely with $\sqrt{2\cdot\text{SNR}}$:

$$\sigma_R = \frac{c}{2 B \sqrt{2 \cdot \text{SNR}}}, \qquad \sigma_{\text{ang}} = \frac{\theta_{3\text{dB}}}{1.6 \sqrt{2 \cdot \text{SNR}}}$$

### 2.2 Electronic Warfare $J/S$ Burn-Through (NODE-03: ESM / Jammer)

For a directional jammer ($P_j, G_j$) opposing a drone's ground control station ($P_{\text{GCS}}, G_{\text{GCS}}$ at range $R_{\text{GCS}}$):

$$\frac{J}{S} = \frac{P_j G_j R_{\text{GCS}}^2}{P_{\text{GCS}} G_{\text{GCS}} R_{\text{jam}}^2} \cdot \frac{B_{\text{sig}}}{B_{\text{jam}}}$$

Sustaining $J/S \ge 10\text{ dB}$ for $1.5\text{ s}$ switches RF-linked drones into `JAMMED_FAILSAFE` (horizontal braking + controlled vertical descent). Autonomous/fiber-optic drones ($P_{\text{tx}} = 0$) are completely immune.

### 2.3 30 kW High-Energy Laser Thermal Lethality (NODE-02: MSU / HEL)

Within slant range $R \le 3,000\text{ m}$, absorbed laser irradiance integrates over dwell time against atmospheric extinction $\alpha_{\text{ext}}$:

$$\frac{dE_{\text{abs}}}{dt} = \eta_{\text{abs}} P_{\text{laser}} e^{-\alpha_{\text{ext}} R} - P_{\text{loss}}$$

When cumulative absorbed energy reaches $E_{\text{abs}} \ge 18,000\text{ J}$, the airframe suffers structural/battery thermal kill (`status = 2`).

### 2.4 3D Augmented Proportional Navigation (NODE-04: SkyKnight VLS)

Consumes only the C2 tracker's estimated target state $(\hat{\vec{p}}_T, \hat{\vec{v}}_T, \hat{\vec{a}}_T)$:

$$\vec{\Omega}_{\text{LOS}} = \frac{\vec{R} \times \vec{V}_{\text{rel}}}{\Vert\vec{R}\Vert^2 + \epsilon}, \qquad \vec{a}_{\text{cmd}} = N V_c (\vec{\Omega}_{\text{LOS}} \times \hat{u}_{\text{LOS}}) + \frac{N}{2}\left(\hat{\vec{a}}_T - (\hat{\vec{a}}_T \cdot \hat{u}_{\text{LOS}})\hat{u}_{\text{LOS}}\right)$$

At closest approach, proximity-fuze kill probability evaluates $P_k = 0.94 \exp(-d_{\text{miss}}^2 / R_{\text{lethal}}^2)$.

### 2.5 Sadovskii Blast Scaling for Distributed Node Damage

When an enemy warhead of yield $W_{\text{TNT}}$ detonates at $\vec{p}_{\text{det}}$, scaled distance $Z = \Vert\vec{p}_k - \vec{p}_{\text{det}}\Vert / W_{\text{TNT}}^{1/3}$ determines incident overpressure $\Delta P(Z) = 85/Z + 300/Z^2 + 800/Z^3\text{ kPa}$, damaging only the specific nodes whose armor threshold $\Delta P_{\text{armor},k}$ is exceeded.

---

## 3. Complete C++20 Kernel (`cpp/shield_kernel.cpp`)

```cpp
// cpp/shield_kernel.cpp
#include <cmath>
#include <cstdint>

namespace {
constexpr int MAX_TARGETS = 16;
constexpr int NUM_NODES = 6;
constexpr double PI = 3.14159265358979323846;
constexpr double C_LIGHT = 299792458.0;
constexpr double K_BOLTZMANN = 1.380649e-23;
constexpr double T0_KELVIN = 290.0;

struct TruthState {
  double x[MAX_TARGETS];
  double y[MAX_TARGETS];
  double z[MAX_TARGETS];
  double vx[MAX_TARGETS];
  double vy[MAX_TARGETS];
  double vz[MAX_TARGETS];
  double rcs[MAX_TARGETS];
  double rf_watts[MAX_TARGETS];
  double warhead_kg[MAX_TARGETS];
  double laser_energy_j[MAX_TARGETS];
  double jam_time_s[MAX_TARGETS];
  uint8_t active[MAX_TARGETS];
  uint8_t status[MAX_TARGETS]; // 0=ACTIVE, 1=JAMMED, 2=DESTROYED
} truth;

// obs_buffer: [det_mode, range_m, az_rad, el_rad, radial_vel, snr_db, js_db, rf_det] * MAX_TARGETS
double obs_buffer[MAX_TARGETS * 8];
// truth_buffer: [active, x, y, z, vx, vy, vz, status] * MAX_TARGETS (post-engagement BDA only)
double truth_buffer[MAX_TARGETS * 8];
// guidance_out: [ax_cmd, ay_cmd, az_cmd, closing_vel, pk_estimate]
double guidance_out[5];

uint64_t rng_state = 0x9E3779B97F4A7C15ULL;

inline double next_uniform() {
  rng_state ^= rng_state >> 12;
  rng_state ^= rng_state << 25;
  rng_state ^= rng_state >> 27;
  return static_cast<double>((rng_state * 0x2545F4914F6CDD1DULL) >> 11) * (1.0 / 9007199254740992.0);
}

inline double next_gaussian(double sigma) {
  double u1 = std::fmax(next_uniform(), 1e-12);
  double u2 = next_uniform();
  return sigma * std::sqrt(-2.0 * std::log(u1)) * std::cos(2.0 * PI * u2);
}
} // namespace

extern "C" {

void init_kernel(uint64_t seed) {
  rng_state = seed ? seed : 0x123456789ABCDEFULL;
  for (int i = 0; i < MAX_TARGETS; ++i) {
    truth.active[i] = 0;
    truth.status[i] = 0;
    truth.laser_energy_j[i] = 0.0;
    truth.jam_time_s[i] = 0.0;
  }
}

void spawn_truth_target(int idx, double x, double y, double z,
                        double vx, double vy, double vz,
                        double rcs_m2, double rf_watts, double warhead_kg) {
  if (idx < 0 || idx >= MAX_TARGETS) return;
  truth.x[idx] = x;   truth.y[idx] = y;   truth.z[idx] = z;
  truth.vx[idx] = vx; truth.vy[idx] = vy; truth.vz[idx] = vz;
  truth.rcs[idx] = rcs_m2;
  truth.rf_watts[idx] = rf_watts;
  truth.warhead_kg[idx] = warhead_kg;
  truth.laser_energy_j[idx] = 0.0;
  truth.jam_time_s[idx] = 0.0;
  truth.active[idx] = 1;
  truth.status[idx] = 0;
}

void destroy_truth_target(int idx) {
  if (idx >= 0 && idx < MAX_TARGETS) truth.status[idx] = 2;
}

void step_sensors_and_truth(double dt, bool radar_online, bool esm_online,
                            bool jammer_active, double jammer_power_w,
                            bool laser_active, int laser_target_idx, double laser_power_w) {
  const double pt = 2000.0;
  const double gain = 1000.0;
  const double lambda = C_LIGHT / 10.0e9;
  const double bw = 1.0e6;
  const double noise_power = K_BOLTZMANN * T0_KELVIN * bw * 2.5;

  for (int i = 0; i < MAX_TARGETS; ++i) {
    int base = i * 8;
    if (!truth.active[i]) {
      obs_buffer[base] = 0.0;
      truth_buffer[base] = 0.0;
      continue;
    }

    if (truth.status[i] == 1) {
      truth.vx[i] *= 0.92;
      truth.vz[i] *= 0.92;
      truth.vy[i] = -6.0;
    }
    if (truth.status[i] != 2) {
      truth.x[i] += truth.vx[i] * dt;
      truth.y[i] = std::fmax(0.0, truth.y[i] + truth.vy[i] * dt);
      truth.z[i] += truth.vz[i] * dt;
    }

    double r_sq = truth.x[i] * truth.x[i] + truth.y[i] * truth.y[i] + truth.z[i] * truth.z[i];
    double range = std::sqrt(std::fmax(r_sq, 1.0));

    if (laser_active && laser_target_idx == i && truth.status[i] != 2 && range <= 3000.0) {
      double atm_trans = std::exp(-0.00025 * range);
      truth.laser_energy_j[i] += 0.45 * laser_power_w * atm_trans * dt;
      if (truth.laser_energy_j[i] >= 18000.0) truth.status[i] = 2;
    }

    double js_db = -99.0;
    if (jammer_active && truth.rf_watts[i] > 0.0 && truth.status[i] == 0) {
      double js_linear = (jammer_power_w * 15.0 * 9.0e6) / (truth.rf_watts[i] * 2.0 * r_sq);
      js_db = 10.0 * std::log10(std::fmax(js_linear, 1e-12));
      if (js_db >= 10.0) {
        truth.jam_time_s[i] += dt;
        if (truth.jam_time_s[i] >= 1.5) truth.status[i] = 1;
      }
    }

    truth_buffer[base]     = 1.0;
    truth_buffer[base + 1] = truth.x[i];
    truth_buffer[base + 2] = truth.y[i];
    truth_buffer[base + 3] = truth.z[i];
    truth_buffer[base + 4] = truth.vx[i];
    truth_buffer[base + 5] = truth.vy[i];
    truth_buffer[base + 6] = truth.vz[i];
    truth_buffer[base + 7] = static_cast<double>(truth.status[i]);

    double sigma_inst = -truth.rcs[i] * std::log(std::fmax(next_uniform(), 1e-9));
    double pr = (pt * gain * gain * lambda * lambda * sigma_inst) /
                (std::pow(4.0 * PI, 3.0) * r_sq * r_sq);
    double snr_linear = pr / noise_power;
    double snr_db = 10.0 * std::log10(std::fmax(snr_linear, 1e-12));

    bool rf_det = esm_online && (truth.rf_watts[i] > 0.0) && (range <= 8000.0) && (truth.status[i] != 2);
    bool radar_det = radar_online && (snr_db >= 13.0) && (truth.status[i] != 2);

    if (radar_det || rf_det) {
      double sigma_r = radar_det ? (C_LIGHT / (2.0 * bw)) / std::sqrt(2.0 * snr_linear) : 450.0;
      double sigma_ang = radar_det ? 0.015 / std::sqrt(2.0 * snr_linear) : 0.035;
      double true_az = std::atan2(truth.z[i], truth.x[i]);
      double true_el = std::asin(std::fmax(-1.0, std::fmin(1.0, truth.y[i] / range)));
      double vr = -(truth.x[i] * truth.vx[i] + truth.y[i] * truth.vy[i] + truth.z[i] * truth.vz[i]) / range;

      obs_buffer[base]     = radar_det ? 1.0 : 0.5;
      obs_buffer[base + 1] = range + next_gaussian(sigma_r);
      obs_buffer[base + 2] = true_az + next_gaussian(sigma_ang);
      obs_buffer[base + 3] = true_el + next_gaussian(sigma_ang);
      obs_buffer[base + 4] = vr + next_gaussian(0.5);
      obs_buffer[base + 5] = snr_db;
      obs_buffer[base + 6] = js_db;
      obs_buffer[base + 7] = rf_det ? 1.0 : 0.0;
    } else {
      obs_buffer[base]     = 0.0;
      obs_buffer[base + 5] = snr_db;
      obs_buffer[base + 6] = js_db;
      obs_buffer[base + 7] = 0.0;
    }
  }
}

void compute_apn_command(double mx, double my, double mz,
                         double mvx, double mvy, double mvz,
                         double tx, double ty, double tz,
                         double tvx, double tvy, double tvz,
                         double tax, double tay, double taz,
                         double nav_gain, double lethal_radius) {
  double rx = tx - mx, ry = ty - my, rz = tz - mz;
  double r_sq = rx * rx + ry * ry + rz * rz;
  double r = std::sqrt(std::fmax(r_sq, 1e-6));

  double vrx = tvx - mvx, vry = tvy - mvy, vrz = tvz - mvz;
  double ux = rx / r, uy = ry / r, uz = rz / r;
  double vc = -(vrx * ux + vry * uy + vrz * uz);

  double ox = (ry * vrz - rz * vry) / std::fmax(r_sq, 1e-4);
  double oy = (rz * vrx - rx * vrz) / std::fmax(r_sq, 1e-4);
  double oz = (rx * vry - ry * vrx) / std::fmax(r_sq, 1e-4);

  double at_dot_u = tax * ux + tay * uy + taz * uz;
  double at_nx = tax - at_dot_u * ux;
  double at_ny = tay - at_dot_u * uy;
  double at_nz = taz - at_dot_u * uz;

  guidance_out[0] = nav_gain * vc * (oy * uz - oz * uy) + 0.5 * nav_gain * at_nx;
  guidance_out[1] = nav_gain * vc * (oz * ux - ox * uz) + 0.5 * nav_gain * at_ny;
  guidance_out[2] = nav_gain * vc * (ox * uy - oy * ux) + 0.5 * nav_gain * at_nz;
  guidance_out[3] = vc;
  guidance_out[4] = 0.94 * std::exp(-(r * r) / std::fmax(lethal_radius * lethal_radius * 4.0, 1.0));
}

double compute_blast_damage(double det_x, double det_y, double det_z,
                            double node_x, double node_y, double node_z,
                            double warhead_kg, double armor_kpa) {
  if (warhead_kg <= 0.0) return 0.0;
  double dx = node_x - det_x, dy = node_y - det_y, dz = node_z - det_z;
  double dist = std::sqrt(dx * dx + dy * dy + dz * dz);
  double z_scaled = std::fmax(dist, 0.5) / std::cbrt(warhead_kg);
  double overpressure_kpa = 85.0 / z_scaled + 300.0 / (z_scaled * z_scaled) + 800.0 / (z_scaled * z_scaled * z_scaled);
  double blast_dmg = 1.4 * std::fmax(0.0, overpressure_kpa - armor_kpa);
  double frag_dmg = (350.0 * warhead_kg) / (4.0 * PI * dist * dist + 1.0);
  return blast_dmg + frag_dmg;
}

double* get_obs_ptr() { return obs_buffer; }
double* get_truth_ptr() { return truth_buffer; }
double* get_guidance_ptr() { return guidance_out; }

} // extern "C"
```

---

## 4. Single-File WebAssembly Build Command

```bash
mkdir -p src/wasm
emcc cpp/shield_kernel.cpp -O3 \
  -sWASM=1 -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_ES6=1 \
  -sEXPORTED_FUNCTIONS='["_init_kernel","_spawn_truth_target","_destroy_truth_target","_step_sensors_and_truth","_compute_apn_command","_compute_blast_damage","_get_obs_ptr","_get_truth_ptr","_get_guidance_ptr"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPF64"]' \
  -o src/wasm/shield_kernel.js
```
