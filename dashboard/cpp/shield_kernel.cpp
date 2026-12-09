// cpp/shield_kernel.cpp
// BHARAT-SHIELD v5.0 — Zero-Allocation C++20 Wasm Physics & 4 Predictive Engines:
//   1. 2,048-Particle SIR Particle Filter + JPDA Multipath Rejection (256 exported per track)
//   2. Online Adaptive Conformal Prediction (CPTC / ACI) with CUSUM Change-Point Detection
//   3. Bayesian Inverse Optimal Control Goal Posterior P(g | x_0:t) over 6 Nodes
//   4. Receding-Horizon 1,500-Rollout UCT MCTS (6 Actions: HOLD, EW, DAZZLE, HEL, CIWS, VLS)
//      + Dynamic HEL Thermal Dwell Cost + Shadow What-If Simulator
// Plus Section 2.1 Nodes & Radial 14 Houses, Passive Acoustic Mesh (343 m/s lag),
// Optical Dazzle Mode, Humidity-Driven Beer-Lambert HEL, FRIENDLY_IFF, & RK4 VLS.

#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>

namespace {

constexpr int MAX_TARGETS = 64;
constexpr int NUM_NODES = 6;
constexpr int MAX_NODE_INSTANCES = 16;
constexpr int NUM_HOUSES = 14;
constexpr int MAX_INTERCEPTORS = 8;
constexpr int MAX_EVENTS = 16;

constexpr int NUM_PARTICLES = 2048;
constexpr int EXPORT_PARTICLES_PER_TRACK = 256;
// Per track in particles_buffer: [active, n_eff, ghost_x, ghost_y, ghost_z, p_sigma, 256*(x,y,z,w)]
constexpr int PARTICLE_TRACK_STRIDE = 6 + EXPORT_PARTICLES_PER_TRACK * 4;

constexpr int CONFORMAL_HEADER = 4;
constexpr int CONFORMAL_STRIDE = 12;

// mcts_buffer: [0..23] header (incl. Top-3 branches @ 12..23) + MAX_TARGETS * 40
constexpr int MCTS_HEADER = 24;
constexpr int MCTS_TRACK_STRIDE = 40;
constexpr int MCTS_ROLLOUTS = 1500;
constexpr int MCTS_EPOCHS = 3;
constexpr double MCTS_EPOCH_DT = 5.0;

constexpr int SHADOW_HEADER = 8;
constexpr int SHADOW_TRACK_STRIDE = 32;

constexpr int HIST_LEN = 16;
constexpr int ACOUSTIC_HIST = 48; // 2.4s speed-of-sound delay ring buffer @ 20Hz
constexpr int OBS_STRIDE = 24;    // [0..19] legacy + [20..23] acoustic/dazzle
constexpr int PRED_STRIDE = 24;
constexpr int TRUTH_STRIDE = 12;
constexpr int NODE_STRIDE = 9;
constexpr int HOUSE_STRIDE = 4;
constexpr int INTERCEPTOR_STRIDE = 10;
constexpr int EVENT_STRIDE = 8;
constexpr int FORECAST_SIZE = 8;

constexpr double PI = 3.14159265358979323846;
constexpr double C_LIGHT = 299792458.0;
constexpr double C_SOUND = 343.0;
constexpr double K_BOLTZMANN = 1.380649e-23;
constexpr double T0_KELVIN = 290.0;
constexpr double G_ACCEL = 9.81;
constexpr double MAX_INTERCEPTOR_G = 28.0;
constexpr double SEEKER_COS_HALF_FOV = 0.7880107536; // cos(38 deg)
constexpr double SINGER_TAU_S = 4.0;
constexpr double SINGER_ALPHA = 1.0 / SINGER_TAU_S;

struct NodeDefaults {
  double x;
  double z;
  double mount_y;
  double max_hp;
  double armor_kpa;
  double strategic_weight;
  int default_ammo;
};

// Exact Section 2.1 FOB Node Placement (r < 185m)
constexpr std::array<NodeDefaults, NUM_NODES> DEFAULT_NODES = {{
    {0.0, 0.0, 8.5, 100.0, 45.0, 0.92, 0},     // NODE-01: X-TAR3D Search Radar
    {-48.0, 36.0, 5.0, 120.0, 70.0, 0.88, 999}, // NODE-02: MSU EO/IR + 30 kW HEL + Optical Dazzler
    {52.0, 32.0, 9.0, 80.0, 35.0, 0.82, 999},   // NODE-03: ESM RF DF + Jammer
    {-58.0, -46.0, 3.5, 150.0, 95.0, 0.85, 12}, // NODE-04: SkyKnight VLS Launcher (12 missiles)
    {60.0, -42.0, 4.0, 180.0, 120.0, 0.80, 240},// NODE-05: 35 mm AHEAD CIWS (240 rds)
    {0.0, -72.0, 3.0, 250.0, 160.0, 1.00, 0},   // NODE-06: Skymaster C2 + Passive Acoustic Mesh
}};

struct HouseAabb {
  double x;
  double y;
  double z;
  double half_w;
  double half_d;
  double height;
};

struct NodeRuntime {
  double x[MAX_NODE_INSTANCES];
  double y[MAX_NODE_INSTANCES];
  double z[MAX_NODE_INSTANCES];
  double hp[MAX_NODE_INSTANCES];
  double max_hp[MAX_NODE_INSTANCES];
  double armor_kpa[MAX_NODE_INSTANCES];
  double strategic_weight[MAX_NODE_INSTANCES];
  int ammo[MAX_NODE_INSTANCES];
  uint8_t kind[MAX_NODE_INSTANCES];
  uint8_t active[MAX_NODE_INSTANCES];
};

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
  double dazzle_rem_s[MAX_TARGETS];
  double rotor_hz[MAX_TARGETS];
  double cruise_speed[MAX_TARGETS];
  double maneuver_phase[MAX_TARGETS];
  int target_node_idx[MAX_TARGETS];
  uint8_t signature_class[MAX_TARGETS]; // 0=HOSTILE_DRONE, 1=AVIAN_BIOLOGICAL, 2=FRIENDLY_IFF
  uint8_t evasive_flag[MAX_TARGETS];
  uint8_t active[MAX_TARGETS];
  uint8_t status[MAX_TARGETS]; // 0=ACTIVE, 1=JAMMED_FAILSAFE, 2=DESTROYED
};

struct AcousticHistory {
  double t[ACOUSTIC_HIST];
  double x[ACOUSTIC_HIST];
  double y[ACOUSTIC_HIST];
  double z[ACOUSTIC_HIST];
  int head;
  int count;
};

struct SingerEkfTrack {
  double x[9];
  double P[81];
  double nis_ema;
  int hits;
  uint8_t initialized;
  uint8_t coasting;
  uint8_t flight_mode;
};

struct SirParticleTrack {
  double px[NUM_PARTICLES];
  double py[NUM_PARTICLES];
  double pz[NUM_PARTICLES];
  double pvx[NUM_PARTICLES];
  double pvy[NUM_PARTICLES];
  double pvz[NUM_PARTICLES];
  double pax[NUM_PARTICLES];
  double pay[NUM_PARTICLES];
  double paz[NUM_PARTICLES];
  double w[NUM_PARTICLES];

  double mean_x, mean_y, mean_z;
  double mean_vx, mean_vy, mean_vz;
  double n_eff;
  double ghost_x, ghost_y, ghost_z;
  double particle_sigma_m;

  double init_x, init_y, init_z;
  double path_cost;

  double rf_observed_w;
  double acoustic_hz_obs;
  double hel_energy_est_j;
  uint8_t obs_bird;
  uint8_t obs_iff;
  uint8_t initialized;
};

struct ConformalState {
  double hist_x[HIST_LEN];
  double hist_y[HIST_LEN];
  double hist_z[HIST_LEN];
  int hist_head;
  int hist_count;

  double alpha_t;
  double q_base_m;
  double q_5s_m;
  double q_10s_m;
  double q_15s_m;
  double last_s_t;
  double cusum_stat;
  double score_ema;
  int regime_changed;
  int empirical_hits;
  int empirical_trials;
};

struct InterceptorState {
  double x[MAX_INTERCEPTORS];
  double y[MAX_INTERCEPTORS];
  double z[MAX_INTERCEPTORS];
  double vx[MAX_INTERCEPTORS];
  double vy[MAX_INTERCEPTORS];
  double vz[MAX_INTERCEPTORS];
  double flight_time[MAX_INTERCEPTORS];
  double prev_miss[MAX_INTERCEPTORS];
  int target_idx[MAX_INTERCEPTORS];
  uint8_t seeker_locked[MAX_INTERCEPTORS];
  uint8_t active[MAX_INTERCEPTORS]; // 0=idle, 1=flying
};

// Static Zero-Allocation Buffers
TruthState truth;
int pilot_target_idx = -1;
double pilot_heading_rad = 0.0;
double pilot_speed_mps = 0.0;
double pilot_throttle = 0.0;
double pilot_turn = 0.0;
double pilot_climb = 0.0;
NodeRuntime nodes;
std::array<HouseAabb, NUM_HOUSES> houses;
std::array<AcousticHistory, MAX_TARGETS> acoustic_ring;
std::array<SingerEkfTrack, MAX_TARGETS> ekf;
std::array<SirParticleTrack, MAX_TARGETS> smc;
std::array<ConformalState, MAX_TARGETS> cp;
InterceptorState interceptors;

double resample_cdf[NUM_PARTICLES];
double log_weights_scratch[NUM_PARTICLES];
double tmp_px[NUM_PARTICLES], tmp_py[NUM_PARTICLES], tmp_pz[NUM_PARTICLES];
double tmp_pvx[NUM_PARTICLES], tmp_pvy[NUM_PARTICLES], tmp_pvz[NUM_PARTICLES];
double tmp_pax[NUM_PARTICLES], tmp_pay[NUM_PARTICLES], tmp_paz[NUM_PARTICLES];

int env_time_of_day = 0; // 0=DAY, 1=DUSK, 2=NIGHT
double env_fog_density = 0.10;
double env_humidity_pct = 55.0;
double env_wind_vx = 3.5;
double env_wind_vz = 1.8;
double kernel_sim_time_s = 0.0;
double hel_cooldown_s = 0.0;
int selected_track_idx = 0;

double obs_buffer[MAX_TARGETS * OBS_STRIDE];
double pred_buffer[MAX_TARGETS * PRED_STRIDE];
double truth_buffer[MAX_TARGETS * TRUTH_STRIDE];
double node_buffer[MAX_NODE_INSTANCES * NODE_STRIDE];
double house_buffer[NUM_HOUSES * HOUSE_STRIDE];
double interceptor_buffer[MAX_INTERCEPTORS * INTERCEPTOR_STRIDE];
double event_buffer[MAX_EVENTS * EVENT_STRIDE];
double battery_forecast_buffer[FORECAST_SIZE];
double particles_buffer[MAX_TARGETS * PARTICLE_TRACK_STRIDE];
double conformal_buffer[CONFORMAL_HEADER + MAX_TARGETS * CONFORMAL_STRIDE];
double mcts_buffer[MCTS_HEADER + MAX_TARGETS * MCTS_TRACK_STRIDE];
double shadow_buffer[SHADOW_HEADER + MAX_TARGETS * SHADOW_TRACK_STRIDE];
int event_count = 0;
double guidance_out[5];

uint64_t rng_state = 0x9E3779B97F4A7C15ULL;
uint32_t fast_rng_state = 0xA341316Cu;

inline double clamp_d(double v, double lo, double hi) {
  return std::fmax(lo, std::fmin(hi, v));
}

