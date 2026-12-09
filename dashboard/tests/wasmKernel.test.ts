import { describe, it, expect } from "vitest";
import { loadShieldKernel } from "@/engine/wasmKernel";
import { BattlefieldSimulation } from "@/engine/battlefieldSim";
import { CIVILIAN_HOUSES, getTerrainHeight } from "@/engine/terrain";

describe("BHARAT-SHIELD C++20 Wasm Kernel & Cascade Physics", () => {
  it("produces bit-identical observations across matching PRNG seeds", async () => {
    const kernelA = await loadShieldKernel();
    const kernelB = await loadShieldKernel();

    for (const k of [kernelA, kernelB]) {
      k.initKernel(424242);
      k.spawnTruthTarget(0, -1000, 300, 1200, 35, -5, -40, 0.08, 2.0, 8.0);
      k.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: false,
        laserTargetIdx: -1,
        laserPowerW: 0,
      });
    }

    const obsA = kernelA.readObservations()[0];
    const obsB = kernelB.readObservations()[0];
    expect(obsA.radarRangeM).toBe(obsB.radarRangeM);
    expect(obsA.snrDb).toBe(obsB.snrDb);
    expect(obsA.radarAzRad).toBe(obsB.radarAzRad);
  });

  it("enforces Ground-Truth Firewall: hides radar obs when offline while truth moves", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(1001);
    kernel.spawnTruthTarget(0, -1500, 300, 5000, 40, 0, -50, 0.08, 0.0, 8.0);

    kernel.stepSensorsAndTruth({
      dt: 0.5,
      radarOnline: false,
      esmOnline: true,
      jammerActive: false,
      jammerPowerW: 0,
      laserActive: false,
      laserTargetIdx: -1,
      laserPowerW: 0,
    });

    const obs = kernel.readObservations();
    // Outside EO/IR range (4.5 km), RF silent, radar offline -> zero detection
    expect(obs.filter((o) => o.detMask > 0)).toHaveLength(0);

    const truth = kernel.readGroundTruthBda()[0];
    expect(truth.pos.x).toBeCloseTo(-1480, 1);
    expect(truth.pos.z).toBeCloseTo(4975, 1);
  });

  it("pilots a hostile truth target within flight limits and resumes its scenario route", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(5001);
    kernel.spawnTruthTargetEx(
      0,
      3000,
      700,
      2500,
      0,
      0,
      -50,
      0.08,
      2,
      8,
      0,
      0
    );
    kernel.spawnTruthTargetEx(
      1,
      3000,
      700,
      2500,
      0,
      0,
      -50,
      0.08,
      2,
      0,
      -1,
      2
    );

    kernel.stepSensorsAndTruth({
      dt: 0.05,
      radarOnline: true,
      esmOnline: true,
      jammerActive: false,
      jammerPowerW: 0,
      laserActive: false,
      laserTargetIdx: -1,
      laserPowerW: 0,
    });

    const initial = kernel.readGroundTruthBda()[0];
    const initialSpeed = Math.hypot(
      initial.vel.x,
      initial.vel.y,
      initial.vel.z
    );

    expect(kernel.startPiloting(0)).toBe(true);
    expect(kernel.startPiloting(1)).toBe(false);
    kernel.setPilotInput({ throttle: 100, turn: 1, climb: 1 });
    for (let i = 0; i < 20; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.05,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: false,
        laserTargetIdx: -1,
        laserPowerW: 0,
      });
    }

    const controlled = kernel.readGroundTruthBda()[0];
    expect(controlled.pos.y).toBeGreaterThan(initial.pos.y);
    expect(controlled.vel.x).toBeGreaterThan(0);
    expect(
      Math.hypot(controlled.vel.x, controlled.vel.y, controlled.vel.z)
    ).toBeLessThanOrEqual(initialSpeed * 1.6 + 0.1);

    kernel.setPilotInput({ throttle: -100, turn: 0, climb: 0 });
    for (let i = 0; i < 100; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.05,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: false,
        laserTargetIdx: -1,
        laserPowerW: 0,
      });
    }
    const slowed = kernel.readGroundTruthBda()[0];
    expect(Math.hypot(slowed.vel.x, slowed.vel.z)).toBeGreaterThanOrEqual(11.9);

    const node = kernel.readNodeStates().RADAR_XTAR3D.pos;
    const distanceBeforeAutopilot = Math.hypot(
      slowed.pos.x - node.x,
      slowed.pos.y - node.y,
      slowed.pos.z - node.z
    );
    kernel.stopPiloting();
    expect(kernel.getPilotedTargetId()).toBeNull();
    for (let i = 0; i < 200; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.05,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: false,
        laserTargetIdx: -1,
        laserPowerW: 0,
      });
    }
    const resumed = kernel.readGroundTruthBda()[0];
    const distanceAfterAutopilot = Math.hypot(
      resumed.pos.x - node.x,
      resumed.pos.y - node.y,
      resumed.pos.z - node.z
    );
    expect(distanceAfterAutopilot).toBeLessThan(distanceBeforeAutopilot - 50);
  });

  it("gates out radar detections below 13 dB SNR at long range", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(777);
    // Very tiny RCS at 24 km -> SNR well below 13 dB
    kernel.spawnTruthTarget(0, 24000, 800, 0, -30, 0, 0, 0.005, 0, 5);
    kernel.stepSensorsAndTruth({
      dt: 0.1,
      radarOnline: true,
      esmOnline: false,
      jammerActive: false,
      jammerPowerW: 0,
      laserActive: false,
      laserTargetIdx: -1,
      laserPowerW: 0,
    });

    const obs = kernel.readObservations()[0];
    expect(obs.radarDet).toBe(false);
    expect(obs.snrDb).toBeLessThan(13);
  });

  it("executes EW J/S burn-through on RF drones while dark fiber-optic drones stay immune", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(9001);
    // Target 0: RF emitting 1.5 W inside 1 km of NODE-03 (-90, 0, -160)
    kernel.spawnTruthTarget(0, 200, 200, 200, -10, 0, -10, 0.08, 1.5, 6.0);
    // Target 1: Dark fiber-optic drone (0 W)
    kernel.spawnTruthTarget(1, 250, 200, 250, -10, 0, -10, 0.08, 0.0, 6.0);

    for (let i = 0; i < 20; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: true,
        jammerPowerW: 320.0,
        laserActive: false,
        laserTargetIdx: -1,
        laserPowerW: 0,
      });
    }

    const truth = kernel.readGroundTruthBda();
    expect(truth.find((t) => t.idx === 0)!.status).toBe(1); // JAMMED_FAILSAFE
    expect(truth.find((t) => t.idx === 1)!.status).toBe(0); // Immune!
  });

  it("achieves 30 kW HEL thermal kill inside 3,000 m and blocks lethality outside 3,000 m", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(3030);
    // Target 0: 900 m from NODE-02 (110, 0, 90)
    kernel.spawnTruthTarget(0, 1010, 150, 90, 0, 0, 0, 0.08, 0, 6);
    // Target 1: 3,800 m away (> 3,000 m HEL range)
    kernel.spawnTruthTarget(1, 3910, 150, 90, 0, 0, 0, 0.08, 0, 6);

    for (let i = 0; i < 25; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: true,
        laserTargetIdx: 0,
        laserPowerW: 30000.0,
      });
    }

    for (let i = 0; i < 25; i++) {
      kernel.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: true,
        laserTargetIdx: 1,
        laserPowerW: 30000.0,
      });
    }

    const truth = kernel.readGroundTruthBda();
    expect(truth.find((t) => t.idx === 0)!.status).toBe(2); // Thermal kill
    expect(truth.find((t) => t.idx === 1)!.status).toBe(0); // Out of 3 km HEL envelope
  });

  it("computes valid 3D APN guidance commands and proximity Pk", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(55);
    const apn = kernel.computeApnCommand(
      { x: 210, y: 50, z: -140 },
      { x: -100, y: 50, z: 180 },
      { x: -50, y: 200, z: 300 },
      { x: 20, y: -10, z: -30 },
      { x: 0, y: -2, z: 0 },
      4.0,
      12.0
    );
    expect(apn.closingVel).toBeGreaterThan(100);
    expect(Math.hypot(apn.ax, apn.ay, apn.az)).toBeGreaterThan(0);
    expect(apn.pkEstimate).toBeGreaterThanOrEqual(0);
    expect(apn.pkEstimate).toBeLessThanOrEqual(0.94);
  });

  it("computes Sadovskii blast damage scaling by distance and node armor", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(12);
    const closeSoftDmg = kernel.computeBlastDamage(
      { x: -180, y: 2, z: 125 },
      { x: -180, y: 0, z: 120 },
      8.5,
      45
    );
    const distantHardDmg = kernel.computeBlastDamage(
      { x: -180, y: 2, z: 125 },
      { x: 0, y: 0, z: 0 },
      8.5,
      160
    );
    expect(closeSoftDmg).toBeGreaterThan(100);
    expect(distantHardDmg).toBeLessThan(0.1);
  });

  it("simulates SEAD cascade failure: unintercepted SEAD strike destroys NODE-01 and forces COASTING", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    // Spawn a fast SEAD drone 250 m from Section 2.1 NODE-01 (0, 8.5, 0) with no RF so radar loss causes coasting
    kernel.initKernel(99);
    kernel.spawnTruthTargetEx(0, 0, 58.5, 250, 0, -10, -50, 0.08, 0.0, 9.0, 0, 0);

    // Step 1 second -> track confirmed via radar
    for (let i = 0; i < 10; i++) sim.step(0.1);
    expect(sim.getNodes().RADAR_XTAR3D.hp).toBe(100);

    // Step another 5 seconds -> drone impacts NODE-01 and destroys it via Sadovskii blast
    for (let i = 0; i < 50; i++) sim.step(0.1);
    expect(sim.getNodes().RADAR_XTAR3D.hp).toBe(0);
    expect(sim.getNodes().RADAR_XTAR3D.status).toBe("DESTROYED");
    expect(sim.getEngagementLog().some((e) => e.message.includes("NODE DESTROYED"))).toBe(true);
  });

  it("runs Scenario 2 (BLINDED_RADAR) with NODE-01 offline and tracks via ESM RF / EO-IR", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    sim.loadScenario("BLINDED_RADAR");

    expect(sim.getNodes().RADAR_XTAR3D.hp).toBe(0);
    for (let i = 0; i < 15; i++) sim.step(0.05);

    const tracks = sim.getTracks();
    expect(tracks.length).toBeGreaterThan(0);
    expect(tracks.every((t) => !t.radarDetected)).toBe(true);
    expect(tracks.some((t) => t.rfDetected || t.eoirDetected)).toBe(true);
  });

  it("runs Scenario 3 (DARK_SWARM) and escalates RF-silent drones past EW Jammer", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    sim.loadScenario("DARK_SWARM");

    for (let i = 0; i < 10; i++) sim.step(0.05);
    const trk = sim.getTracks()[0];
    expect(trk.rfDetected).toBe(false);

    const ewResult = sim.engageTrack(trk.id, "SOFT_KILL_EW_JAM", true);
    expect(ewResult.authorized).toBe(false);
    expect(ewResult.reason).toContain("RF-silent");
  });

  it("launches VLS SkyKnight interceptor using EKF estimates and decrements launcher ammo", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    for (let i = 0; i < 6; i++) sim.step(0.05);

    const targetTrack = sim.getTracks().find((t) => !t.opticalBirdHint && t.confirmedHits >= 3)!;
    const beforeAmmo = sim.getNodes().VLS_SKYKNIGHT.ammo;
    const res = sim.engageTrack(targetTrack.id, "HARD_KILL_VLS_MISSILE", true);
    expect(res.authorized).toBe(true);
    expect(sim.getNodes().VLS_SKYKNIGHT.ammo).toBe(beforeAmmo - 1);
    expect(sim.getInterceptors().length).toBe(1);

    for (let i = 0; i < 380; i++) sim.step(0.05);
    expect(sim.getEngagementLog().some((e) => e.message.includes("VLS SKYKNIGHT"))).toBe(true);
  });

  it("fires 35 mm AHEAD CIWS burst within 4 km, consuming 12 rounds and emitting burst event", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    kernel.initKernel(404);
    kernel.spawnTruthTargetEx(0, 40, 180, 1200, 0, -5, -45, 0.08, 0, 7.0, 4, 0);

    for (let i = 0; i < 6; i++) sim.step(0.05);
    const beforeAmmo = sim.getNodes().CIWS_35MM_GUN.ammo;
    const res = sim.engageTrack(0, "HARD_KILL_35MM_CIWS", true);

    expect(res.authorized).toBe(true);
    expect(sim.getNodes().CIWS_35MM_GUN.ammo).toBe(beforeAmmo - 12);
    expect(sim.getVisualEffects().some((fx) => fx.kind === "CIWS_AIRBURST")).toBe(true);
  });

  it("autonomously shoots down hostile radar-detected tracks without human approval while sparing avian decoys", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: true });

    // Step 12 seconds (~240 ticks @ 0.05s) with zero manual engageTrack() calls
    for (let i = 0; i < 240; i++) sim.step(0.05);

    const bda = sim.getBdaMetrics();
    expect(bda.threatsNeutralized).toBe(bda.totalHostiles);
    expect(bda.nodesDestroyed).toBe(0);

    // Confirm avian decoy (idx 3) was spared
    const birdTruth = sim.getTruthBda().find((t) => t.idx === 3);
    expect(birdTruth?.status).toBe(0);
  });

  it("matches C++ and TypeScript terrain heightfield millimeter-for-millimeter", async () => {
    const kernel = await loadShieldKernel();
    kernel.initKernel(1);
    for (const [x, z] of [
      [0, 0],
      [-180, 120],
      [420, -310],
      [620, 580],
    ]) {
      expect(kernel.getTerrainHeight(x, z)).toBeCloseTo(getTerrainHeight(x, z), 6);
    }
  });

  it("populates 9-state Singer pred_buffer and counterfactual battery_forecast_buffer", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    for (let i = 0; i < 8; i++) sim.step(0.05);

    const preds = kernel.readPredictions();
    expect(preds.length).toBeGreaterThan(0);
    expect(preds[0].posSigmaM).toBeGreaterThan(0);
    expect(preds[0].uncertaintyRadius15sM).toBeGreaterThan(preds[0].posSigmaM);
    expect(preds[0].predictedInterceptPk).toBeGreaterThan(0);

    const forecast = sim.getBatteryForecast();
    expect(forecast.unmitigatedCoverageLossPct).toBeGreaterThanOrEqual(0);
    expect(forecast.recommendedEngageWindowS[1]).toBeGreaterThan(0);
  });

  it("detects civilian house collateral backstop for NODE-05 CIWS and enforces ROE lock", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel);
    kernel.initKernel(404);
    const house = CIVILIAN_HOUSES[4]; // Radial Section 2.1 HOUSE-04
    const ciwsPos = sim.getNodes().CIWS_35MM_GUN.pos;
    // Place target 55% along the 3D ray from NODE-05 CIWS through HOUSE-04 center
    const tx = ciwsPos.x + (house.x - ciwsPos.x) * 0.55;
    const tz = ciwsPos.z + (house.z - ciwsPos.z) * 0.55;
    const ty = ciwsPos.y + (house.y + 4.0 - ciwsPos.y) * 0.55;
    kernel.spawnTruthTargetEx(0, tx, ty, tz, 0, 0, -1, 0.25, 2.0, 5, 4, 0);
    for (let i = 0; i < 5; i++) sim.step(0.05);

    const houseHit = kernel.checkCiwsBackstop({ x: tx, y: ty, z: tz });
    expect(houseHit).toBe(4);
    const beforeAmmo = sim.getNodes().CIWS_35MM_GUN.ammo;
    const roe = sim.engageTrack(0, "HARD_KILL_35MM_CIWS", true);
    expect(roe.authorized).toBe(false);
    expect(roe.reason).toContain("HOUSE-04");
    expect(sim.getNodes().CIWS_35MM_GUN.ammo).toBe(beforeAmmo);
  });

  it("models NIGHT LWIR laser atmospheric extinction lengthening HEL thermal kill dwell", async () => {
    const kernelDay = await loadShieldKernel();
    kernelDay.initKernel(3030);
    kernelDay.setEnvironment(0, 0.0); // DAY, clear
    kernelDay.spawnTruthTarget(0, 1900, 300, 90, 0, 0, 0, 0.08, 0, 6);

    const kernelNight = await loadShieldKernel();
    kernelNight.initKernel(3030);
    kernelNight.setEnvironment(2, 0.9); // NIGHT, dense fog
    kernelNight.spawnTruthTarget(0, 1900, 300, 90, 0, 0, 0, 0.08, 0, 6);

    for (let i = 0; i < 15; i++) {
      kernelDay.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: true,
        laserTargetIdx: 0,
        laserPowerW: 30000,
      });
      kernelNight.stepSensorsAndTruth({
        dt: 0.1,
        radarOnline: true,
        esmOnline: true,
        jammerActive: false,
        jammerPowerW: 0,
        laserActive: true,
        laserTargetIdx: 0,
        laserPowerW: 30000,
      });
    }

    const dayObs = kernelDay.readObservations()[0];
    const nightObs = kernelNight.readObservations()[0];
    expect(nightObs.laserEnergyNorm).toBeGreaterThan(0);
    expect(dayObs.laserEnergyNorm).toBeGreaterThan(nightObs.laserEnergyNorm);
  });

  it("prioritizes 35mm AHEAD CIWS for DARK_SWARM close targets (< 2.2km) and advances waves", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: true });
    sim.loadScenario("DARK_SWARM", 1);

    for (let i = 0; i < 30; i++) sim.step(0.05);
    expect(sim.getNodes().CIWS_35MM_GUN.ammo).toBeLessThan(240);

    sim.advanceNextWave();
    expect(sim.getWaveNumber()).toBe(2);
    expect(sim.getNodes().CIWS_35MM_GUN.ammo).toBe(240);
  });

  it("runs 2,048-particle SIR filter with systematic resampling and ridge multipath ghosts", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    sim.loadScenario("SEAD_RAID", 1);
    for (let i = 0; i < 12; i++) sim.step(0.05);

    const clouds = kernel.readParticles();
    expect(clouds.length).toBeGreaterThan(0);
    const first = clouds[0];
    expect(first.points.length).toBe(256 * 4);
    expect(first.nEff).toBeGreaterThan(1);
    expect(first.nEff).toBeLessThanOrEqual(2048);
    expect(first.particleSigmaM).toBeGreaterThan(0);
  });

  it("maintains Online Adaptive Conformal (CPTC/ACI) 90% coverage and horizon ordering", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    sim.loadScenario("SEAD_RAID", 1);
    for (let i = 0; i < 24; i++) sim.step(0.05);

    const conf = kernel.readConformal();
    expect(conf.targetCoverage).toBeCloseTo(0.9, 4);
    expect(conf.liveEmpiricalCoverage).toBeGreaterThanOrEqual(0.7);
    expect(conf.liveEmpiricalCoverage).toBeLessThanOrEqual(1.0);
    const trkConf = conf.perTrack[0];
    expect(trkConf).toBeDefined();
    expect(trkConf.q5sM).toBeLessThan(trkConf.q15sM);
  });

  it("infers Bayesian Goal Posterior P(g|x), runs 1,500-rollout MCTS, and blocks BLUE_ON_BLUE_VETO on FRIENDLY_IFF", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: true });
    sim.loadScenario("SEAD_RAID", 1);
    sim.injectCivilIffTracks([
      {
        icao24: "8014A2",
        callsign: "AIC652",
        x: 2400,
        y: 2600,
        z: 1800,
        vx: -160,
        vz: -40,
        altitudeM: 2600,
        speedMps: 165,
      },
    ]);

    for (let i = 0; i < 10; i++) sim.step(0.05);

    const mcts = sim.getMctsPlan();
    expect(mcts.rolloutsExecuted).toBe(1500);
    const t0Plan = mcts.perTrack[0];
    expect(t0Plan).toBeDefined();
    const probSum = t0Plan.bayesianGoalProbs.reduce((a, b) => a + b, 0);
    expect(probSum).toBeCloseTo(1.0, 2);

    // Civil IFF aircraft at slot 12 must NEVER be fired upon
    const civilTrack = sim.getTracks().find((t) => t.iffConfirmed);
    expect(civilTrack).toBeDefined();
    const roe = sim.engageTrack(civilTrack!.id, "HARD_KILL_VLS_MISSILE", true);
    expect(roe.authorized).toBe(false);
    expect(roe.reason).toContain("BLUE_ON_BLUE_VETO");
    expect(mcts.perTrack[civilTrack!.id]?.bestAction).toBe("TRACK_AND_MONITOR");
  });

  it("executes non-destructive Shadow What-If simulation via runShadowWhatIf without mutating live HP", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    sim.loadScenario("SEAD_RAID", 1);
    for (let i = 0; i < 8; i++) sim.step(0.05);

    const beforeRadarHp = sim.getNodes().RADAR_XTAR3D.hp;
    const shadow = sim.runShadowWhatIf({
      scenarioPrompt: "What if NODE-01 destroyed and fog 85%",
      disabledNodes: ["RADAR_XTAR3D"],
      fogOverride: 0.85,
      windSpeedOverrideMps: 12,
      vlsAmmoOverride: 4,
      roeHouseWeight: 1.0,
      rationale: "Stress test",
      aiSource: "deterministic-fallback",
    });

    expect(shadow.active).toBe(true);
    expect(shadow.fogApplied).toBeCloseTo(0.85, 2);
    expect(shadow.vlsAmmoApplied).toBe(4);
    expect(shadow.disabledMask & 1).toBe(1);
    expect(sim.getNodes().RADAR_XTAR3D.hp).toBe(beforeRadarHp);
  });

  it("simulates 4th Passive Acoustic Mesh (480m, 343 m/s lag) and Optical Dazzle <= 1,800m", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    kernel.initKernel(9001);
    // Spawn RF-silent quadcopter at 343m range -> acoustic lag ~ 1.0s
    kernel.spawnTruthTargetEx(0, 343, 85, 0, -25, -2, 0, 0.05, 0.0, 6.0, 0, 0);
    // Step 1.4 seconds so speed-of-sound wavefront crosses FOB acoustic array
    for (let i = 0; i < 14; i++) sim.step(0.1);

    const obs = kernel.readObservations()[0];
    expect(obs.acousticDet).toBe(true);
    expect(obs.acousticHz).toBeGreaterThan(90);
    expect(obs.acousticDelayS).toBeGreaterThan(0.5);
    expect(obs.acousticDelayS).toBeLessThan(1.5);

    // Fire Tier-2B Optical Dazzle at < 1,800m
    const dazzleRes = sim.engageTrack(0, "OPTICAL_DAZZLE", true);
    expect(dazzleRes.authorized).toBe(true);
    sim.step(0.05);
    expect(kernel.readObservations()[0].dazzled).toBe(true);

    // Target > 1,800m confirmed with 4 steps must be refused Optical Dazzle envelope
    kernel.spawnTruthTargetEx(1, 2400, 350, 0, -30, 0, 0, 0.08, 2.0, 6.0, 0, 0);
    for (let i = 0; i < 4; i++) sim.step(0.05);
    const farDazzle = sim.engageTrack(1, "OPTICAL_DAZZLE", true);
    expect(farDazzle.authorized).toBe(false);
    expect(farDazzle.reason).toContain("1,800 m");
  });

  it("ingests DroneRF spherical polar CSV frames and tags avian biological returns", async () => {
    const kernel = await loadShieldKernel();
    const sim = new BattlefieldSimulation(kernel, { autoEngage: false });
    sim.ingestDroneRfPolarRows(
      [
        { timestamp: 0.05, trackId: 0, rangeM: 2150, azRad: 2.11, elRad: 0.16, snrDb: 24.2, rfPowerW: 2.4, acousticHz: 132 },
        { timestamp: 0.2, trackId: 1, rangeM: 890, azRad: 0.78, elRad: 0.21, snrDb: 11.2, rfPowerW: 0.0, acousticHz: 0 },
      ],
      "dronerf_sample_raid.csv"
    );
    const tracks = sim.getTracks();
    expect(tracks.length).toBeGreaterThanOrEqual(2);
    expect(tracks.some((t) => t.opticalBirdHint)).toBe(true);
  });
});