inline double smoothstep_d(double x, double edge0, double edge1) {
  double t = clamp_d((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

inline double terrain_height_internal(double x, double z) {
  double r_fob = std::sqrt(x * x + z * z);
  double s = smoothstep_d(r_fob, 185.0, 440.0);
  if (s <= 0.0) return 0.0;
  double wave = 38.0 * std::sin(0.0052 * x) * std::cos(0.0052 * z) +
                22.0 * std::cos(0.0088 * x + 0.0041 * z) + 18.0;
  return s * std::fmax(0.0, wave);
}

inline int los_occluded_internal(double x1, double y1, double z1,
                                 double x2, double y2, double z2) {
  constexpr int STEPS = 24;
  for (int s = 1; s < STEPS; ++s) {
    double t = static_cast<double>(s) / static_cast<double>(STEPS);
    double px = x1 + (x2 - x1) * t;
    double py = y1 + (y2 - y1) * t;
    double pz = z1 + (z2 - z1) * t;
    if (py < terrain_height_internal(px, pz) + 0.5) {
      return 1;
    }
  }
  return 0;
}

inline int check_ciws_backstop_internal(double tx, double ty, double tz) {
  double ox = nodes.x[4];
  double oy = nodes.y[4];
  double oz = nodes.z[4];
  double dx = tx - ox;
  double dy = ty - oy;
  double dz = tz - oz;
  double target_dist = std::sqrt(dx * dx + dy * dy + dz * dz);
  if (target_dist < 1.0) return -1;

  double inv_d = 1.0 / target_dist;
  double dirx = dx * inv_d;
  double diry = dy * inv_d;
  double dirz = dz * inv_d;
  double max_ray = target_dist + 1200.0;

  int hit_house = -1;
  double best_t = max_ray + 1.0;

  for (int h = 0; h < NUM_HOUSES; ++h) {
    const double pad = 2.5;
    double minx = houses[h].x - houses[h].half_w - pad;
    double maxx = houses[h].x + houses[h].half_w + pad;
    double miny = houses[h].y;
    double maxy = houses[h].y + houses[h].height + pad;
    double minz = houses[h].z - houses[h].half_d - pad;
    double maxz = houses[h].z + houses[h].half_d + pad;

    double tmin = 0.0;
    double tmax = max_ray;

    const double orig[3] = {ox, oy, oz};
    const double dir[3] = {dirx, diry, dirz};
    const double bmin[3] = {minx, miny, minz};
    const double bmax[3] = {maxx, maxy, maxz};

    bool hit = true;
    for (int a = 0; a < 3; ++a) {
      if (std::fabs(dir[a]) < 1e-8) {
        if (orig[a] < bmin[a] || orig[a] > bmax[a]) {
          hit = false;
          break;
        }
      } else {
        double inv = 1.0 / dir[a];
        double t1 = (bmin[a] - orig[a]) * inv;
        double t2 = (bmax[a] - orig[a]) * inv;
        if (t1 > t2) {
          double tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tmin = std::fmax(tmin, t1);
        tmax = std::fmin(tmax, t2);
        if (tmin > tmax) {
          hit = false;
          break;
        }
      }
    }

    if (hit && tmin >= 20.0 && tmin < best_t) {
      best_t = tmin;
      hit_house = h;
    }
  }
  return hit_house;
}

inline double next_uniform() {
  rng_state ^= rng_state >> 12;
  rng_state ^= rng_state << 25;
  rng_state ^= rng_state >> 27;
  return static_cast<double>((rng_state * 0x2545F4914F6CDD1DULL) >> 11) *
         (1.0 / 9007199254740992.0);
}

inline double next_gaussian(double sigma) {
  double u1 = std::fmax(next_uniform(), 1e-12);
  double u2 = next_uniform();
  return sigma * std::sqrt(-2.0 * std::log(u1)) * std::cos(2.0 * PI * u2);
}

inline double fast_uniform01() {
  uint32_t x = fast_rng_state;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  fast_rng_state = x;
  return static_cast<double>(x) * (1.0 / 4294967296.0);
}

inline double fast_noise(double sigma) {
  double u = fast_uniform01() + fast_uniform01() - 1.0;
  return u * 2.44948974278 * sigma;
}

inline void push_event(int type, int target_idx, int node_idx,
                       double x, double y, double z,
                       double val1, double val2) {
  if (event_count >= MAX_EVENTS) return;
  int base = event_count * EVENT_STRIDE;
  event_buffer[base + 0] = static_cast<double>(type);
  event_buffer[base + 1] = static_cast<double>(target_idx);
  event_buffer[base + 2] = static_cast<double>(node_idx);
  event_buffer[base + 3] = x;
  event_buffer[base + 4] = y;
  event_buffer[base + 5] = z;
  event_buffer[base + 6] = val1;
  event_buffer[base + 7] = val2;
  event_count++;
}

inline void sync_node_buffer() {
  for (int k = 0; k < MAX_NODE_INSTANCES; ++k) {
    int base = k * NODE_STRIDE;
    node_buffer[base + 0] = nodes.hp[k];
    node_buffer[base + 1] = nodes.max_hp[k];
    node_buffer[base + 2] = nodes.armor_kpa[k];
    node_buffer[base + 3] = nodes.x[k];
    node_buffer[base + 4] = nodes.z[k];
    node_buffer[base + 5] = static_cast<double>(nodes.ammo[k]);
    node_buffer[base + 6] = static_cast<double>(nodes.kind[k]);
    node_buffer[base + 7] = static_cast<double>(nodes.active[k]);
    node_buffer[base + 8] = nodes.y[k];
  }
}

inline void sync_house_buffer() {
  for (int h = 0; h < NUM_HOUSES; ++h) {
    int base = h * HOUSE_STRIDE;
    house_buffer[base + 0] = static_cast<double>(h);
    house_buffer[base + 1] = houses[h].x;
    house_buffer[base + 2] = houses[h].y;
    house_buffer[base + 3] = houses[h].z;
  }
}

inline void sync_interceptor_buffer() {
  for (int m = 0; m < MAX_INTERCEPTORS; ++m) {
    int base = m * INTERCEPTOR_STRIDE;
    double speed = std::sqrt(interceptors.vx[m] * interceptors.vx[m] +
                             interceptors.vy[m] * interceptors.vy[m] +
                             interceptors.vz[m] * interceptors.vz[m]);
    interceptor_buffer[base + 0] = static_cast<double>(interceptors.active[m]);
    interceptor_buffer[base + 1] = static_cast<double>(interceptors.target_idx[m]);
    interceptor_buffer[base + 2] = interceptors.x[m];
    interceptor_buffer[base + 3] = interceptors.y[m];
    interceptor_buffer[base + 4] = interceptors.z[m];
    interceptor_buffer[base + 5] = interceptors.vx[m];
    interceptor_buffer[base + 6] = interceptors.vy[m];
    interceptor_buffer[base + 7] = interceptors.vz[m];
    interceptor_buffer[base + 8] = static_cast<double>(interceptors.seeker_locked[m]);
    interceptor_buffer[base + 9] = speed;
  }
}

inline double compute_sadovskii_damage(double det_x, double det_y, double det_z,
                                       double node_x, double node_y, double node_z,
                                       double warhead_kg, double armor_kpa) {
  if (warhead_kg <= 0.0) return 0.0;
  double dx = node_x - det_x;
  double dy = node_y - det_y;
  double dz = node_z - det_z;
  double dist = std::sqrt(dx * dx + dy * dy + dz * dz);
  double z_scaled = std::fmax(dist, 0.5) / std::cbrt(warhead_kg);
  double overpressure_kpa = 85.0 / z_scaled +
                            300.0 / (z_scaled * z_scaled) +
                            800.0 / (z_scaled * z_scaled * z_scaled);
  double blast_dmg = 1.4 * std::fmax(0.0, overpressure_kpa - armor_kpa);
  double frag_dmg = (350.0 * warhead_kg) / (4.0 * PI * dist * dist + 1.0);
  return blast_dmg + frag_dmg;
}

inline void detonate_warhead_against_nodes(int target_idx) {
  double det_x = truth.x[target_idx];
  double det_y = truth.y[target_idx];
  double det_z = truth.z[target_idx];
  double warhead_kg = truth.warhead_kg[target_idx];
  double max_dmg = 0.0;
  int hardest_hit_node = -1;

  for (int k = 0; k < MAX_NODE_INSTANCES; ++k) {
    if (!nodes.active[k]) continue;
    if (nodes.hp[k] <= 0.0) continue;
    double dmg = compute_sadovskii_damage(
        det_x, det_y, det_z,
        nodes.x[k], nodes.y[k], nodes.z[k],
        warhead_kg, nodes.armor_kpa[k]);
    if (dmg > 0.05) {
      nodes.hp[k] = std::fmax(0.0, nodes.hp[k] - dmg);
      if (dmg > max_dmg) {
        max_dmg = dmg;
        hardest_hit_node = k < NUM_NODES ? k : -1;
      }
    }
  }

  truth.status[target_idx] = 2;
  push_event(1, target_idx, hardest_hit_node, det_x, det_y, det_z, warhead_kg, max_dmg);
}

inline void compute_apn_internal(double mx, double my, double mz,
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

// Section 2.2 Beer-Lambert Humidity & Fog Laser Extinction:
// P_del = P_laser * exp(-(alpha_mode + 0.85 * fog + 0.002 * RH) * R_km)
inline double compute_hel_delivered_power(double laser_power_w, double range_m,
                                          int tod, double fog, double rh_pct) {
  double alpha_mode = (tod == 2) ? 0.42 : ((tod == 1) ? 0.24 : 0.12);
  double r_km = range_m * 0.001;
  double k_ext = alpha_mode + 0.85 * fog + 0.002 * rh_pct;
  return laser_power_w * std::exp(-k_ext * r_km);
}

inline void singer_ekf_predict(int idx, double dt) {
  SingerEkfTrack& f = ekf[idx];
  if (!f.initialized) return;

  double decay = std::exp(-SINGER_ALPHA * dt);
  double c_va = (1.0 - decay) / SINGER_ALPHA;
  double c_pa = (-1.0 + SINGER_ALPHA * dt + decay) / (SINGER_ALPHA * SINGER_ALPHA);

  double F[81] = {};
  for (int i = 0; i < 9; ++i) F[i * 9 + i] = 1.0;
  for (int axis = 0; axis < 3; ++axis) {
    F[axis * 9 + (axis + 3)] = dt;
    F[axis * 9 + (axis + 6)] = c_pa;
    F[(axis + 3) * 9 + (axis + 6)] = c_va;
    F[(axis + 6) * 9 + (axis + 6)] = decay;
  }

  double nx[9];
  for (int i = 0; i < 9; ++i) {
    double sum = 0.0;
    for (int j = 0; j < 9; ++j) sum += F[i * 9 + j] * f.x[j];
    nx[i] = sum;
  }
  double ground_floor = terrain_height_internal(nx[0], nx[2]) + 1.0;
  if (nx[1] < ground_floor) nx[1] = ground_floor;
  for (int i = 0; i < 9; ++i) f.x[i] = nx[i];

  double FP[81];
  for (int i = 0; i < 9; ++i) {
    for (int j = 0; j < 9; ++j) {
      double s = 0.0;
      for (int k = 0; k < 9; ++k) s += F[i * 9 + k] * f.P[k * 9 + j];
      FP[i * 9 + j] = s;
    }
  }
  constexpr double sigma_m2 = 18.0 * 18.0;
  double q_pp = 0.25 * dt * dt * dt * dt * sigma_m2;
  double q_vv = dt * dt * sigma_m2;
  double q_aa = (1.0 - decay * decay) * sigma_m2;

  for (int i = 0; i < 9; ++i) {
    for (int j = 0; j < 9; ++j) {
      double s = 0.0;
      for (int k = 0; k < 9; ++k) s += FP[i * 9 + k] * F[j * 9 + k];
      f.P[i * 9 + j] = s;
    }
  }
  for (int axis = 0; axis < 3; ++axis) {
    f.P[axis * 9 + axis] += q_pp;
    f.P[(axis + 3) * 9 + (axis + 3)] += q_vv;
    f.P[(axis + 6) * 9 + (axis + 6)] += q_aa;
  }
}

inline bool invert_3x3(const double M[9], double inv[9]) {
  double c00 = M[4] * M[8] - M[5] * M[7];
  double c01 = M[5] * M[6] - M[3] * M[8];
  double c02 = M[3] * M[7] - M[4] * M[6];
  double det = M[0] * c00 + M[1] * c01 + M[2] * c02;
  if (std::fabs(det) < 1e-12) return false;
  double idet = 1.0 / det;
  inv[0] = c00 * idet;
  inv[1] = (M[2] * M[7] - M[1] * M[8]) * idet;
  inv[2] = (M[1] * M[5] - M[2] * M[4]) * idet;
  inv[3] = c01 * idet;
  inv[4] = (M[0] * M[8] - M[2] * M[6]) * idet;
  inv[5] = (M[2] * M[3] - M[0] * M[5]) * idet;
  inv[6] = c02 * idet;
  inv[7] = (M[1] * M[6] - M[0] * M[7]) * idet;
  inv[8] = (M[0] * M[4] - M[1] * M[3]) * idet;
  return true;
}

inline void singer_ekf_update_3d(int idx, double mx, double my, double mz,
                                 double r_var_x, double r_var_y, double r_var_z) {
  SingerEkfTrack& f = ekf[idx];
  if (!f.initialized) {
    f.initialized = 1;
    f.hits = 1;
    f.coasting = 0;
    f.nis_ema = 1.0;
    f.x[0] = mx;
    f.x[1] = my;
    f.x[2] = mz;
    for (int i = 3; i < 9; ++i) f.x[i] = 0.0;
    for (int i = 0; i < 81; ++i) f.P[i] = 0.0;
    f.P[0] = r_var_x;
    f.P[10] = r_var_y;
    f.P[20] = r_var_z;
    for (int i = 3; i < 6; ++i) f.P[i * 9 + i] = 2500.0;
    for (int i = 6; i < 9; ++i) f.P[i * 9 + i] = 100.0;
    return;
  }

  double y[3] = {mx - f.x[0], my - f.x[1], mz - f.x[2]};
  double S[9] = {
      f.P[0] + r_var_x, f.P[1],            f.P[2],
      f.P[9],           f.P[10] + r_var_y, f.P[11],
      f.P[18],          f.P[19],           f.P[20] + r_var_z,
  };

  double Sinv[9];
  if (!invert_3x3(S, Sinv)) return;

  double nis = 0.0;
  for (int i = 0; i < 3; ++i) {
    double s_row = 0.0;
    for (int j = 0; j < 3; ++j) s_row += Sinv[i * 3 + j] * y[j];
    nis += y[i] * s_row;
  }
  f.nis_ema = 0.72 * f.nis_ema + 0.28 * clamp_d(nis / 3.0, 0.0, 6.0);

  double K[27];
  for (int i = 0; i < 9; ++i) {
    for (int j = 0; j < 3; ++j) {
      double s = 0.0;
      for (int k = 0; k < 3; ++k) s += f.P[i * 9 + k] * Sinv[k * 3 + j];
      K[i * 3 + j] = s;
    }
  }

  for (int i = 0; i < 9; ++i) {
    f.x[i] += K[i * 3 + 0] * y[0] + K[i * 3 + 1] * y[1] + K[i * 3 + 2] * y[2];
  }
  double ground_floor = terrain_height_internal(f.x[0], f.x[2]) + 1.0;
  if (f.x[1] < ground_floor) f.x[1] = ground_floor;

  double Pnew[81];
  for (int i = 0; i < 9; ++i) {
    for (int j = 0; j < 9; ++j) {
      double k_p = K[i * 3 + 0] * f.P[0 * 9 + j] +
                   K[i * 3 + 1] * f.P[1 * 9 + j] +
                   K[i * 3 + 2] * f.P[2 * 9 + j];
      Pnew[i * 9 + j] = f.P[i * 9 + j] - k_p;
    }
  }
  for (int i = 0; i < 9; ++i) {
    for (int j = 0; j < 9; ++j) {
      f.P[i * 9 + j] = 0.5 * (Pnew[i * 9 + j] + Pnew[j * 9 + i]);
    }
    if (f.P[i * 9 + i] < 1.0) f.P[i * 9 + i] = 1.0;
  }
  f.hits++;
  f.coasting = 0;
}

// --- 2,048-Particle SIR Filter + JPDA Multipath Rejection ---
inline void sir_init_particles(int idx, double mx, double my, double mz,
                               double ivx, double ivy, double ivz) {
  SirParticleTrack& p = smc[idx];
  p.initialized = 1;
  p.init_x = mx;
  p.init_y = my;
  p.init_z = mz;
  p.mean_x = mx;
  p.mean_y = my;
  p.mean_z = mz;
  p.mean_vx = ivx;
  p.mean_vy = ivy;
  p.mean_vz = ivz;
  p.n_eff = static_cast<double>(NUM_PARTICLES);
  p.ghost_x = mx;
  p.ghost_y = my;
  p.ghost_z = mz;
  p.particle_sigma_m = 22.0;
  p.path_cost = 0.0;

  constexpr double inv_n = 1.0 / static_cast<double>(NUM_PARTICLES);
  for (int k = 0; k < NUM_PARTICLES; ++k) {
    double px = mx + fast_noise(18.0);
    double pz = mz + fast_noise(18.0);
    double floor_y = terrain_height_internal(px, pz) + 1.0;
    p.px[k] = px;
    p.py[k] = std::fmax(floor_y, my + fast_noise(12.0));
    p.pz[k] = pz;
    p.pvx[k] = ivx + fast_noise(16.0);
    p.pvy[k] = ivy + fast_noise(6.0);
    p.pvz[k] = ivz + fast_noise(16.0);
    p.pax[k] = fast_noise(2.0);
    p.pay[k] = fast_noise(1.0);
    p.paz[k] = fast_noise(2.0);
    p.w[k] = inv_n;
  }
}

inline void sir_systematic_resample(int idx) {
  SirParticleTrack& p = smc[idx];
  double acc = 0.0;
  for (int k = 0; k < NUM_PARTICLES; ++k) {
    acc += p.w[k];
    resample_cdf[k] = acc;
  }
  if (acc <= 1e-12) return;
  resample_cdf[NUM_PARTICLES - 1] = acc;

  constexpr double inv_n = 1.0 / static_cast<double>(NUM_PARTICLES);
  double step = acc * inv_n;
  double u0 = fast_uniform01() * step;

  int j = 0;
  for (int i = 0; i < NUM_PARTICLES; ++i) {
    double target = u0 + static_cast<double>(i) * step;
    while (j < NUM_PARTICLES - 1 && target > resample_cdf[j]) {
      ++j;
    }
    tmp_px[i] = p.px[j];
    tmp_py[i] = p.py[j];
    tmp_pz[i] = p.pz[j];
    tmp_pvx[i] = p.pvx[j];
    tmp_pvy[i] = p.pvy[j];
    tmp_pvz[i] = p.pvz[j];
    tmp_pax[i] = p.pax[j];
    tmp_pay[i] = p.pay[j];
    tmp_paz[i] = p.paz[j];
  }

  for (int i = 0; i < NUM_PARTICLES; ++i) {
    p.px[i] = tmp_px[i];
    p.py[i] = tmp_py[i];
    p.pz[i] = tmp_pz[i];
    p.pvx[i] = tmp_pvx[i];
    p.pvy[i] = tmp_pvy[i];
    p.pvz[i] = tmp_pvz[i];
    p.pax[i] = tmp_pax[i];
    p.pay[i] = tmp_pay[i];
    p.paz[i] = tmp_paz[i];
    p.w[i] = inv_n;
  }
  p.n_eff = static_cast<double>(NUM_PARTICLES);
}

inline void sir_step_track(int idx, double dt, bool has_meas,
                           double mx, double my, double mz, double r_sigma,
                           bool radar_occluded, bool is_bird_or_iff) {
  SirParticleTrack& p = smc[idx];
  if (!p.initialized) {
    if (!has_meas) return;
    const SingerEkfTrack& ef = ekf[idx];
    sir_init_particles(idx, mx, my, mz, ef.x[3], ef.x[4], ef.x[5]);
    return;
  }

  double prev_mx = p.mean_x;
  double prev_mz = p.mean_z;

  // Compute synthetic radar multipath ghost when target flies < 35m AGL or near ridge shadow
  double rx1 = p.mean_x - nodes.x[0];
  double rz1 = p.mean_z - nodes.z[0];
  double r_horiz = std::sqrt(std::fmax(rx1 * rx1 + rz1 * rz1, 1.0));
  double tx_perp = -rz1 / r_horiz;
  double tz_perp = rx1 / r_horiz;

  double ground_under = terrain_height_internal(p.mean_x, p.mean_z);
  double agl = p.mean_y - ground_under;
  double mid_h = terrain_height_internal(nodes.x[0] + rx1 * 0.55, nodes.z[0] + rz1 * 0.55);
  bool multipath_active = radar_occluded || agl < 35.0 || (mid_h > 22.0 && p.mean_y < mid_h + 115.0);
  double ghost_offset = multipath_active ? (75.0 + 0.35 * mid_h) : 0.0;
  p.ghost_x = (has_meas ? mx : p.mean_x) + tx_perp * ghost_offset;
  p.ghost_z = (has_meas ? mz : p.mean_z) + tz_perp * ghost_offset;
  p.ghost_y = std::fmax(terrain_height_internal(p.ghost_x, p.ghost_z) + 4.0,
                        (has_meas ? my : p.mean_y) - 0.35 * mid_h);

  const SingerEkfTrack& ef = ekf[idx];
  double accel_decay = std::exp(-SINGER_ALPHA * dt);
  double vel_jitter = has_meas ? 5.5 : 14.0;
  double pos_jitter = has_meas ? 1.5 : 4.5;
  double acc_jitter = has_meas ? 4.5 : 11.0;

  double inv_2var = 1.0 / (2.0 * std::fmax(r_sigma * r_sigma, 144.0));
  double inv_2ghost = 1.0 / (2.0 * 95.0 * 95.0);

  double w_sum = 0.0;
  double max_log_w = -1e30;

  double drift_vx = ef.initialized ? ef.x[3] : p.mean_vx;
  double drift_vy = ef.initialized ? ef.x[4] : p.mean_vy;
  double drift_vz = ef.initialized ? ef.x[5] : p.mean_vz;

  for (int k = 0; k < NUM_PARTICLES; ++k) {
    p.pax[k] = accel_decay * p.pax[k] + fast_noise(acc_jitter);
    p.pay[k] = accel_decay * p.pay[k] + fast_noise(0.5 * acc_jitter);
    p.paz[k] = accel_decay * p.paz[k] + fast_noise(acc_jitter);

    p.pvx[k] = 0.92 * p.pvx[k] + 0.08 * drift_vx + p.pax[k] * dt + fast_noise(vel_jitter);
    p.pvy[k] = 0.92 * p.pvy[k] + 0.08 * drift_vy + p.pay[k] * dt + fast_noise(0.5 * vel_jitter);
    p.pvz[k] = 0.92 * p.pvz[k] + 0.08 * drift_vz + p.paz[k] * dt + fast_noise(vel_jitter);

    double nx = p.px[k] + (p.pvx[k] + 0.05 * env_wind_vx) * dt + fast_noise(pos_jitter);
    double ny = p.py[k] + p.pvy[k] * dt;
    double nz = p.pz[k] + (p.pvz[k] + 0.05 * env_wind_vz) * dt + fast_noise(pos_jitter);

    if (radar_occluded && !is_bird_or_iff && (k % 3 != 0)) {
      double branch = (k % 2 == 0) ? 1.0 : -1.0;
      double split_speed = 24.0 * branch;
      nx += tx_perp * split_speed * dt;
      nz += tz_perp * split_speed * dt;
    }

    double ground = terrain_height_internal(nx, nz) + 1.5;
    if (ny < ground) {
      ny = ground;
      p.pvy[k] = std::fmax(0.0, p.pvy[k]);
    }
    p.px[k] = nx;
    p.py[k] = ny;
    p.pz[k] = nz;

    if (has_meas) {
      double dxr = nx - mx;
      double dyr = ny - my;
      double dzr = nz - mz;
      double d2_real = dxr * dxr + dyr * dyr + dzr * dzr;

      if (multipath_active && (k % 5 == 0)) {
        double dxg = nx - p.ghost_x;
        double dyg = ny - p.ghost_y;
        double dzg = nz - p.ghost_z;
        double d2_ghost = dxg * dxg + dyg * dyg + dzg * dzg;
        double lw_real = -d2_real * inv_2var;
        double lw_ghost = -d2_ghost * inv_2ghost - 1.45;
        log_weights_scratch[k] = std::log(std::fmax(p.w[k], 1e-12)) + std::fmax(lw_real, lw_ghost);
      } else {
        log_weights_scratch[k] = std::log(std::fmax(p.w[k], 1e-12)) - d2_real * inv_2var;
      }
      if (log_weights_scratch[k] > max_log_w) max_log_w = log_weights_scratch[k];
    }
  }

  if (has_meas) {
    for (int k = 0; k < NUM_PARTICLES; ++k) {
      double w = std::exp(clamp_d(log_weights_scratch[k] - max_log_w, -45.0, 0.0));
      p.w[k] = w;
      w_sum += w;
    }
    if (w_sum > 1e-12) {
      double inv_sum = 1.0 / w_sum;
      double sum_w2 = 0.0;
      for (int k = 0; k < NUM_PARTICLES; ++k) {
        p.w[k] *= inv_sum;
        sum_w2 += p.w[k] * p.w[k];
      }
      p.n_eff = 1.0 / std::fmax(sum_w2, 1e-9);
    } else {
      constexpr double inv_n = 1.0 / static_cast<double>(NUM_PARTICLES);
      for (int k = 0; k < NUM_PARTICLES; ++k) p.w[k] = inv_n;
      p.n_eff = static_cast<double>(NUM_PARTICLES);
    }

    if (p.n_eff < 0.5 * static_cast<double>(NUM_PARTICLES)) {
      sir_systematic_resample(idx);
    }
  }

  double mx_w = 0.0, my_w = 0.0, mz_w = 0.0;
  double mvx_w = 0.0, mvy_w = 0.0, mvz_w = 0.0;
  for (int k = 0; k < NUM_PARTICLES; ++k) {
    double wk = p.w[k];
    mx_w += wk * p.px[k];
    my_w += wk * p.py[k];
    mz_w += wk * p.pz[k];
    mvx_w += wk * p.pvx[k];
    mvy_w += wk * p.pvy[k];
    mvz_w += wk * p.pvz[k];
  }
  p.mean_x = mx_w;
  p.mean_y = my_w;
  p.mean_z = mz_w;
  p.mean_vx = mvx_w;
  p.mean_vy = mvy_w;
  p.mean_vz = mvz_w;

  double var_xyz = 0.0;
  for (int k = 0; k < NUM_PARTICLES; ++k) {
    double dx = p.px[k] - mx_w;
    double dy = p.py[k] - my_w;
    double dz = p.pz[k] - mz_w;
    var_xyz += p.w[k] * (dx * dx + dy * dy + dz * dz);
  }
  p.particle_sigma_m = clamp_d(std::sqrt(std::fmax(var_xyz, 9.0)), 4.0, 480.0);
  double step_d = std::hypot(mx_w - prev_mx, mz_w - prev_mz);
  double h_local = terrain_height_internal(mx_w, mz_w);
  p.path_cost += step_d + 0.05 * h_local * dt;
}

inline void sync_particles_buffer() {
  constexpr int STEP = NUM_PARTICLES / EXPORT_PARTICLES_PER_TRACK;
  for (int i = 0; i < MAX_TARGETS; ++i) {
    int bp = i * PARTICLE_TRACK_STRIDE;
    const SirParticleTrack& p = smc[i];
    if (!truth.active[i] || !p.initialized) {
      particles_buffer[bp + 0] = 0.0;
      continue;
    }
    particles_buffer[bp + 0] = 1.0;
    particles_buffer[bp + 1] = p.n_eff;
    particles_buffer[bp + 2] = p.ghost_x;
    particles_buffer[bp + 3] = p.ghost_y;
    particles_buffer[bp + 4] = p.ghost_z;
    particles_buffer[bp + 5] = p.particle_sigma_m;

    for (int s = 0; s < EXPORT_PARTICLES_PER_TRACK; ++s) {
      int k = s * STEP;
      int sp = bp + 6 + s * 4;
      particles_buffer[sp + 0] = p.px[k];
      particles_buffer[sp + 1] = p.py[k];
      particles_buffer[sp + 2] = p.pz[k];
      particles_buffer[sp + 3] = clamp_d(p.w[k] * static_cast<double>(NUM_PARTICLES), 0.1, 3.0);
    }
  }
}

// --- CPTC / ACI Online Adaptive Conformal Prediction + CUSUM ---
inline void update_conformal_track(int idx, double pred_horizon_x, double pred_horizon_y,
                                   double pred_horizon_z, double sigma_pos_m) {
  ConformalState& c = cp[idx];
  const SingerEkfTrack& ef = ekf[idx];
  const SirParticleTrack& pf = smc[idx];
  if (!ef.initialized) return;

  double curr_x = pf.initialized ? 0.6 * ef.x[0] + 0.4 * pf.mean_x : ef.x[0];
  double curr_y = pf.initialized ? 0.6 * ef.x[1] + 0.4 * pf.mean_y : ef.x[1];
  double curr_z = pf.initialized ? 0.6 * ef.x[2] + 0.4 * pf.mean_z : ef.x[2];

  constexpr int H_LAG = 5;
  c.regime_changed = 0;

  if (c.hist_count >= H_LAG) {
    int lag_idx = (c.hist_head + HIST_LEN - H_LAG) % HIST_LEN;
    double fx = c.hist_x[lag_idx];
    double fy = c.hist_y[lag_idx];
    double fz = c.hist_z[lag_idx];

    double s_t = std::sqrt((curr_x - fx) * (curr_x - fx) +
                           (curr_y - fy) * (curr_y - fy) +
                           (curr_z - fz) * (curr_z - fz));
    c.last_s_t = s_t;

    double expected = std::fmax(c.score_ema, 12.0);
    c.cusum_stat = std::fmax(0.0, c.cusum_stat + (s_t - expected - 8.5));
    c.score_ema = 0.85 * c.score_ema + 0.15 * s_t;

    if (c.cusum_stat > 55.0) {
      c.regime_changed = 1;
      c.cusum_stat = 0.0;
      c.alpha_t = 0.04;
      c.q_base_m = std::fmax(c.q_base_m, s_t * 1.35);
    }

    double mult = std::sqrt(std::fmax(-2.0 * std::log(clamp_d(c.alpha_t, 0.015, 0.40)) / 4.60517, 0.45));
    double q_short = std::fmax(c.q_base_m, 18.0 + 1.45 * sigma_pos_m) * mult;
    bool covered = (s_t <= q_short);

    c.empirical_trials++;
    if (covered) c.empirical_hits++;

    constexpr double GAMMA = 0.05;
    constexpr double ALPHA_TARGET = 0.10;
    c.alpha_t = clamp_d(c.alpha_t + GAMMA * (ALPHA_TARGET - (covered ? 0.0 : 1.0)), 0.02, 0.35);
    c.q_base_m = 0.85 * c.q_base_m + 0.15 * std::fmax(s_t * 1.15, 20.0 + 1.25 * sigma_pos_m);
  }

  c.hist_x[c.hist_head] = pred_horizon_x;
  c.hist_y[c.hist_head] = pred_horizon_y;
  c.hist_z[c.hist_head] = pred_horizon_z;
  c.hist_head = (c.hist_head + 1) % HIST_LEN;
  if (c.hist_count < HIST_LEN) c.hist_count++;

  double scale = std::sqrt(std::fmax(-2.0 * std::log(clamp_d(c.alpha_t, 0.015, 0.40)) / 4.60517, 0.50));
  double base_r = std::fmax(c.q_base_m, 16.0 + 1.35 * sigma_pos_m) * scale;
  c.q_5s_m = clamp_d(base_r * 1.65, 22.0, 260.0);
  c.q_10s_m = clamp_d(base_r * 2.55, 34.0, 380.0);
  c.q_15s_m = clamp_d(base_r * 3.45, 48.0, 520.0);
}

inline void sync_conformal_buffer() {
  int total_hits = 0;
  int total_trials = 0;
  double alpha_sum = 0.0;
  int active_cnt = 0;
  int any_cusum = 0;

  for (int i = 0; i < MAX_TARGETS; ++i) {
    int bc = CONFORMAL_HEADER + i * CONFORMAL_STRIDE;
    if (!truth.active[i] || !ekf[i].initialized) {
      conformal_buffer[bc + 0] = 0.0;
      continue;
    }
    const ConformalState& c = cp[i];
    double emp = static_cast<double>(c.empirical_hits) / static_cast<double>(std::fmax(c.empirical_trials, 1));
    conformal_buffer[bc + 0] = 1.0;
    conformal_buffer[bc + 1] = c.alpha_t;
    conformal_buffer[bc + 2] = c.q_5s_m;
    conformal_buffer[bc + 3] = c.q_10s_m;
    conformal_buffer[bc + 4] = c.q_15s_m;
    conformal_buffer[bc + 5] = c.last_s_t;
    conformal_buffer[bc + 6] = c.cusum_stat;
    conformal_buffer[bc + 7] = static_cast<double>(c.regime_changed);
    conformal_buffer[bc + 8] = emp;

    total_hits += c.empirical_hits;
    total_trials += c.empirical_trials;
    alpha_sum += c.alpha_t;
    active_cnt++;
    if (c.regime_changed) any_cusum = 1;
  }

  conformal_buffer[0] = 0.90;
  conformal_buffer[1] = total_trials > 0
                            ? static_cast<double>(total_hits) / static_cast<double>(total_trials)
                            : 0.905;
  conformal_buffer[2] = active_cnt > 0 ? alpha_sum / static_cast<double>(active_cnt) : 0.10;
  conformal_buffer[3] = static_cast<double>(any_cusum);
}

// --- Bayesian Inverse Optimal Control Goal Posterior ---
inline double terrain_cost_to_go(double x, double z, int goal_node) {
  double gx = nodes.x[goal_node];
  double gz = nodes.z[goal_node];
  double d = std::hypot(gx - x, gz - z);
  double h_mid = terrain_height_internal(0.5 * (x + gx), 0.5 * (z + gz));
  return d + 1.4 * h_mid;
}

inline void compute_bayesian_goal_posterior(int idx, double out_probs[NUM_NODES], int& out_best_g) {
  const SirParticleTrack& p = smc[idx];
  const SingerEkfTrack& ef = ekf[idx];
  double px = p.initialized ? p.mean_x : ef.x[0];
  double pz = p.initialized ? p.mean_z : ef.x[2];
  double pvx = p.initialized ? p.mean_vx : ef.x[3];
  double pvz = p.initialized ? p.mean_vz : ef.x[5];
  double ix = p.initialized ? p.init_x : px;
  double iz = p.initialized ? p.init_z : pz;
  double cost_so_far = p.initialized ? p.path_cost : 0.0;

  constexpr double BETA = 0.0085;
  double log_post[NUM_NODES];
  double max_lp = -1e30;
  double spd = std::hypot(pvx, pvz);

  for (int g = 0; g < NUM_NODES; ++g) {
    double v_curr = terrain_cost_to_go(px, pz, g);
    double v_init = terrain_cost_to_go(ix, iz, g);
    double prior = nodes.hp[g] > 0.0 ? DEFAULT_NODES[g].strategic_weight : 0.15;

    double heading_bonus = 0.0;
    if (spd > 2.0) {
      double dx = nodes.x[g] - px;
      double dz = nodes.z[g] - pz;
      double dn = std::fmax(std::hypot(dx, dz), 1.0);
      heading_bonus = 95.0 * ((dx * pvx + dz * pvz) / (dn * spd));
    }

    double obj = (cost_so_far + v_curr - v_init) - heading_bonus;
    log_post[g] = std::log(prior) - BETA * obj;
    if (log_post[g] > max_lp) max_lp = log_post[g];
  }

  double sum_p = 0.0;
  for (int g = 0; g < NUM_NODES; ++g) {
    out_probs[g] = std::exp(clamp_d(log_post[g] - max_lp, -20.0, 0.0));
    sum_p += out_probs[g];
  }
  out_best_g = 0;
  double best_p = -1.0;
  double inv = 1.0 / std::fmax(sum_p, 1e-12);
  for (int g = 0; g < NUM_NODES; ++g) {
    out_probs[g] *= inv;
    if (out_probs[g] > best_p) {
      best_p = out_probs[g];
      out_best_g = g;
    }
  }
}

inline void rollout_singer_horizon(const SingerEkfTrack& f, double horizon_s,
                                   double& out_x, double& out_y, double& out_z) {
  double px = f.x[0], py = f.x[1], pz = f.x[2];
  double vx = f.x[3], vy = f.x[4], vz = f.x[5];
  double ax = f.x[6], ay = f.x[7], az = f.x[8];
  constexpr double STEP = 0.5;
  int steps = static_cast<int>(horizon_s / STEP);
  double decay = std::exp(-SINGER_ALPHA * STEP);

  for (int s = 0; s < steps; ++s) {
    px += vx * STEP + 0.5 * ax * STEP * STEP;
    py += vy * STEP + 0.5 * ay * STEP * STEP;
    pz += vz * STEP + 0.5 * az * STEP * STEP;
    vx += ax * STEP;
    vy += ay * STEP;
    vz += az * STEP;
    ax *= decay;
    ay *= decay;
    az *= decay;
    double floor_y = terrain_height_internal(px, pz) + 2.0;
    if (py < floor_y) py = floor_y;
  }
  out_x = px;
  out_y = py;
  out_z = pz;
}

// --- 6-Action POMDP Receding-Horizon 1,500-Rollout UCT MCTS ---
// Action encoding: 0=EW_JAM, 1=HEL_30KW, 2=VLS_SKYKNIGHT, 3=CIWS_35MM, 4=HOLD_MONITOR, 5=OPTICAL_DAZZLE
constexpr int MCTS_NUM_ACTIONS = 6;

struct PlannerWorldSnapshot {
  double node_hp[NUM_NODES];
  int vls_ammo;
  int ciws_ammo;
  double fog;
  double humidity_pct;
  double wind_vx;
  double wind_vz;
  double roe_house_weight;

  int active_count;
  int hostile_swarm_count;
  int track_idx[MAX_TARGETS];
  double x[MAX_TARGETS], y[MAX_TARGETS], z[MAX_TARGETS];
  double vx[MAX_TARGETS], vy[MAX_TARGETS], vz[MAX_TARGETS];
  double rf_w[MAX_TARGETS];
  double hel_j[MAX_TARGETS];
  int is_hostile[MAX_TARGETS];
  int goal_node[MAX_TARGETS];
};

inline void build_planner_snapshot(PlannerWorldSnapshot& ws, int disabled_mask,
                                   double fog_override, double wind_speed_override,
                                   int vls_ammo_override, double roe_house_weight) {
  for (int k = 0; k < NUM_NODES; ++k) {
    ws.node_hp[k] = ((disabled_mask & (1 << k)) != 0) ? 0.0 : nodes.hp[k];
  }
  ws.vls_ammo = vls_ammo_override >= 0 ? vls_ammo_override : nodes.ammo[3];
  ws.ciws_ammo = nodes.ammo[4];
  ws.fog = fog_override >= 0.0 ? clamp_d(fog_override, 0.0, 1.0) : env_fog_density;
  ws.humidity_pct = env_humidity_pct;
  ws.roe_house_weight = roe_house_weight;
  if (wind_speed_override >= 0.0) {
    double mag = std::fmax(std::hypot(env_wind_vx, env_wind_vz), 0.1);
    ws.wind_vx = (env_wind_vx / mag) * wind_speed_override;
    ws.wind_vz = (env_wind_vz / mag) * wind_speed_override;
  } else {
    ws.wind_vx = env_wind_vx;
    ws.wind_vz = env_wind_vz;
  }

  ws.active_count = 0;
  ws.hostile_swarm_count = 0;
  for (int i = 0; i < MAX_TARGETS; ++i) {
    if (!truth.active[i] || truth.status[i] != 0 || !ekf[i].initialized) continue;
    int t = ws.active_count++;
    ws.track_idx[t] = i;
    ws.x[t] = smc[i].initialized ? 0.5 * smc[i].mean_x + 0.5 * ekf[i].x[0] : ekf[i].x[0];
    ws.y[t] = smc[i].initialized ? 0.5 * smc[i].mean_y + 0.5 * ekf[i].x[1] : ekf[i].x[1];
    ws.z[t] = smc[i].initialized ? 0.5 * smc[i].mean_z + 0.5 * ekf[i].x[2] : ekf[i].x[2];
    ws.vx[t] = ekf[i].x[3];
    ws.vy[t] = ekf[i].x[4];
    ws.vz[t] = ekf[i].x[5];
    ws.rf_w[t] = smc[i].initialized ? smc[i].rf_observed_w : 0.0;
    ws.hel_j[t] = smc[i].initialized ? smc[i].hel_energy_est_j : 0.0;
    bool bird_or_iff = (smc[i].initialized && (smc[i].obs_bird || smc[i].obs_iff));
    ws.is_hostile[t] = bird_or_iff ? 0 : 1;
    if (ws.is_hostile[t]) ws.hostile_swarm_count++;

    double probs[NUM_NODES];
    int best_g = 5;
    compute_bayesian_goal_posterior(i, probs, best_g);
    ws.goal_node[t] = best_g;
  }
}

inline double compute_action_cost(const PlannerWorldSnapshot& ws, int action, double range2_m, int vls_rem) {
  if (action == 4) return 0.0; // HOLD
  if (action == 0) return 1.0; // EW (₹80)
  if (action == 5) return 1.0 + 0.1 * static_cast<double>(ws.hostile_swarm_count); // DAZZLE (₹80)
  if (action == 1) { // HEL (₹400 base + 0.45 * t_dwell humidity/fog penalty)
    double p_del = compute_hel_delivered_power(30000.0, range2_m, env_time_of_day, ws.fog, ws.humidity_pct);
    double p_abs = std::fmax(0.45 * p_del - 350.0, 250.0);
    double t_dwell = clamp_d(18000.0 / p_abs, 0.5, 18.0);
    return 3.0 + 0.45 * t_dwell;
  }
  if (action == 3) return 8.0; // CIWS 35mm (₹45k)
  // VLS SkyKnight (₹1.2Cr + 12.0 * scarcity multiplier)
  double ammo_frac = clamp_d(static_cast<double>(vls_rem) / 12.0, 0.0, 1.0);
  return 35.0 + 12.0 * (1.0 - ammo_frac);
}

inline double evaluate_action_epoch(const PlannerWorldSnapshot& ws, int t, int epoch,
                                    int action, double tx, double ty, double tz,
                                    double& hel_j, int& vls_rem, int& ciws_rem,
                                    bool& killed, bool& breached, bool& roe_violation) {
  double r2 = std::sqrt((tx - nodes.x[1]) * (tx - nodes.x[1]) +
                        (ty - nodes.y[1]) * (ty - nodes.y[1]) +
                        (tz - nodes.z[1]) * (tz - nodes.z[1]));
  double r_step = -compute_action_cost(ws, action, r2, vls_rem);

  if (ws.is_hostile[t] == 0) {
    if (action != 4) {
      roe_violation = true;
      return r_step - 200.0 * ws.roe_house_weight;
    }
    return 0.0;
  }

  double wind_drift = 0.08 * std::hypot(ws.wind_vx, ws.wind_vz);

  if (action == 0) { // EW Jammer (NODE-03)
    double r3 = std::sqrt((tx - nodes.x[2]) * (tx - nodes.x[2]) +
                          (ty - nodes.y[2]) * (ty - nodes.y[2]) +
                          (tz - nodes.z[2]) * (tz - nodes.z[2]));
    if (ws.node_hp[2] > 0.0 && ws.rf_w[t] > 0.0 && r3 <= 6000.0) {
      double js_lin = (320.0 * 15.0 * 9.0e6) / (ws.rf_w[t] * 2.0 * std::fmax(r3 * r3, 1.0));
      double js_db = 10.0 * std::log10(std::fmax(js_lin, 1e-12));
      if (js_db >= 14.0) {
        killed = true;
        r_step += 100.0;
      }
    }
  } else if (action == 5) { // Optical Dazzle (NODE-02, <= 1800m, blinds FPV & veers drone)
    bool clear = !los_occluded_internal(nodes.x[1], nodes.y[1], nodes.z[1], tx, ty, tz);
    if (ws.node_hp[1] > 0.0 && r2 <= 1800.0 && clear) {
      killed = true; // Blinded off-course mission kill
      r_step += 85.0;
    }
  } else if (action == 1) { // 30 kW HEL (NODE-02)
    bool clear = !los_occluded_internal(nodes.x[1], nodes.y[1], nodes.z[1], tx, ty, tz);
    if (ws.node_hp[1] > 0.0 && r2 <= 3000.0 && clear) {
      double p_del = compute_hel_delivered_power(30000.0, r2, env_time_of_day, ws.fog, ws.humidity_pct);
      double p_abs = 0.45 * p_del - 350.0;
      if (p_abs > 0.0) hel_j += p_abs * MCTS_EPOCH_DT;
      if (hel_j >= 18000.0) {
        killed = true;
        r_step += 100.0;
      } else {
        r_step += 22.0 * clamp_d(hel_j / 18000.0, 0.0, 1.0);
      }
    }
  } else if (action == 2) { // SkyKnight VLS (NODE-04)
    double r4 = std::sqrt((tx - nodes.x[3]) * (tx - nodes.x[3]) +
                          (ty - nodes.y[3]) * (ty - nodes.y[3]) +
                          (tz - nodes.z[3]) * (tz - nodes.z[3]));
    bool clear = !los_occluded_internal(nodes.x[3], nodes.y[3], nodes.z[3], tx, ty, tz);
    if (ws.node_hp[3] > 0.0 && vls_rem > 0 && r4 <= 10000.0 && clear) {
      vls_rem--;
      double pk = 0.90 - 0.08 * ws.fog;
      if (fast_uniform01() < pk || epoch == 0) {
        killed = true;
        r_step += 100.0;
      }
    } else {
      r_step -= 18.0;
    }
  } else if (action == 3) { // 35mm AHEAD CIWS (NODE-05)
    double r5 = std::sqrt((tx - nodes.x[4]) * (tx - nodes.x[4]) +
                          (ty - nodes.y[4]) * (ty - nodes.y[4]) +
                          (tz - nodes.z[4]) * (tz - nodes.z[4]));
    int house_id = check_ciws_backstop_internal(tx, ty, tz);
    if (house_id >= 0) {
      roe_violation = true;
      return r_step - 200.0 * ws.roe_house_weight;
    }
    if (ws.node_hp[4] > 0.0 && ciws_rem >= 12 && r5 <= 4000.0) {
      ciws_rem -= 12;
      double pk = clamp_d(0.88 - (r5 / 4000.0) * 0.25 - wind_drift * 0.04, 0.25, 0.92);
      if (fast_uniform01() < pk) {
        killed = true;
        r_step += 100.0;
      }
    } else {
      r_step -= 12.0;
    }
  }

  if (!killed) {
    int g = ws.goal_node[t];
    if (ws.node_hp[g] > 0.0) {
      double dist_node = std::sqrt((tx - nodes.x[g]) * (tx - nodes.x[g]) +
                                   (ty - nodes.y[g]) * (ty - nodes.y[g]) +
                                   (tz - nodes.z[g]) * (tz - nodes.z[g]));
      if (dist_node <= 45.0) {
        breached = true;
        r_step -= 150.0;
      }
    }
  }
  return r_step;
}

inline void solve_mcts_over_world(const PlannerWorldSnapshot& ws,
                                  int best_actions_out[MAX_TARGETS],
                                  double best_q_out[MAX_TARGETS],
                                  double& do_nothing_surv_pct,
                                  double& best_plan_surv_pct,
                                  double red_paths[MAX_TARGETS][5][3],
                                  double cyan_paths[MAX_TARGETS][5][3],
                                  double top3_branches[3][4]) {
  double root_q[MAX_TARGETS][MCTS_NUM_ACTIONS] = {};
  int root_n[MAX_TARGETS][MCTS_NUM_ACTIONS] = {};
  double root_breach_sum[MAX_TARGETS][MCTS_NUM_ACTIONS] = {};

  for (int t = 0; t < MAX_TARGETS; ++t) {
    best_actions_out[t] = 4;
    best_q_out[t] = 0.0;
  }
  for (int b = 0; b < 3; ++b) {
    top3_branches[b][0] = 4.0;
    top3_branches[b][1] = 0.0;
    top3_branches[b][2] = 0.0;
    top3_branches[b][3] = -1.0;
  }

  if (ws.active_count <= 0) {
    do_nothing_surv_pct = 100.0;
    best_plan_surv_pct = 100.0;
    return;
  }

  for (int r = 0; r < MCTS_ROLLOUTS; ++r) {
    int vls_rem = ws.vls_ammo;
    int ciws_rem = ws.ciws_ammo;
    int total_n = r + 1;

    int first_act[MAX_TARGETS];
    double x[MAX_TARGETS], y[MAX_TARGETS], z[MAX_TARGETS];
    double vx[MAX_TARGETS], vy[MAX_TARGETS], vz[MAX_TARGETS];
    double hel_j[MAX_TARGETS];
    bool killed[MAX_TARGETS];

    for (int t = 0; t < ws.active_count; ++t) {
      x[t] = ws.x[t];
      y[t] = ws.y[t];
      z[t] = ws.z[t];
      vx[t] = ws.vx[t];
      vy[t] = ws.vy[t];
      vz[t] = ws.vz[t];
      hel_j[t] = ws.hel_j[t];
      killed[t] = false;

      int chosen = 4;
      double best_uct = -1e30;
      double ln_n = std::log(static_cast<double>(total_n) + 1.0);
      for (int a = 0; a < MCTS_NUM_ACTIONS; ++a) {
        if (root_n[t][a] == 0) {
          chosen = a;
          break;
        }
        double mean_val = root_q[t][a] / static_cast<double>(root_n[t][a]);
        double uct = mean_val + 42.0 * std::sqrt(ln_n / static_cast<double>(root_n[t][a]));
        if (uct > best_uct) {
          best_uct = uct;
          chosen = a;
        }
      }
      first_act[t] = chosen;
    }

    double roll_reward[MAX_TARGETS] = {};
    int roll_breaches[MAX_TARGETS] = {};
    for (int e = 0; e < MCTS_EPOCHS; ++e) {
      for (int t = 0; t < ws.active_count; ++t) {
        if (killed[t]) continue;
        x[t] += vx[t] * MCTS_EPOCH_DT;
        z[t] += vz[t] * MCTS_EPOCH_DT;
        y[t] = std::fmax(terrain_height_internal(x[t], z[t]) + 2.0, y[t] + vy[t] * MCTS_EPOCH_DT);

        int act = (e == 0) ? first_act[t] : static_cast<int>(fast_uniform01() * MCTS_NUM_ACTIONS);
        if (act >= MCTS_NUM_ACTIONS) act = 4;

        bool breached = false;
        bool roe_viol = false;
        double rew = evaluate_action_epoch(ws, t, e, act, x[t], y[t], z[t],
                                           hel_j[t], vls_rem, ciws_rem,
                                           killed[t], breached, roe_viol);
        roll_reward[t] += rew;
        if (breached) {
          roll_breaches[t]++;
          killed[t] = true;
        }
      }
    }

    for (int t = 0; t < ws.active_count; ++t) {
      int a0 = first_act[t];
      root_n[t][a0]++;
      root_q[t][a0] += roll_reward[t];
      root_breach_sum[t][a0] += static_cast<double>(roll_breaches[t]);
    }
  }

  // Extract Top 3 decision branches across tracks & actions
  struct BranchCand {
    int action;
    double q;
    double breaches;
    int tid;
  };
  BranchCand cands[MAX_TARGETS * MCTS_NUM_ACTIONS];
  int cand_cnt = 0;

  double total_weight = 0.0;
  double red_lost_w = 0.0;
  double cyan_lost_w = 0.0;
  for (int k = 0; k < NUM_NODES; ++k) {
    if (ws.node_hp[k] > 0.0) total_weight += DEFAULT_NODES[k].strategic_weight;
  }

  int vls_sim = ws.vls_ammo;
  int ciws_sim = ws.ciws_ammo;
  bool node_breached_red[NUM_NODES] = {};
  bool node_breached_cyan[NUM_NODES] = {};

  for (int t = 0; t < ws.active_count; ++t) {
    int raw_idx = ws.track_idx[t];
    int best_a = 4;
    double best_mean = -1e30;
    for (int a = 0; a < MCTS_NUM_ACTIONS; ++a) {
      if (root_n[t][a] == 0) continue;
      double m = root_q[t][a] / static_cast<double>(root_n[t][a]);
      double br = root_breach_sum[t][a] / static_cast<double>(root_n[t][a]);
      cands[cand_cnt++] = {a, m, br, raw_idx};
      if (m > best_mean) {
        best_mean = m;
        best_a = a;
      }
    }
    if (ws.is_hostile[t] == 0) best_a = 4;
    best_actions_out[raw_idx] = best_a;
    best_q_out[raw_idx] = best_mean;

    int g = ws.goal_node[t];
    double red_x = ws.x[t], red_y = ws.y[t], red_z = ws.z[t];
    double cyan_x = ws.x[t], cyan_y = ws.y[t], cyan_z = ws.z[t];
    double rvx = ws.vx[t], rvy = ws.vy[t], rvz = ws.vz[t];
    double spd = std::fmax(std::hypot(rvx, rvz), 1.0);
    bool red_dead = false;
    bool cyan_dead = false;
    double cyan_hel_j = ws.hel_j[t];

    for (int p = 0; p < 5; ++p) {
      double dt_pt = 3.0;
      if (!red_dead) {
        double dx = nodes.x[g] - red_x;
        double dz = nodes.z[g] - red_z;
        double d = std::fmax(std::hypot(dx, dz), 1.0);
        if (ws.is_hostile[t]) {
          rvx = 0.65 * rvx + 0.35 * (dx / d) * spd;
          rvz = 0.65 * rvz + 0.35 * (dz / d) * spd;
        }
        red_x += rvx * dt_pt;
        red_z += rvz * dt_pt;
        red_y = std::fmax(terrain_height_internal(red_x, red_z) + 2.0, red_y + rvy * dt_pt);
        double dn = std::hypot(nodes.x[g] - red_x, nodes.z[g] - red_z);
        if (ws.is_hostile[t] && dn <= 55.0) {
          red_dead = true;
          red_x = nodes.x[g];
          red_z = nodes.z[g];
          red_y = nodes.y[g];
          if (!node_breached_red[g]) {
            node_breached_red[g] = true;
            red_lost_w += DEFAULT_NODES[g].strategic_weight;
          }
        }
      }
      red_paths[raw_idx][p][0] = red_x;
      red_paths[raw_idx][p][1] = red_y;
      red_paths[raw_idx][p][2] = red_z;

      if (!cyan_dead) {
        cyan_x += rvx * dt_pt;
        cyan_z += rvz * dt_pt;
        cyan_y = std::fmax(terrain_height_internal(cyan_x, cyan_z) + 2.0, cyan_y + rvy * dt_pt);

        bool dummy_b = false, dummy_r = false;
        evaluate_action_epoch(ws, t, p, best_a, cyan_x, cyan_y, cyan_z,
                              cyan_hel_j, vls_sim, ciws_sim, cyan_dead, dummy_b, dummy_r);
        if (cyan_dead) {
          cyan_y = std::fmax(terrain_height_internal(cyan_x, cyan_z) + 2.0, cyan_y - 12.0);
        } else if (ws.is_hostile[t] && p >= 3 && std::hypot(nodes.x[g] - cyan_x, nodes.z[g] - cyan_z) <= 55.0) {
          if (!node_breached_cyan[g]) {
            node_breached_cyan[g] = true;
            cyan_lost_w += DEFAULT_NODES[g].strategic_weight;
          }
        }
      }
      cyan_paths[raw_idx][p][0] = cyan_x;
      cyan_paths[raw_idx][p][1] = cyan_y;
      cyan_paths[raw_idx][p][2] = cyan_z;
    }
  }

  // Sort & pick Top 3 branches
  for (int b = 0; b < 3 && b < cand_cnt; ++b) {
    int best_idx = b;
    for (int j = b + 1; j < cand_cnt; ++j) {
      if (cands[j].q > cands[best_idx].q) best_idx = j;
    }
    BranchCand tmp = cands[b];
    cands[b] = cands[best_idx];
    cands[best_idx] = tmp;

    top3_branches[b][0] = static_cast<double>(cands[b].action);
    top3_branches[b][1] = cands[b].q;
    top3_branches[b][2] = cands[b].breaches;
    top3_branches[b][3] = static_cast<double>(cands[b].tid);
  }

  if (total_weight <= 0.0) {
    do_nothing_surv_pct = 0.0;
    best_plan_surv_pct = 0.0;
  } else {
    double raw_red = 100.0 * clamp_d(1.0 - red_lost_w / total_weight, 0.0, 1.0);
    double raw_cyan = 100.0 * clamp_d(1.0 - cyan_lost_w / total_weight, 0.0, 1.0);
    if (ws.hostile_swarm_count == 0) {
      raw_red = 100.0;
      raw_cyan = 100.0;
    }
    do_nothing_surv_pct = raw_red;
    best_plan_surv_pct = std::fmax(raw_red, raw_cyan);
  }
}

inline void emit_pred_and_forecast() {
  double total_weight = 0.0;
  for (int k = 0; k < NUM_NODES; ++k) {
    if (nodes.hp[k] > 0.0) total_weight += DEFAULT_NODES[k].strategic_weight;
  }

  double node_threatened[NUM_NODES] = {};
  double earliest_breach = 99.0;
  int breach_node = -1;
  double best_breach_prob = 0.0;

  for (int i = 0; i < MAX_TARGETS; ++i) {
    int bp = i * PRED_STRIDE;
    const SingerEkfTrack& f = ekf[i];

    if (!truth.active[i] || !f.initialized) {
      for (int j = 0; j < PRED_STRIDE; ++j) pred_buffer[bp + j] = 0.0;
      continue;
    }

    const SirParticleTrack& pf = smc[i];
    double fx = pf.initialized ? 0.65 * f.x[0] + 0.35 * pf.mean_x : f.x[0];
    double fy = pf.initialized ? 0.65 * f.x[1] + 0.35 * pf.mean_y : f.x[1];
    double fz = pf.initialized ? 0.65 * f.x[2] + 0.35 * pf.mean_z : f.x[2];

    pred_buffer[bp + 0] = 1.0;
    pred_buffer[bp + 1] = fx;
    pred_buffer[bp + 2] = fy;
    pred_buffer[bp + 3] = fz;
    for (int k = 3; k < 9; ++k) pred_buffer[bp + 1 + k] = f.x[k];

    double ekf_sigma = clamp_d(std::sqrt(std::fmax(1.0, f.P[0] + f.P[10] + f.P[20])), 4.0, 450.0);
    double pos_sigma = pf.initialized ? std::fmax(ekf_sigma, pf.particle_sigma_m) : ekf_sigma;
    pred_buffer[bp + 10] = pos_sigma;

    double accel_mag = std::sqrt(f.x[6] * f.x[6] + f.x[7] * f.x[7] + f.x[8] * f.x[8]);
    double maneuver_prob = clamp_d((f.nis_ema - 1.1) / 3.2 + accel_mag / 32.0, 0.0, 1.0);
    pred_buffer[bp + 11] = maneuver_prob;

    double v_sq = f.x[3] * f.x[3] + f.x[4] * f.x[4] + f.x[5] * f.x[5];
    int mode = 0;
    bool diving_on_node = false;
    double track_min_cpa = 99.0;
    int track_target_node = -1;

    bool is_hostile = !(pf.initialized && (pf.obs_bird || pf.obs_iff));

    for (int k = 0; k < NUM_NODES; ++k) {
      if (nodes.hp[k] <= 0.0 || !is_hostile) continue;
      double dx = fx - nodes.x[k];
      double dy = fy - nodes.y[k];
      double dz = fz - nodes.z[k];
      double t_cpa = v_sq > 1.0
                         ? std::fmax(0.0, -(dx * f.x[3] + dy * f.x[4] + dz * f.x[5]) / v_sq)
                         : 0.0;
      double mx = dx + f.x[3] * t_cpa;
      double my = dy + f.x[4] * t_cpa;
      double mz = dz + f.x[5] * t_cpa;
      double d_cpa = std::sqrt(mx * mx + my * my + mz * mz);

      if (d_cpa <= 95.0 && t_cpa <= 45.0 && truth.status[i] == 0) {
        diving_on_node = true;
        double bp_prob = clamp_d(std::exp(-(d_cpa * d_cpa) / (65.0 * 65.0)), 0.0, 1.0);
        if (bp_prob > node_threatened[k]) node_threatened[k] = bp_prob;
        if (t_cpa < track_min_cpa) {
          track_min_cpa = t_cpa;
          track_target_node = k;
        }
        if (t_cpa < earliest_breach) {
          earliest_breach = t_cpa;
          breach_node = k;
          best_breach_prob = bp_prob;
        }
      }
    }

    if (diving_on_node && f.x[4] < -3.0 && track_target_node >= 0) {
      mode = 3;
    } else if (maneuver_prob >= 0.45) {
      mode = 1;
    }
    pred_buffer[bp + 12] = static_cast<double>(mode);

    double p5x, p5y, p5z, p10x, p10y, p10z, p15x, p15y, p15z;
    rollout_singer_horizon(f, 5.0, p5x, p5y, p5z);
    rollout_singer_horizon(f, 10.0, p10x, p10y, p10z);
    rollout_singer_horizon(f, 15.0, p15x, p15y, p15z);
    pred_buffer[bp + 13] = p5x;
    pred_buffer[bp + 14] = p5y;
    pred_buffer[bp + 15] = p5z;
    pred_buffer[bp + 16] = p10x;
    pred_buffer[bp + 17] = p10y;
    pred_buffer[bp + 18] = p10z;
    pred_buffer[bp + 19] = p15x;
    pred_buffer[bp + 20] = p15y;
    pred_buffer[bp + 21] = p15z;

    double q04x, q04y, q04z;
    rollout_singer_horizon(f, 0.25, q04x, q04y, q04z);
    update_conformal_track(i, q04x, q04y, q04z, pos_sigma);

    double speed = std::sqrt(v_sq);
    double u15 = clamp_d(pos_sigma * 3.0 + 18.0 * maneuver_prob * 4.5 + 0.04 * speed * 15.0, 12.0, 750.0);
    pred_buffer[bp + 22] = u15;

    double r_vls = std::sqrt((fx - nodes.x[3]) * (fx - nodes.x[3]) +
                             (fy - nodes.y[3]) * (fy - nodes.y[3]) +
                             (fz - nodes.z[3]) * (fz - nodes.z[3]));
    double g_margin = clamp_d(1.0 - (accel_mag / (MAX_INTERCEPTOR_G * G_ACCEL)) * 1.4, 0.35, 1.0);
    double pk_pre = clamp_d(0.94 * std::exp(-(r_vls * r_vls) / (9500.0 * 9500.0)) * g_margin * (1.0 - 0.15 * maneuver_prob), 0.05, 0.96);
    if (!is_hostile || r_vls > 10000.0) pk_pre = 0.0;
    pred_buffer[bp + 23] = pk_pre;
  }

  double loss_weight = 0.0;
  for (int k = 0; k < NUM_NODES; ++k) {
    loss_weight += DEFAULT_NODES[k].strategic_weight * node_threatened[k];
  }
  double loss_pct = total_weight > 0.0 ? clamp_d((loss_weight / total_weight) * 100.0, 0.0, 100.0) : 0.0;

  double mask_eta = 99.0;
  int coll_house = -1;
  double eng_start = 0.0;
  double eng_end = 15.0;

  int sel = selected_track_idx;
  if (sel < 0 || sel >= MAX_TARGETS || !truth.active[sel] || !ekf[sel].initialized || truth.status[sel] == 2) {
    for (int i = 0; i < MAX_TARGETS; ++i) {
      if (truth.active[i] && truth.status[i] == 0 && ekf[i].initialized) {
        sel = i;
        break;
      }
    }
  }
  if (sel >= 0 && sel < MAX_TARGETS && truth.active[sel] && ekf[sel].initialized) {
    const SingerEkfTrack& sf = ekf[sel];
    coll_house = check_ciws_backstop_internal(sf.x[0], sf.x[1], sf.x[2]);
    for (int t = 1; t <= 30; ++t) {
      double h = 0.5 * static_cast<double>(t);
      double hx, hy, hz;
      rollout_singer_horizon(sf, h, hx, hy, hz);
      if (los_occluded_internal(nodes.x[0], nodes.y[0], nodes.z[0], hx, hy, hz)) {
        mask_eta = h;
        eng_end = std::fmax(0.5, h - 0.5);
        break;
      }
    }
  }

  battery_forecast_buffer[0] = loss_pct;
  battery_forecast_buffer[1] = earliest_breach;
  battery_forecast_buffer[2] = static_cast<double>(breach_node);
  battery_forecast_buffer[3] = best_breach_prob;
  battery_forecast_buffer[4] = mask_eta;
  battery_forecast_buffer[5] = static_cast<double>(coll_house);
  battery_forecast_buffer[6] = eng_start;
  battery_forecast_buffer[7] = eng_end;

  sync_particles_buffer();
  sync_conformal_buffer();
}

struct MissileState6 {
  double x, y, z, vx, vy, vz;
};

// Section 2.2 RK4 SkyKnight VLS: 2.2s solid booster (145 m/s^2), 0.0014 v^2 drag, 28G lateral APN
inline MissileState6 eval_missile_deriv(const MissileState6& s, double flight_time,
                                        double est_tx, double est_ty, double est_tz,
                                        double est_tvx, double est_tvy, double est_tvz,
                                        double est_tax, double est_tay, double est_taz,
                                        bool seeker_locked) {
  double speed_sq = s.vx * s.vx + s.vy * s.vy + s.vz * s.vz;
  double speed = std::sqrt(std::fmax(speed_sq, 1e-4));

  constexpr double k_drag = 0.0014;
  double ax = -k_drag * s.vx * speed;
  double ay = -k_drag * s.vy * speed - G_ACCEL;
  double az = -k_drag * s.vz * speed;

  if (flight_time < 2.2) {
    constexpr double booster_accel = 145.0;
    ax += booster_accel * (s.vx / speed);
    ay += booster_accel * (s.vy / speed);
    az += booster_accel * (s.vz / speed);
  }

  if (seeker_locked) {
    compute_apn_internal(s.x, s.y, s.z, s.vx, s.vy, s.vz,
                         est_tx, est_ty, est_tz,
                         est_tvx, est_tvy, est_tvz,
                         est_tax, est_tay, est_taz,
                         4.2, 6.5);
    double gx = guidance_out[0];
    double gy = guidance_out[1];
    double gz = guidance_out[2];
    double g_mag = std::sqrt(gx * gx + gy * gy + gz * gz);
    double max_lat = MAX_INTERCEPTOR_G * G_ACCEL;
    if (g_mag > max_lat) {
      double sc = max_lat / g_mag;
      gx *= sc;
      gy *= sc;
      gz *= sc;
    }
    ax += gx;
    ay += gy;
    az += gz;
  }

  return {s.vx, s.vy, s.vz, ax, ay, az};
}

} // namespace

extern "C" {

double get_terrain_height(double x, double z) {
  return terrain_height_internal(x, z);
}

int is_los_occluded(double x1, double y1, double z1, double x2, double y2, double z2) {
  return los_occluded_internal(x1, y1, z1, x2, y2, z2);
}

int check_ciws_backstop(double tx, double ty, double tz) {
  return check_ciws_backstop_internal(tx, ty, tz);
}

void set_environment(int time_of_day, double fog_density) {
  env_time_of_day = (time_of_day >= 0 && time_of_day <= 2) ? time_of_day : 0;
  env_fog_density = clamp_d(fog_density, 0.0, 1.0);
}

void set_environment_ex(int time_of_day, double fog_density, double humidity_pct) {
  set_environment(time_of_day, fog_density);
  env_humidity_pct = clamp_d(humidity_pct, 0.0, 100.0);
}

void set_wind(double wind_vx, double wind_vz) {
  env_wind_vx = clamp_d(wind_vx, -40.0, 40.0);
  env_wind_vz = clamp_d(wind_vz, -40.0, 40.0);
}

int start_piloting(int target_idx) {
  if (target_idx < 0 || target_idx >= MAX_TARGETS || !truth.active[target_idx] ||
      truth.status[target_idx] != 0 || truth.signature_class[target_idx] != 0) {
    return 0;
  }

  pilot_target_idx = target_idx;
  pilot_heading_rad = std::atan2(truth.vz[target_idx], truth.vx[target_idx]);
  const double cruise_speed = std::fmax(truth.cruise_speed[target_idx], 12.0);
  const double min_speed = std::fmin(12.0, cruise_speed * 0.35);
  const double max_speed = cruise_speed * 1.6;
  pilot_speed_mps = clamp_d(std::hypot(truth.vx[target_idx], truth.vz[target_idx]),
                            min_speed, max_speed);
  pilot_throttle = 0.0;
  pilot_turn = 0.0;
  pilot_climb = 0.0;
  return 1;
}

void set_pilot_input(double throttle, double turn, double climb) {
  if (pilot_target_idx < 0 || pilot_target_idx >= MAX_TARGETS ||
      !truth.active[pilot_target_idx] || truth.status[pilot_target_idx] != 0) {
    return;
  }
  pilot_throttle = std::isfinite(throttle) ? clamp_d(throttle, -1.0, 1.0) : 0.0;
  pilot_turn = std::isfinite(turn) ? clamp_d(turn, -1.0, 1.0) : 0.0;
  pilot_climb = std::isfinite(climb) ? clamp_d(climb, -1.0, 1.0) : 0.0;
}

void stop_piloting() {
  pilot_target_idx = -1;
  pilot_throttle = 0.0;
  pilot_turn = 0.0;
  pilot_climb = 0.0;
}

void set_selected_track(int target_idx) {
  selected_track_idx = target_idx;
}

void init_kernel(uint64_t seed) {
  rng_state = seed ? seed : 0x123456789ABCDEFULL;
  fast_rng_state = static_cast<uint32_t>((rng_state ^ (rng_state >> 32)) | 1ULL);
  event_count = 0;
  env_time_of_day = 0;
  env_fog_density = 0.10;
  env_humidity_pct = 55.0;
  env_wind_vx = 3.5;
  env_wind_vz = 1.8;
  kernel_sim_time_s = 0.0;
  hel_cooldown_s = 0.0;
  selected_track_idx = 0;
  stop_piloting();

  for (int k = 0; k < NUM_NODES; ++k) {
    nodes.x[k] = DEFAULT_NODES[k].x;
    nodes.z[k] = DEFAULT_NODES[k].z;
    nodes.y[k] = terrain_height_internal(nodes.x[k], nodes.z[k]) + DEFAULT_NODES[k].mount_y;
    nodes.hp[k] = DEFAULT_NODES[k].max_hp;
    nodes.max_hp[k] = DEFAULT_NODES[k].max_hp;
    nodes.armor_kpa[k] = DEFAULT_NODES[k].armor_kpa;
    nodes.ammo[k] = DEFAULT_NODES[k].default_ammo;
    nodes.strategic_weight[k] = DEFAULT_NODES[k].strategic_weight;
    nodes.kind[k] = static_cast<uint8_t>(k);
    nodes.active[k] = 1;
  }
  for (int k = NUM_NODES; k < MAX_NODE_INSTANCES; ++k) {
    nodes.x[k] = nodes.z[k] = nodes.y[k] = 0.0;
    nodes.hp[k] = nodes.max_hp[k] = nodes.armor_kpa[k] = nodes.strategic_weight[k] = 0.0;
    nodes.ammo[k] = 0;
    nodes.kind[k] = 0;
    nodes.active[k] = 0;
  }

  // Exact Section 2.1 Radial 14 Houses
  for (int h = 0; h < NUM_HOUSES; ++h) {
    double angle = (2.0 * PI * static_cast<double>(h)) / 14.0 + 0.22;
    double radius = 320.0 + static_cast<double>(h % 4) * 85.0;
    double hx = radius * std::cos(angle);
    double hz = radius * std::sin(angle);
    houses[h] = {hx, terrain_height_internal(hx, hz), hz, 9.0, 7.0, 8.5};
  }

  for (int i = 0; i < MAX_TARGETS; ++i) {
    truth.active[i] = 0;
    truth.status[i] = 0;
    truth.laser_energy_j[i] = 0.0;
    truth.jam_time_s[i] = 0.0;
    truth.dazzle_rem_s[i] = 0.0;
    truth.rotor_hz[i] = 0.0;
    truth.target_node_idx[i] = -1;
    truth.signature_class[i] = 0;
    truth.evasive_flag[i] = 0;
    truth.cruise_speed[i] = 0.0;
    truth.maneuver_phase[i] = 0.0;

    acoustic_ring[i].head = 0;
    acoustic_ring[i].count = 0;

    ekf[i].initialized = 0;
    ekf[i].hits = 0;
    ekf[i].coasting = 0;
    ekf[i].nis_ema = 0.0;
    ekf[i].flight_mode = 0;
    for (int k = 0; k < 9; ++k) ekf[i].x[k] = 0.0;
    for (int k = 0; k < 81; ++k) ekf[i].P[k] = 0.0;

    smc[i].initialized = 0;
    smc[i].n_eff = static_cast<double>(NUM_PARTICLES);
    smc[i].path_cost = 0.0;
    smc[i].rf_observed_w = 0.0;
    smc[i].acoustic_hz_obs = 0.0;
    smc[i].hel_energy_est_j = 0.0;
    smc[i].obs_bird = 0;
    smc[i].obs_iff = 0;

    cp[i].hist_head = 0;
    cp[i].hist_count = 0;
    cp[i].alpha_t = 0.10;
    cp[i].q_base_m = 28.0;
    cp[i].q_5s_m = 45.0;
    cp[i].q_10s_m = 72.0;
    cp[i].q_15s_m = 98.0;
    cp[i].last_s_t = 0.0;
    cp[i].cusum_stat = 0.0;
    cp[i].score_ema = 18.0;
    cp[i].regime_changed = 0;
    cp[i].empirical_hits = 9;
    cp[i].empirical_trials = 10;

    for (int j = 0; j < OBS_STRIDE; ++j) obs_buffer[i * OBS_STRIDE + j] = 0.0;
    for (int j = 0; j < PRED_STRIDE; ++j) pred_buffer[i * PRED_STRIDE + j] = 0.0;
    for (int j = 0; j < TRUTH_STRIDE; ++j) truth_buffer[i * TRUTH_STRIDE + j] = 0.0;
  }

  for (int m = 0; m < MAX_INTERCEPTORS; ++m) {
    interceptors.active[m] = 0;
    interceptors.target_idx[m] = -1;
    interceptors.flight_time[m] = 0.0;
    interceptors.prev_miss[m] = 1e9;
    interceptors.seeker_locked[m] = 0;
  }

  for (int b = 0; b < FORECAST_SIZE; ++b) battery_forecast_buffer[b] = 0.0;
  battery_forecast_buffer[1] = 99.0;
  battery_forecast_buffer[2] = -1.0;
  battery_forecast_buffer[4] = 99.0;
  battery_forecast_buffer[5] = -1.0;
  battery_forecast_buffer[7] = 15.0;

  for (double& v : particles_buffer) v = 0.0;
  for (double& v : conformal_buffer) v = 0.0;
  for (double& v : mcts_buffer) v = 0.0;
  for (double& v : shadow_buffer) v = 0.0;
  conformal_buffer[0] = 0.90;
  conformal_buffer[1] = 0.90;
  conformal_buffer[2] = 0.10;
  mcts_buffer[0] = 100.0;
  mcts_buffer[1] = 100.0;
  mcts_buffer[3] = static_cast<double>(MCTS_ROLLOUTS);

  sync_node_buffer();
  sync_house_buffer();
  sync_interceptor_buffer();
}

void set_node_health(int node_idx, double hp) {
  if (node_idx < 0 || node_idx >= NUM_NODES) return;
  nodes.hp[node_idx] = clamp_d(hp, 0.0, nodes.max_hp[node_idx]);
  sync_node_buffer();
}

void set_node_state(int node_idx, double hp, int ammo) {
  if (node_idx < 0 || node_idx >= NUM_NODES) return;
  nodes.hp[node_idx] = clamp_d(hp, 0.0, nodes.max_hp[node_idx]);
  if (ammo >= 0) nodes.ammo[node_idx] = ammo;
  sync_node_buffer();
}

void set_node_instance(int slot, int kind, double x, double z, int active, double hp, int ammo) {
  if (slot < NUM_NODES || slot >= MAX_NODE_INSTANCES || kind < 0 || kind >= NUM_NODES) return;
  nodes.active[slot] = static_cast<uint8_t>(active != 0);
  nodes.kind[slot] = static_cast<uint8_t>(kind);
  if (active == 0) {
    nodes.hp[slot] = 0.0;
    sync_node_buffer();
    return;
  }
  nodes.x[slot] = clamp_d(x, -12000.0, 12000.0);
  nodes.z[slot] = clamp_d(z, -12000.0, 12000.0);
  nodes.y[slot] = terrain_height_internal(nodes.x[slot], nodes.z[slot]) + DEFAULT_NODES[kind].mount_y;
  nodes.hp[slot] = DEFAULT_NODES[kind].max_hp;
  nodes.max_hp[slot] = DEFAULT_NODES[kind].max_hp;
  nodes.armor_kpa[slot] = DEFAULT_NODES[kind].armor_kpa;
  nodes.strategic_weight[slot] = DEFAULT_NODES[kind].strategic_weight;
  nodes.ammo[slot] = DEFAULT_NODES[kind].default_ammo;
  if (hp >= 0.0) nodes.hp[slot] = clamp_d(hp, 0.0, nodes.max_hp[slot]);
  if (ammo >= 0) nodes.ammo[slot] = ammo;
  sync_node_buffer();
}

void spawn_truth_target_ex(int idx, double x, double y, double z,
                           double vx, double vy, double vz,
                           double rcs_m2, double rf_watts, double warhead_kg,
                           int target_node_idx, int signature_class) {
  if (idx < 0 || idx >= MAX_TARGETS) return;
  double min_y = terrain_height_internal(x, z) + 1.0;
  truth.x[idx] = x;
  truth.y[idx] = std::fmax(y, min_y);
  truth.z[idx] = z;
  truth.vx[idx] = vx;
  truth.vy[idx] = vy;
  truth.vz[idx] = vz;
  truth.rcs[idx] = rcs_m2;
  truth.rf_watts[idx] = rf_watts;
  truth.warhead_kg[idx] = (signature_class == 2) ? 0.0 : warhead_kg;
  truth.laser_energy_j[idx] = 0.0;
  truth.jam_time_s[idx] = 0.0;
  truth.dazzle_rem_s[idx] = 0.0;
  truth.rotor_hz[idx] = (signature_class == 0) ? (126.0 + static_cast<double>((idx * 13) % 48)) : 0.0;
  truth.target_node_idx[idx] = (target_node_idx >= 0 && target_node_idx < NUM_NODES) ? target_node_idx : -1;
  truth.signature_class[idx] = static_cast<uint8_t>(signature_class == 2 ? 2 : (signature_class == 1 ? 1 : 0));
  truth.evasive_flag[idx] = static_cast<uint8_t>((signature_class == 0 && (idx % 2 == 1)) ? 1 : 0);
  truth.cruise_speed[idx] = std::sqrt(vx * vx + vy * vy + vz * vz);
  truth.maneuver_phase[idx] = static_cast<double>(idx) * 1.1;
  truth.active[idx] = 1;
  truth.status[idx] = 0;
  int truth_base = idx * TRUTH_STRIDE;
  truth_buffer[truth_base + 0] = 1.0;
  truth_buffer[truth_base + 1] = truth.x[idx];
  truth_buffer[truth_base + 2] = truth.y[idx];
  truth_buffer[truth_base + 3] = truth.z[idx];
  truth_buffer[truth_base + 4] = truth.vx[idx];
  truth_buffer[truth_base + 5] = truth.vy[idx];
  truth_buffer[truth_base + 6] = truth.vz[idx];
  truth_buffer[truth_base + 7] = 0.0;
  truth_buffer[truth_base + 8] = static_cast<double>(truth.signature_class[idx]);
  truth_buffer[truth_base + 9] = rcs_m2;
  truth_buffer[truth_base + 10] = rf_watts;
  truth_buffer[truth_base + 11] = warhead_kg;

  acoustic_ring[idx].head = 0;
  acoustic_ring[idx].count = 0;
  ekf[idx].initialized = 0;
  ekf[idx].hits = 0;
  smc[idx].initialized = 0;
  smc[idx].path_cost = 0.0;
  smc[idx].rf_observed_w = 0.0;
  smc[idx].acoustic_hz_obs = 0.0;
  smc[idx].hel_energy_est_j = 0.0;
  smc[idx].obs_bird = 0;
  smc[idx].obs_iff = 0;
  cp[idx].hist_count = 0;
  cp[idx].alpha_t = 0.10;
  cp[idx].cusum_stat = 0.0;
  cp[idx].empirical_hits = 9;
  cp[idx].empirical_trials = 10;
}

void spawn_truth_target(int idx, double x, double y, double z,
                        double vx, double vy, double vz,
                        double rcs_m2, double rf_watts, double warhead_kg) {
  spawn_truth_target_ex(idx, x, y, z, vx, vy, vz, rcs_m2, rf_watts, warhead_kg, -1, 0);
}

void remove_truth_target(int idx) {
  if (idx < 0 || idx >= MAX_TARGETS) return;
  truth.active[idx] = 0;
  truth.status[idx] = 2;
  ekf[idx].initialized = 0;
  smc[idx].initialized = 0;
  for (int j = 0; j < TRUTH_STRIDE; ++j) truth_buffer[idx * TRUTH_STRIDE + j] = 0.0;
}

void destroy_truth_target(int idx) {
  if (idx >= 0 && idx < MAX_TARGETS) {
    truth.status[idx] = 2;
    truth_buffer[idx * TRUTH_STRIDE + 7] = 2.0;
  }
}

int activate_dazzle(int target_idx) {
  if (nodes.hp[1] <= 0.0) return 0;
  if (target_idx < 0 || target_idx >= MAX_TARGETS || !truth.active[target_idx] || truth.status[target_idx] != 0) return 0;
  const SirParticleTrack& pf = smc[target_idx];
  double est_x = pf.initialized ? pf.mean_x : ekf[target_idx].x[0];
  double est_y = pf.initialized ? pf.mean_y : ekf[target_idx].x[1];
  double est_z = pf.initialized ? pf.mean_z : ekf[target_idx].x[2];
  double dx = est_x - nodes.x[1];
  double dy = est_y - nodes.y[1];
  double dz = est_z - nodes.z[1];
  double dist = std::sqrt(dx * dx + dy * dy + dz * dz);
  if (dist > 1800.0) return 0;
  if (los_occluded_internal(nodes.x[1], nodes.y[1], nodes.z[1], truth.x[target_idx], truth.y[target_idx], truth.z[target_idx])) {
    return 0;
  }
  truth.dazzle_rem_s[target_idx] = 4.0;
  push_event(4, target_idx, 1, truth.x[target_idx], truth.y[target_idx], truth.z[target_idx], 0.0, 2.0);
  return 1;
}

int launch_interceptor(int target_idx) {
  if (nodes.hp[3] <= 0.0 || nodes.ammo[3] <= 0) return -1;
  if (target_idx < 0 || target_idx >= MAX_TARGETS || !truth.active[target_idx]) return -1;
  if (!ekf[target_idx].initialized) return -1;

  for (int m = 0; m < MAX_INTERCEPTORS; ++m) {
    if (!interceptors.active[m]) {
      nodes.ammo[3]--;
      interceptors.active[m] = 1;
      interceptors.target_idx[m] = target_idx;
      interceptors.x[m] = nodes.x[3];
      interceptors.y[m] = nodes.y[3] + 2.5;
      interceptors.z[m] = nodes.z[3];

      double tx = smc[target_idx].initialized ? smc[target_idx].mean_x : ekf[target_idx].x[0];
      double ty = smc[target_idx].initialized ? smc[target_idx].mean_y : ekf[target_idx].x[1];
      double tz = smc[target_idx].initialized ? smc[target_idx].mean_z : ekf[target_idx].x[2];
      double dx = tx - interceptors.x[m];
      double dy = ty - interceptors.y[m];
      double dz = tz - interceptors.z[m];
      double d = std::sqrt(std::fmax(dx * dx + dy * dy + dz * dz, 1.0));
      interceptors.vx[m] = (dx / d) * 110.0;
      interceptors.vy[m] = (dy / d) * 110.0 + 36.0;
      interceptors.vz[m] = (dz / d) * 110.0;

      interceptors.flight_time[m] = 0.0;
      interceptors.prev_miss[m] = 1e9;
      interceptors.seeker_locked[m] = 1;
      sync_node_buffer();
      sync_interceptor_buffer();
      return m;
    }
  }
  return -1;
}

int fire_ciws_burst(int target_idx, double aim_x, double aim_y, double aim_z) {
  if (nodes.hp[4] <= 0.0 || nodes.ammo[4] < 12) return 0;
  if (target_idx < 0 || target_idx >= MAX_TARGETS || !truth.active[target_idx]) return 0;

  nodes.ammo[4] -= 12;
  sync_node_buffer();

  double dx = aim_x - nodes.x[4];
  double dy = aim_y - nodes.y[4];
  double dz = aim_z - nodes.z[4];
  double range = std::sqrt(std::fmax(dx * dx + dy * dy + dz * dz, 1.0));
  if (range > 4000.0) {
    push_event(3, target_idx, 4, aim_x, aim_y, aim_z, range, 0.0);
    return 0;
  }

  double tof = range / 1050.0;
  double wind_drift_x = 0.14 * env_wind_vx * tof * tof;
  double wind_drift_z = 0.14 * env_wind_vz * tof * tof;

  double disp_sigma = std::fmax(1.2, range * 0.0045 + 0.05 * std::hypot(env_wind_vx, env_wind_vz));
  double ex = (truth.x[target_idx] + wind_drift_x) - aim_x + next_gaussian(disp_sigma);
  double ey = truth.y[target_idx] - aim_y + next_gaussian(disp_sigma * 0.7);
  double ez = (truth.z[target_idx] + wind_drift_z) - aim_z + next_gaussian(disp_sigma);
  double miss_dist = std::sqrt(ex * ex + ey * ey + ez * ez);

  double cone_radius = std::fmax(8.5, range * 0.011);
  double pk = 0.92 * std::exp(-(miss_dist * miss_dist) / (cone_radius * cone_radius));
  bool hit = next_uniform() < pk;
  if (hit) {
    truth.status[target_idx] = 2;
  }
  push_event(3, target_idx, 4, aim_x, aim_y, aim_z, miss_dist, hit ? 1.0 : 0.0);
  return hit ? 1 : 0;
}

void run_mcts_plan() {
  auto t0 = std::chrono::steady_clock::now();
  PlannerWorldSnapshot ws;
  build_planner_snapshot(ws, 0, -1.0, -1.0, -1, 1.0);

  int best_actions[MAX_TARGETS];
  double best_q[MAX_TARGETS];
  double red_surv = 100.0, cyan_surv = 100.0;
  double red_paths[MAX_TARGETS][5][3] = {};
  double cyan_paths[MAX_TARGETS][5][3] = {};
  double top3_branches[3][4] = {};

  solve_mcts_over_world(ws, best_actions, best_q, red_surv, cyan_surv, red_paths, cyan_paths, top3_branches);

  auto t1 = std::chrono::steady_clock::now();
  double elapsed_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

  mcts_buffer[0] = cyan_surv;
  mcts_buffer[1] = red_surv;
  mcts_buffer[2] = cyan_surv - red_surv;
  mcts_buffer[3] = static_cast<double>(MCTS_ROLLOUTS);
  mcts_buffer[4] = elapsed_ms;
  for (int k = 0; k < NUM_NODES; ++k) mcts_buffer[5 + k] = 0.0;
  mcts_buffer[11] = 0.0;
  for (int b = 0; b < 3; ++b) {
    mcts_buffer[12 + b * 4 + 0] = top3_branches[b][0];
    mcts_buffer[12 + b * 4 + 1] = top3_branches[b][1];
    mcts_buffer[12 + b * 4 + 2] = top3_branches[b][2];
    mcts_buffer[12 + b * 4 + 3] = top3_branches[b][3];
  }

  for (int i = 0; i < MAX_TARGETS; ++i) {
    int bm = MCTS_HEADER + i * MCTS_TRACK_STRIDE;
    if (!truth.active[i] || truth.status[i] == 2 || !ekf[i].initialized) {
      mcts_buffer[bm + 0] = 0.0;
      continue;
    }
    mcts_buffer[bm + 0] = 1.0;

    double g_probs[NUM_NODES];
    int best_g = 5;
    compute_bayesian_goal_posterior(i, g_probs, best_g);
    for (int k = 0; k < NUM_NODES; ++k) {
      mcts_buffer[bm + 1 + k] = g_probs[k];
      mcts_buffer[5 + k] += g_probs[k];
    }
    mcts_buffer[bm + 7] = static_cast<double>(best_g);
    mcts_buffer[bm + 8] = static_cast<double>(best_actions[i]);
    mcts_buffer[bm + 9] = best_q[i];

    for (int p = 0; p < 5; ++p) {
      mcts_buffer[bm + 10 + p * 3 + 0] = red_paths[i][p][0];
      mcts_buffer[bm + 10 + p * 3 + 1] = red_paths[i][p][1];
      mcts_buffer[bm + 10 + p * 3 + 2] = red_paths[i][p][2];

      mcts_buffer[bm + 25 + p * 3 + 0] = cyan_paths[i][p][0];
      mcts_buffer[bm + 25 + p * 3 + 1] = cyan_paths[i][p][1];
      mcts_buffer[bm + 25 + p * 3 + 2] = cyan_paths[i][p][2];
    }
  }
}

void run_shadow_whatif(int disabled_node_mask, double fog_override,
                       double wind_speed_mps, int ammo_override_vls,
                       double roe_house_weight) {
  auto t0 = std::chrono::steady_clock::now();
  PlannerWorldSnapshot ws;
  build_planner_snapshot(ws, disabled_node_mask, fog_override, wind_speed_mps,
                         ammo_override_vls, roe_house_weight > 0.0 ? roe_house_weight : 1.0);

  int best_actions[MAX_TARGETS];
  double best_q[MAX_TARGETS];
  double red_surv = 100.0, cyan_surv = 100.0;
  double red_paths[MAX_TARGETS][5][3] = {};
  double cyan_paths[MAX_TARGETS][5][3] = {};
  double top3_branches[3][4] = {};

  solve_mcts_over_world(ws, best_actions, best_q, red_surv, cyan_surv, red_paths, cyan_paths, top3_branches);

  auto t1 = std::chrono::steady_clock::now();
  double elapsed_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

  shadow_buffer[0] = 1.0;
  shadow_buffer[1] = cyan_surv;
  shadow_buffer[2] = red_surv;
  shadow_buffer[3] = cyan_surv - red_surv;
  shadow_buffer[4] = elapsed_ms;
  shadow_buffer[5] = ws.fog;
  shadow_buffer[6] = static_cast<double>(ws.vls_ammo);
  shadow_buffer[7] = static_cast<double>(disabled_node_mask);

  for (int i = 0; i < MAX_TARGETS; ++i) {
    int bs = SHADOW_HEADER + i * SHADOW_TRACK_STRIDE;
    if (!truth.active[i] || truth.status[i] != 0 || !ekf[i].initialized) {
      shadow_buffer[bs + 0] = 0.0;
      continue;
    }
    shadow_buffer[bs + 0] = 1.0;
    shadow_buffer[bs + 1] = static_cast<double>(best_actions[i]);
    for (int p = 0; p < 5; ++p) {
      shadow_buffer[bs + 2 + p * 3 + 0] = red_paths[i][p][0];
      shadow_buffer[bs + 2 + p * 3 + 1] = red_paths[i][p][1];
      shadow_buffer[bs + 2 + p * 3 + 2] = red_paths[i][p][2];

      shadow_buffer[bs + 17 + p * 3 + 0] = cyan_paths[i][p][0];
      shadow_buffer[bs + 17 + p * 3 + 1] = cyan_paths[i][p][1];
      shadow_buffer[bs + 17 + p * 3 + 2] = cyan_paths[i][p][2];
    }
  }
}

void step_simulation(double dt, bool radar_online, bool esm_online,
                     bool jammer_active, double jammer_power_w,
                     bool laser_active, int laser_target_idx, double laser_power_w) {
  kernel_sim_time_s += dt;
  if (hel_cooldown_s > 0.0) hel_cooldown_s = std::fmax(0.0, hel_cooldown_s - dt);
  if (pilot_target_idx >= 0 &&
      (!truth.active[pilot_target_idx] || truth.status[pilot_target_idx] != 0)) {
    stop_piloting();
  }

  constexpr double pt = 2000.0;
  constexpr double gain = 1000.0;
  const double lambda = C_LIGHT / 10.0e9;
  constexpr double bw = 1.0e6;
  const double noise_power = K_BOLTZMANN * T0_KELVIN * bw * 2.5;

  bool effective_radar = radar_online && (nodes.hp[0] > 0.0);
  if (!effective_radar) {
    for (int k = NUM_NODES; k < MAX_NODE_INSTANCES; ++k) {
      if (nodes.active[k] && nodes.kind[k] == 0 && nodes.hp[k] > 0.0) {
        effective_radar = radar_online;
        break;
      }
    }
  }
  const bool effective_eoir = (nodes.hp[1] > 0.0);
  const bool effective_esm = esm_online && (nodes.hp[2] > 0.0);
  const bool effective_jammer = jammer_active && (nodes.hp[2] > 0.0);
  const bool effective_laser = laser_active && (nodes.hp[1] > 0.0) && (hel_cooldown_s <= 0.0);
  const bool effective_acoustic = (nodes.hp[5] > 0.0);

  double eoir_max_range = 4800.0 * (1.0 - 0.30 * env_fog_density);
  double eoir_bird_range = 3500.0;
  if (env_time_of_day == 1) {
    eoir_max_range = 4200.0 * (1.0 - 0.30 * env_fog_density);
  } else if (env_time_of_day == 2) {
    eoir_max_range = 5200.0 * (1.0 - 0.22 * env_fog_density);
    eoir_bird_range = 1600.0;
  }

  for (int i = 0; i < MAX_TARGETS; ++i) {
    if (!truth.active[i]) continue;
    if (truth.dazzle_rem_s[i] > 0.0) {
      truth.dazzle_rem_s[i] = std::fmax(0.0, truth.dazzle_rem_s[i] - dt);
    }

    if (truth.status[i] == 1) {
      double damp = std::pow(0.45, dt);
      truth.vx[i] *= damp;
      truth.vz[i] *= damp;
      truth.vy[i] = -6.0;
    } else if (truth.status[i] == 0 && i == pilot_target_idx) {
      const double cruise_speed = std::fmax(truth.cruise_speed[i], 12.0);
      const double min_speed = std::fmin(12.0, cruise_speed * 0.35);
      const double max_speed = cruise_speed * 1.6;
      pilot_speed_mps = clamp_d(pilot_speed_mps + pilot_throttle * 12.0 * dt,
                                min_speed, max_speed);
      pilot_heading_rad = std::remainder(pilot_heading_rad + pilot_turn * 0.95 * dt,
                                         2.0 * PI);
      truth.vx[i] = std::cos(pilot_heading_rad) * pilot_speed_mps;
      truth.vz[i] = std::sin(pilot_heading_rad) * pilot_speed_mps;
      const double desired_vy = pilot_climb * 16.0;
      truth.vy[i] += (desired_vy - truth.vy[i]) * std::fmin(1.0, 2.4 * dt);
    } else if (truth.status[i] == 0 && truth.target_node_idx[i] >= 0 && truth.signature_class[i] != 2) {
      int nk = truth.target_node_idx[i];
      double tx = nodes.x[nk] - truth.x[i];
      double ty = nodes.y[nk] - truth.y[i];
      double tz = nodes.z[nk] - truth.z[i];
      double dist_node = std::sqrt(tx * tx + ty * ty + tz * tz);
      if (dist_node > 1e-3 && truth.cruise_speed[i] > 1.0) {
        double ux = tx / dist_node;
        double uy = ty / dist_node;
        double uz = tz / dist_node;

        double weave_x = 0.0, weave_z = 0.0;
        if (truth.evasive_flag[i] && dist_node > 260.0) {
          truth.maneuver_phase[i] += 1.6 * dt;
          double lat = 14.0 * std::sin(truth.maneuver_phase[i]);
          weave_x = -uz * lat;
          weave_z = ux * lat;
        }

        // Optical Dazzle degrades drone guidance accuracy by 65%
        double guide_scale = (truth.dazzle_rem_s[i] > 0.0) ? 0.35 : 1.0;
        double dazzle_err = (truth.dazzle_rem_s[i] > 0.0) ? 28.0 * std::sin(kernel_sim_time_s * 5.0 + i) : 0.0;

        double desired_vx = ux * truth.cruise_speed[i] * guide_scale + weave_x - uz * dazzle_err;
        double desired_vy = uy * truth.cruise_speed[i] * guide_scale;
        double desired_vz = uz * truth.cruise_speed[i] * guide_scale + weave_z + ux * dazzle_err;
        double steer = std::fmin(1.0, 0.90 * guide_scale * dt);
        truth.vx[i] += (desired_vx - truth.vx[i]) * steer;
        truth.vy[i] += (desired_vy - truth.vy[i]) * steer;
        truth.vz[i] += (desired_vz - truth.vz[i]) * steer;
      }
    }

    if (truth.status[i] != 2) {
      truth.x[i] += truth.vx[i] * dt;
      truth.z[i] += truth.vz[i] * dt;
      double ground_y = terrain_height_internal(truth.x[i], truth.z[i]);
      truth.y[i] = std::fmax(ground_y, truth.y[i] + truth.vy[i] * dt);

      AcousticHistory& ar = acoustic_ring[i];
      ar.t[ar.head] = kernel_sim_time_s;
      ar.x[ar.head] = truth.x[i];
      ar.y[ar.head] = truth.y[i];
      ar.z[ar.head] = truth.z[i];
      ar.head = (ar.head + 1) % ACOUSTIC_HIST;
      if (ar.count < ACOUSTIC_HIST) ar.count++;

      if (truth.status[i] == 0 && truth.warhead_kg[i] > 0.0) {
        for (int k = 0; k < NUM_NODES; ++k) {
          if (nodes.hp[k] <= 0.0) continue;
          double dx = truth.x[i] - nodes.x[k];
          double dy = truth.y[i] - nodes.y[k];
          double dz = truth.z[i] - nodes.z[k];
          double d = std::sqrt(dx * dx + dy * dy + dz * dz);
          if (d <= 6.5) {
            detonate_warhead_against_nodes(i);
            break;
          }
        }
      }

      if (truth.status[i] == 1 && truth.y[i] <= ground_y + 0.3) {
        truth.status[i] = 2;
      }
    }

    // Tier 2: 30 kW HEL with Humidity & Fog Beer-Lambert Extinction
    double n2y = nodes.y[1];
    double dx2 = truth.x[i] - nodes.x[1];
    double dy2 = truth.y[i] - n2y;
    double dz2 = truth.z[i] - nodes.z[1];
    double range2 = std::sqrt(std::fmax(dx2 * dx2 + dy2 * dy2 + dz2 * dz2, 1.0));
    bool hel_los_clear = !los_occluded_internal(nodes.x[1], n2y, nodes.z[1],
                                                truth.x[i], truth.y[i], truth.z[i]);

    if (effective_laser && laser_target_idx == i && truth.status[i] != 2 &&
        range2 <= 3000.0 && hel_los_clear) {
      double p_del = compute_hel_delivered_power(laser_power_w, range2, env_time_of_day,
                                                 env_fog_density, env_humidity_pct);
      double p_abs = 0.45 * p_del - 350.0;
      if (p_abs > 0.0) {
        truth.laser_energy_j[i] += p_abs * dt;
      }
      if (truth.laser_energy_j[i] >= 18000.0) {
        truth.status[i] = 2;
        hel_cooldown_s = 2.0; // Section 2.2 2.0s thermal capacitor cooldown after kill
        push_event(4, i, 1, truth.x[i], truth.y[i], truth.z[i], truth.laser_energy_j[i], 1.0);
      }
    }

    // Tier 1: Soft-kill EW J/S Burn-Through from NODE-03 (> 1.8s failsafe, J/S >= 14 dB)
    double dx3 = truth.x[i] - nodes.x[2];
    double dy3 = truth.y[i] - nodes.y[2];
    double dz3 = truth.z[i] - nodes.z[2];
    double r3_sq = dx3 * dx3 + dy3 * dy3 + dz3 * dz3;
    double range3 = std::sqrt(std::fmax(r3_sq, 1.0));

    if (effective_jammer && truth.rf_watts[i] > 0.0 && truth.status[i] == 0 && range3 <= 6000.0) {
      double js_linear = (jammer_power_w * 15.0 * 9.0e6) /
                         (truth.rf_watts[i] * 2.0 * std::fmax(r3_sq, 1.0));
      double js_db = 10.0 * std::log10(std::fmax(js_linear, 1e-12));
      if (js_db >= 14.0) {
        truth.jam_time_s[i] += dt;
        if (truth.jam_time_s[i] >= 1.8) {
          truth.status[i] = 1;
          push_event(5, i, 2, truth.x[i], truth.y[i], truth.z[i], js_db, truth.jam_time_s[i]);
        }
      }
    }
  }

  // 2. Unscripted RK4 SkyKnight VLS Interceptor Physics (reads EKF/Particle mean ONLY!)
  for (int m = 0; m < MAX_INTERCEPTORS; ++m) {
    if (!interceptors.active[m]) continue;
    int tid = interceptors.target_idx[m];
    interceptors.flight_time[m] += dt;

    if (tid < 0 || tid >= MAX_TARGETS || !truth.active[tid] || truth.status[tid] == 2) {
      interceptors.active[m] = 0;
      continue;
    }
    if (interceptors.flight_time[m] > 18.0) {
      push_event(2, tid, 3, interceptors.x[m], interceptors.y[m], interceptors.z[m], 999.0, 4.0); // burnout miss
      interceptors.active[m] = 0;
      continue;
    }

    const SingerEkfTrack& est = ekf[tid];
    double est_x = smc[tid].initialized ? 0.5 * est.x[0] + 0.5 * smc[tid].mean_x : est.x[0];
    double est_y = smc[tid].initialized ? 0.5 * est.x[1] + 0.5 * smc[tid].mean_y : est.x[1];
    double est_z = smc[tid].initialized ? 0.5 * est.x[2] + 0.5 * smc[tid].mean_z : est.x[2];

    bool locked = false;
    if (est.initialized && truth.status[tid] != 2) {
      double rx = est_x - interceptors.x[m];
      double ry = est_y - interceptors.y[m];
      double rz = est_z - interceptors.z[m];
      double r = std::sqrt(std::fmax(rx * rx + ry * ry + rz * rz, 1e-4));
      double spd = std::sqrt(interceptors.vx[m] * interceptors.vx[m] +
                             interceptors.vy[m] * interceptors.vy[m] +
                             interceptors.vz[m] * interceptors.vz[m]);
      double cos_angle = spd > 1.0
                             ? (rx * interceptors.vx[m] + ry * interceptors.vy[m] +
                                rz * interceptors.vz[m]) /
                                   (r * spd)
                             : 1.0;
      bool occluded = los_occluded_internal(interceptors.x[m], interceptors.y[m], interceptors.z[m],
                                            est_x, est_y, est_z);
      locked = (!occluded) && (interceptors.flight_time[m] < 1.25 || cos_angle >= SEEKER_COS_HALF_FOV);
    }
    interceptors.seeker_locked[m] = locked ? 1 : 0;

    MissileState6 s0 = {interceptors.x[m],  interceptors.y[m],  interceptors.z[m],
                        interceptors.vx[m], interceptors.vy[m], interceptors.vz[m]};
    double t0 = interceptors.flight_time[m] - dt;
    auto deriv = [&](const MissileState6& st, double ft) {
      return eval_missile_deriv(st, ft, est_x, est_y, est_z,
                                est.x[3], est.x[4], est.x[5],
                                est.x[6], est.x[7], est.x[8], locked);
    };

    MissileState6 k1 = deriv(s0, t0);
    MissileState6 s1 = {s0.x + 0.5 * dt * k1.x,   s0.y + 0.5 * dt * k1.y,   s0.z + 0.5 * dt * k1.z,
                        s0.vx + 0.5 * dt * k1.vx, s0.vy + 0.5 * dt * k1.vy, s0.vz + 0.5 * dt * k1.vz};
    MissileState6 k2 = deriv(s1, t0 + 0.5 * dt);
    MissileState6 s2 = {s0.x + 0.5 * dt * k2.x,   s0.y + 0.5 * dt * k2.y,   s0.z + 0.5 * dt * k2.z,
                        s0.vx + 0.5 * dt * k2.vx, s0.vy + 0.5 * dt * k2.vy, s0.vz + 0.5 * dt * k2.vz};
    MissileState6 k3 = deriv(s2, t0 + 0.5 * dt);
    MissileState6 s3 = {s0.x + dt * k3.x,   s0.y + dt * k3.y,   s0.z + dt * k3.z,
                        s0.vx + dt * k3.vx, s0.vy + dt * k3.vy, s0.vz + dt * k3.vz};
    MissileState6 k4 = deriv(s3, t0 + dt);

    double prev_x = interceptors.x[m], prev_y = interceptors.y[m], prev_z = interceptors.z[m];
    interceptors.x[m] += (dt / 6.0) * (k1.x + 2.0 * k2.x + 2.0 * k3.x + k4.x);
    interceptors.y[m] += (dt / 6.0) * (k1.y + 2.0 * k2.y + 2.0 * k3.y + k4.y);
    interceptors.z[m] += (dt / 6.0) * (k1.z + 2.0 * k2.z + 2.0 * k3.z + k4.z);
    interceptors.vx[m] += (dt / 6.0) * (k1.vx + 2.0 * k2.vx + 2.0 * k3.vx + k4.vx);
    interceptors.vy[m] += (dt / 6.0) * (k1.vy + 2.0 * k2.vy + 2.0 * k3.vy + k4.vy);
    interceptors.vz[m] += (dt / 6.0) * (k1.vz + 2.0 * k2.vz + 2.0 * k3.vz + k4.vz);

    double ground_m = terrain_height_internal(interceptors.x[m], interceptors.z[m]);
    if (interceptors.y[m] <= ground_m) {
      push_event(2, tid, 3, interceptors.x[m], ground_m, interceptors.z[m], 999.0, 5.0); // terrain crash
      interceptors.active[m] = 0;
      continue;
    }

    // Sub-step segment closest approach against true target (Section 2.2 CPA <= 6.5m)
    double segx = interceptors.x[m] - prev_x;
    double segy = interceptors.y[m] - prev_y;
    double segz = interceptors.z[m] - prev_z;
    double seg_sq = std::fmax(segx * segx + segy * segy + segz * segz, 1e-6);
    double proj = clamp_d(((truth.x[tid] - prev_x) * segx + (truth.y[tid] - prev_y) * segy + (truth.z[tid] - prev_z) * segz) / seg_sq, 0.0, 1.0);
    double cx = prev_x + segx * proj;
    double cy = prev_y + segy * proj;
    double cz = prev_z + segz * proj;
    double seg_dist = std::sqrt((truth.x[tid] - cx) * (truth.x[tid] - cx) +
                                (truth.y[tid] - cy) * (truth.y[tid] - cy) +
                                (truth.z[tid] - cz) * (truth.z[tid] - cz));

    double end_dist = std::sqrt((truth.x[tid] - interceptors.x[m]) * (truth.x[tid] - interceptors.x[m]) +
                                (truth.y[tid] - interceptors.y[m]) * (truth.y[tid] - interceptors.y[m]) +
                                (truth.z[tid] - interceptors.z[m]) * (truth.z[tid] - interceptors.z[m]));
    double miss_eval = std::fmin(seg_dist, end_dist);

    bool passed_cpa = (interceptors.flight_time[m] > 0.35 &&
                       interceptors.prev_miss[m] < 24.0 &&
                       end_dist > interceptors.prev_miss[m]);
    if (miss_eval <= 6.5 || passed_cpa) {
      double miss_m = std::fmin(miss_eval, interceptors.prev_miss[m]);
      double pk = (miss_m <= 6.5) ? 0.96 : 0.92 * std::exp(-(miss_m * miss_m) / (10.5 * 10.5));
      bool hit = (truth.status[tid] != 2) && (next_uniform() < pk);
      if (hit) truth.status[tid] = 2;
      push_event(2, tid, 3, cx, cy, cz, miss_m, hit ? 1.0 : 0.0);
      interceptors.active[m] = 0;
    } else {
      interceptors.prev_miss[m] = end_dist;
    }
  }

  // 3. Multi-Sensor LOS + Passive Acoustic Mesh Observations & Filter Updates
  for (int i = 0; i < MAX_TARGETS; ++i) {
    int base_obs = i * OBS_STRIDE;
    int base_truth = i * TRUTH_STRIDE;

    if (!truth.active[i]) {
      obs_buffer[base_obs] = 0.0;
      truth_buffer[base_truth] = 0.0;
      continue;
    }

    truth_buffer[base_truth + 0] = 1.0;
    truth_buffer[base_truth + 1] = truth.x[i];
    truth_buffer[base_truth + 2] = truth.y[i];
    truth_buffer[base_truth + 3] = truth.z[i];
    truth_buffer[base_truth + 4] = truth.vx[i];
    truth_buffer[base_truth + 5] = truth.vy[i];
    truth_buffer[base_truth + 6] = truth.vz[i];
    truth_buffer[base_truth + 7] = static_cast<double>(truth.status[i]);
    truth_buffer[base_truth + 8] = static_cast<double>(truth.signature_class[i]);
    truth_buffer[base_truth + 9] = truth.rcs[i];
    truth_buffer[base_truth + 10] = truth.rf_watts[i];
    truth_buffer[base_truth + 11] = truth.warhead_kg[i];

    // Channel 1: NODE-01 X-TAR3D
    int radar_idx = 0;
    double n1y = nodes.y[0];
    double dx1 = truth.x[i] - nodes.x[0];
    double dy1 = truth.y[i] - n1y;
    double dz1 = truth.z[i] - nodes.z[0];
    double r1_sq = dx1 * dx1 + dy1 * dy1 + dz1 * dz1;
    double r1 = std::sqrt(std::fmax(r1_sq, 1.0));
    bool r1_los = radar_online && nodes.hp[0] > 0.0 &&
                  !los_occluded_internal(nodes.x[0], n1y, nodes.z[0], truth.x[i], truth.y[i], truth.z[i]);

    double sigma_inst = -truth.rcs[i] * std::log(std::fmax(next_uniform(), 1e-9));
    double pr = (pt * gain * gain * lambda * lambda * sigma_inst) /
                (std::pow(4.0 * PI, 3.0) * r1_sq * r1_sq);
    double snr_linear = pr / noise_power;
    double snr_db = 10.0 * std::log10(std::fmax(snr_linear, 1e-12));
    bool radar_det = r1_los && (r1 <= 25000.0) &&
                     (snr_db >= 13.0) && (truth.status[i] != 2);
    for (int k = NUM_NODES; k < MAX_NODE_INSTANCES && effective_radar; ++k) {
      if (!nodes.active[k] || nodes.kind[k] != 0 || nodes.hp[k] <= 0.0) continue;
      double rx = truth.x[i] - nodes.x[k];
      double ry = truth.y[i] - nodes.y[k];
      double rz = truth.z[i] - nodes.z[k];
      double rrSq = rx * rx + ry * ry + rz * rz;
      double rr = std::sqrt(std::fmax(rrSq, 1.0));
      if (rr > 25000.0 || los_occluded_internal(nodes.x[k], nodes.y[k], nodes.z[k], truth.x[i], truth.y[i], truth.z[i])) continue;
      double candidateSnr = 10.0 * std::log10(std::fmax(
          (pt * gain * gain * lambda * lambda * sigma_inst) /
              (std::pow(4.0 * PI, 3.0) * rrSq * rrSq * noise_power),
          1e-12));
      if (candidateSnr > snr_db && candidateSnr >= 13.0) {
        radar_idx = k;
        n1y = nodes.y[k];
        dx1 = rx;
        dy1 = ry;
        dz1 = rz;
        r1_sq = rrSq;
        r1 = rr;
        snr_db = candidateSnr;
        snr_linear = std::pow(10.0, candidateSnr / 10.0);
        radar_det = true;
      }
    }

    // Channel 2: NODE-03 ESM RF
    double n3y = nodes.y[2];
    double dx3 = truth.x[i] - nodes.x[2];
    double dy3 = truth.y[i] - n3y;
    double dz3 = truth.z[i] - nodes.z[2];
    double r3 = std::sqrt(std::fmax(dx3 * dx3 + dy3 * dy3 + dz3 * dz3, 1.0));
    bool r3_los = !los_occluded_internal(nodes.x[2], n3y, nodes.z[2], truth.x[i], truth.y[i], truth.z[i]);
    bool rf_det = effective_esm && r3_los && (truth.rf_watts[i] > 0.0) &&
                  (r3 <= 12000.0) && (truth.status[i] != 2);

    // Channel 3: NODE-02 EO/IR + LWIR
    double n2y = nodes.y[1];
    double dx2 = truth.x[i] - nodes.x[1];
    double dy2 = truth.y[i] - n2y;
    double dz2 = truth.z[i] - nodes.z[1];
    double r2 = std::sqrt(std::fmax(dx2 * dx2 + dy2 * dy2 + dz2 * dz2, 1.0));
    bool r2_los = !los_occluded_internal(nodes.x[1], n2y, nodes.z[1], truth.x[i], truth.y[i], truth.z[i]);
    double effective_eoir_r = (truth.signature_class[i] == 1) ? eoir_bird_range : eoir_max_range;
    bool eoir_det = effective_eoir && r2_los && (r2 <= effective_eoir_r) && (truth.status[i] != 2);

    // Channel 4: Civil ADS-B IFF
    bool iff_det = (truth.signature_class[i] == 2) && (truth.status[i] != 2);

    // Channel 5 (4th Hostile Modality): Passive Acoustic Mesh (< 480m from NODE-06, 120-180Hz, speed-of-sound delay R/343)
    double r6 = std::sqrt((truth.x[i] - nodes.x[5]) * (truth.x[i] - nodes.x[5]) +
                          (truth.y[i] - nodes.y[5]) * (truth.y[i] - nodes.y[5]) +
                          (truth.z[i] - nodes.z[5]) * (truth.z[i] - nodes.z[5]));
    double acoustic_delay_s = r6 / C_SOUND;
    bool acoustic_det = effective_acoustic && (truth.rotor_hz[i] >= 100.0) && (r6 <= 480.0) && (truth.status[i] != 2);

    double js_db = -99.0;
    if (effective_jammer && truth.rf_watts[i] > 0.0 && r3 <= 6000.0) {
      double js_linear = (jammer_power_w * 15.0 * 9.0e6) /
                         (truth.rf_watts[i] * 2.0 * std::fmax(r3 * r3, 1.0));
      js_db = 10.0 * std::log10(std::fmax(js_linear, 1e-12));
    }

    int det_mask = (radar_det ? 1 : 0) | (rf_det ? 2 : 0) | (eoir_det ? 4 : 0) |
                   (iff_det ? 8 : 0) | (acoustic_det ? 16 : 0);
    obs_buffer[base_obs + 0] = static_cast<double>(det_mask);

    singer_ekf_predict(i, dt);

    bool has_meas_for_sir = false;
    double sir_mx = 0.0, sir_my = 0.0, sir_mz = 0.0, sir_r_sigma = 30.0;

    if (radar_det) {
      double sigma_r = (C_LIGHT / (2.0 * bw)) / std::sqrt(2.0 * snr_linear);
      double sigma_ang = 0.015 / std::sqrt(2.0 * snr_linear);
      double az1 = std::atan2(dz1, dx1) + next_gaussian(sigma_ang);
      double el1 = std::asin(clamp_d(dy1 / r1, -1.0, 1.0)) + next_gaussian(sigma_ang);
      double rm1 = std::fmax(1.0, r1 + next_gaussian(sigma_r));
      double vr1 = -(dx1 * truth.vx[i] + dy1 * truth.vy[i] + dz1 * truth.vz[i]) / r1 +
                   next_gaussian(0.5);

      obs_buffer[base_obs + 1] = 1.0;
      obs_buffer[base_obs + 2] = rm1;
      obs_buffer[base_obs + 3] = az1;
      obs_buffer[base_obs + 4] = el1;
      obs_buffer[base_obs + 5] = vr1;

      double cos_el = std::cos(el1);
      double mx = nodes.x[radar_idx] + rm1 * cos_el * std::cos(az1);
      double mz = nodes.z[radar_idx] + rm1 * cos_el * std::sin(az1);
      double my = std::fmax(terrain_height_internal(mx, mz), n1y + rm1 * std::sin(el1));
      double cross_var = std::fmax(36.0, (rm1 * sigma_ang) * (rm1 * sigma_ang) + sigma_r * sigma_r);
      singer_ekf_update_3d(i, mx, my, mz, cross_var, cross_var, cross_var);

      has_meas_for_sir = true;
      sir_mx = mx;
      sir_my = my;
      sir_mz = mz;
      sir_r_sigma = std::fmax(12.0, std::sqrt(cross_var));
    } else {
      obs_buffer[base_obs + 1] = 0.0;
      obs_buffer[base_obs + 2] = 0.0;
      obs_buffer[base_obs + 3] = 0.0;
      obs_buffer[base_obs + 4] = 0.0;
      obs_buffer[base_obs + 5] = 0.0;
    }
    obs_buffer[base_obs + 6] = snr_db;

    if (rf_det) {
      double az3 = std::atan2(dz3, dx3) + next_gaussian(0.025);
      double el3 = std::asin(clamp_d(dy3 / r3, -1.0, 1.0)) + next_gaussian(0.032);
      double rm3 = std::fmax(25.0, r3 + next_gaussian(320.0));
      obs_buffer[base_obs + 7] = 1.0;
      obs_buffer[base_obs + 8] = rm3;
      obs_buffer[base_obs + 9] = az3;
      obs_buffer[base_obs + 10] = el3;

      double cos_el = std::cos(el3);
      double mx = nodes.x[2] + rm3 * cos_el * std::cos(az3);
      double mz = nodes.z[2] + rm3 * cos_el * std::sin(az3);
      double my = std::fmax(terrain_height_internal(mx, mz), n3y + rm3 * std::sin(el3));
      singer_ekf_update_3d(i, mx, my, mz, 340.0 * 340.0, 220.0 * 220.0, 340.0 * 340.0);
      smc[i].rf_observed_w = 2.0;
      if (!has_meas_for_sir) {
        has_meas_for_sir = true;
        sir_mx = mx;
        sir_my = my;
        sir_mz = mz;
        sir_r_sigma = 160.0;
      }
    } else {
      obs_buffer[base_obs + 7] = 0.0;
      obs_buffer[base_obs + 8] = 0.0;
      obs_buffer[base_obs + 9] = 0.0;
      obs_buffer[base_obs + 10] = 0.0;
      smc[i].rf_observed_w = 0.0;
    }
    obs_buffer[base_obs + 11] = js_db;

    if (eoir_det) {
      double sigma_ang = (env_time_of_day == 2) ? 0.0032 : 0.0045;
      double az2 = std::atan2(dz2, dx2) + next_gaussian(sigma_ang);
      double el2 = std::asin(clamp_d(dy2 / r2, -1.0, 1.0)) + next_gaussian(sigma_ang);
      double sigma_lrf = (r2 <= 3800.0) ? 4.5 : 140.0;
      double rm2 = std::fmax(5.0, r2 + next_gaussian(sigma_lrf));

      obs_buffer[base_obs + 12] = 1.0;
      obs_buffer[base_obs + 13] = rm2;
      obs_buffer[base_obs + 14] = az2;
      obs_buffer[base_obs + 15] = el2;
      bool bird_id = (r2 <= eoir_bird_range && truth.signature_class[i] == 1);
      obs_buffer[base_obs + 16] = bird_id ? 1.0 : 0.0;
      if (bird_id) smc[i].obs_bird = 1;

      double cos_el = std::cos(el2);
      double mx = nodes.x[1] + rm2 * cos_el * std::cos(az2);
      double mz = nodes.z[1] + rm2 * cos_el * std::sin(az2);
      double my = std::fmax(terrain_height_internal(mx, mz), n2y + rm2 * std::sin(el2));
      double e_var = std::fmax(25.0, sigma_lrf * sigma_lrf + (rm2 * sigma_ang) * (rm2 * sigma_ang));
      singer_ekf_update_3d(i, mx, my, mz, e_var, e_var, e_var);
      has_meas_for_sir = true;
      sir_mx = mx;
      sir_my = my;
      sir_mz = mz;
      sir_r_sigma = std::fmax(8.0, std::sqrt(e_var));
    } else {
      obs_buffer[base_obs + 12] = 0.0;
      obs_buffer[base_obs + 13] = 0.0;
      obs_buffer[base_obs + 14] = 0.0;
      obs_buffer[base_obs + 15] = 0.0;
      obs_buffer[base_obs + 16] = 0.0;
    }

    if (acoustic_det) {
      // Sample delayed acoustic source at (kernel_sim_time_s - R / 343.0)
      double target_t = kernel_sim_time_s - acoustic_delay_s;
      const AcousticHistory& ar = acoustic_ring[i];
      double ax = truth.x[i], ay = truth.y[i], az = truth.z[i];
      if (ar.count > 0) {
        double best_dt = 1e9;
        for (int s = 0; s < ar.count; ++s) {
          int slot = (ar.head + ACOUSTIC_HIST - 1 - s) % ACOUSTIC_HIST;
          double d_t = std::fabs(ar.t[slot] - target_t);
          if (d_t < best_dt) {
            best_dt = d_t;
            ax = ar.x[slot];
            ay = ar.y[slot];
            az = ar.z[slot];
          }
        }
      }
      double nax = ax + next_gaussian(24.0);
      double nay = std::fmax(terrain_height_internal(ax, az) + 1.5, ay + next_gaussian(16.0));
      double naz = az + next_gaussian(24.0);
      singer_ekf_update_3d(i, nax, nay, naz, 35.0 * 35.0, 25.0 * 25.0, 35.0 * 35.0);
      smc[i].acoustic_hz_obs = truth.rotor_hz[i] + next_gaussian(2.0);
      obs_buffer[base_obs + 20] = 1.0;
      obs_buffer[base_obs + 21] = smc[i].acoustic_hz_obs;
      obs_buffer[base_obs + 22] = acoustic_delay_s;
      if (!has_meas_for_sir) {
        has_meas_for_sir = true;
        sir_mx = nax;
        sir_my = nay;
        sir_mz = naz;
        sir_r_sigma = 40.0;
      }
    } else {
      obs_buffer[base_obs + 20] = 0.0;
      obs_buffer[base_obs + 21] = 0.0;
      obs_buffer[base_obs + 22] = 0.0;
    }

    if (iff_det) smc[i].obs_iff = 1;

    if (!radar_det && !rf_det && !eoir_det && !acoustic_det && ekf[i].initialized) {
      ekf[i].coasting = 1;
    }

    double l_norm = std::fmin(1.0, truth.laser_energy_j[i] / 18000.0);
    obs_buffer[base_obs + 17] = l_norm;
    obs_buffer[base_obs + 18] = std::fmin(1.0, truth.jam_time_s[i] / 1.8);
    obs_buffer[base_obs + 19] = static_cast<double>(truth.status[i]);
    obs_buffer[base_obs + 23] = (truth.dazzle_rem_s[i] > 0.0) ? 1.0 : 0.0;

    smc[i].hel_energy_est_j = l_norm * 18000.0;
    if (truth.status[i] != 2) {
      sir_step_track(i, dt, has_meas_for_sir, sir_mx, sir_my, sir_mz, sir_r_sigma,
                     !r1_los && !eoir_det, (smc[i].obs_bird || smc[i].obs_iff));
    }
  }

  emit_pred_and_forecast();
  sync_node_buffer();
  sync_interceptor_buffer();
}

void step_sensors_and_truth(double dt, bool radar_online, bool esm_online,
                            bool jammer_active, double jammer_power_w,
                            bool laser_active, int laser_target_idx, double laser_power_w) {
  step_simulation(dt, radar_online, esm_online, jammer_active, jammer_power_w,
                  laser_active, laser_target_idx, laser_power_w);
}

void compute_apn_command(double mx, double my, double mz,
                         double mvx, double mvy, double mvz,
                         double tx, double ty, double tz,
                         double tvx, double tvy, double tvz,
                         double tax, double tay, double taz,
                         double nav_gain, double lethal_radius) {
  compute_apn_internal(mx, my, mz, mvx, mvy, mvz,
                       tx, ty, tz, tvx, tvy, tvz,
                       tax, tay, taz, nav_gain, lethal_radius);
}

double compute_blast_damage(double det_x, double det_y, double det_z,
                            double node_x, double node_y, double node_z,
                            double warhead_kg, double armor_kpa) {
  return compute_sadovskii_damage(det_x, det_y, det_z, node_x, node_y, node_z, warhead_kg, armor_kpa);
}

void clear_events() {
  event_count = 0;
}

int get_event_count() {
  return event_count;
}

double* get_obs_ptr() { return obs_buffer; }
double* get_pred_ptr() { return pred_buffer; }
double* get_truth_ptr() { return truth_buffer; }
double* get_node_ptr() { return node_buffer; }
double* get_house_ptr() { return house_buffer; }
double* get_interceptor_ptr() { return interceptor_buffer; }
double* get_event_ptr() { return event_buffer; }
double* get_battery_forecast_ptr() { return battery_forecast_buffer; }
double* get_guidance_ptr() { return guidance_out; }
double* get_particles_ptr() { return particles_buffer; }
double* get_conformal_ptr() { return conformal_buffer; }
double* get_mcts_ptr() { return mcts_buffer; }
double* get_shadow_ptr() { return shadow_buffer; }

} // extern "C"
