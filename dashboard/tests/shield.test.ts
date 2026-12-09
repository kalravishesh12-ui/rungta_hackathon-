import { describe, it, expect } from "vitest";
import { generateCotXml, generateGeoJson, localToWgs84 } from "@/engine/cotExporter";
import { PredictiveEkfTracker, SENSOR_ORIGINS } from "@/engine/ekfPredictor";
import {
  buildDeterministicC2Brief,
  buildDeterministicTriageBrief,
  classifyEdgeDoctrine,
} from "@/engine/fallbackPredictor";
import { LinUcbBanditPolicy } from "@/engine/rlPolicy";
import { CIVILIAN_HOUSES, getTerrainHeight, isLosOccludedTs } from "@/engine/terrain";
import {
  checkRoeAuthorization,
  computeDatalinkLatencyMs,
  computeLeadInterceptPoint,
  computePredictedPk,
  createDefaultBatteryNodes,
  evaluateTrackThreatAcrossNodes,
  predictClosestApproach,
  recommendOptimalEffector,
} from "@/engine/tewaPolicy";

describe("BHARAT-SHIELD Predictive Tracker, TEWA & ROE", () => {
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
      { x: -180, y: 120, z: 1120 },
      { x: 0, y: -12, z: -100 },
      { x: -180, y: 0, z: 120 }
    );
    expect(cpa.tCpaSeconds).toBeCloseTo(10.0, 0);
    expect(cpa.dCpaMeters).toBeLessThan(15);
  });

  it("reroutes effector recommendation from EW Jammer to 30 kW Laser for RF-silent dark drones", () => {
    const baseNodes = createDefaultBatteryNodes();
    const action = recommendOptimalEffector({
      rangeM: 2200,
      rfDetected: false,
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

  it("enforces ROE locks on tentative tracks (<3 hits), destroyed nodes, and winchester ammo", () => {
    expect(
      checkRoeAuthorization({
        operatorApproved: true,
        confirmedHits: 2,
        isBiologicalBird: false,
        effectorNodeHp: 100,
        ammoRemaining: 10,
      }).reason
    ).toContain("ROE_LOCK");

    expect(
      checkRoeAuthorization({
        operatorApproved: true,
        confirmedHits: 5,
        isBiologicalBird: false,
        effectorNodeHp: 0,
        ammoRemaining: 10,
      }).reason
    ).toContain("NODE_OFFLINE");

    expect(
      checkRoeAuthorization({
        operatorApproved: true,
        confirmedHits: 5,
        isBiologicalBird: false,
        effectorNodeHp: 100,
        ammoRemaining: 0,
      }).reason
    ).toContain("WINCHESTER");
  });

  it("converges 6-state matrix EKF position and velocity from multi-step spherical radar measurements", () => {
    const tracker = new PredictiveEkfTracker();
    const origin = SENSOR_ORIGINS.RADAR_XTAR3D;
    let tx = 1400;
    let ty = 320;
    let tz = 900;
    const vx = -45;
    const vy = -6;
    const vz = -25;

    for (let step = 0; step < 30; step++) {
      tx += vx * 0.1;
      ty += vy * 0.1;
      tz += vz * 0.1;
      const dx = tx - origin.x;
      const dy = ty - origin.y;
      const dz = tz - origin.z;
      const r = Math.hypot(dx, dy, dz);
      const az = Math.atan2(dz, dx);
      const el = Math.asin(dy / r);
      const vr = -(dx * vx + dy * vy + dz * vz) / r;

      tracker.updateMultiSensor({
        targetIndex: 1,
        dt: 0.1,
        radar: {
          sensorNodeId: "RADAR_XTAR3D",
          sensorOrigin: origin,
          rangeM: r,
          azimuthRad: az,
          elevationRad: el,
          radialVelMps: vr,
          snrDb: 22,
        },
      });
    }

    const trk = tracker.getTrack(1)!;
    expect(trk.status).toBe("CONFIRMED");
    expect(Math.hypot(trk.pos.x - tx, trk.pos.y - ty, trk.pos.z - tz)).toBeLessThan(20);
    expect(Math.hypot(trk.vel.x - vx, trk.vel.y - vy, trk.vel.z - vz)).toBeLessThan(10);
  });

  it("rejects extreme measurement spikes via Mahalanobis innovation gating", () => {
    const tracker = new PredictiveEkfTracker();
    const origin = { x: 0, y: 0, z: 0 };

    for (let i = 0; i < 6; i++) {
      tracker.updateMultiSensor({
        targetIndex: 2,
        dt: 0.1,
        radar: {
          sensorNodeId: "RADAR_XTAR3D",
          sensorOrigin: origin,
          rangeM: 2000 - i * 4,
          azimuthRad: 0.3,
          elevationRad: 0.1,
          snrDb: 24,
        },
      });
    }
    const before = { ...tracker.getTrack(2)!.pos };

    // Massive 900m outlier glitch
    tracker.updateMultiSensor({
      targetIndex: 2,
      dt: 0.1,
      radar: {
        sensorNodeId: "RADAR_XTAR3D",
        sensorOrigin: origin,
        rangeM: 2900,
        azimuthRad: 1.4,
        elevationRad: 0.5,
        snrDb: 24,
      },
    });

    const after = tracker.getTrack(2)!;
    expect(after.lastMahalanobisSq).toBeGreaterThan(24);
    expect(Math.hypot(after.pos.x - before.x, after.pos.z - before.z)).toBeLessThan(25);
  });

  it("maintains tighter covariance under 3D Radar / EO-IR LRF than coarse Passive RF DF", () => {
    const radarTracker = new PredictiveEkfTracker();
    const rfTracker = new PredictiveEkfTracker();

    for (let i = 0; i < 10; i++) {
      radarTracker.updateMultiSensor({
        targetIndex: 0,
        dt: 0.1,
        radar: {
          sensorNodeId: "RADAR_XTAR3D",
          sensorOrigin: SENSOR_ORIGINS.RADAR_XTAR3D,
          rangeM: 2000 - i * 4,
          azimuthRad: 0.4,
          elevationRad: 0.12,
          snrDb: 21,
        },
      });
      rfTracker.updateMultiSensor({
        targetIndex: 0,
        dt: 0.1,
        rf: {
          sensorNodeId: "ESM_RF_JAMMER",
          sensorOrigin: SENSOR_ORIGINS.ESM_RF_JAMMER,
          rangeM: 2000 - i * 4,
          azimuthRad: 0.4,
          elevationRad: 0.12,
          snrDb: 10,
        },
      });
    }

    expect(radarTracker.getTrack(0)!.uncertaintyRadiusM).toBeLessThan(
      rfTracker.getTrack(0)!.uncertaintyRadiusM
    );
  });

  it("forecasts 12-second trajectory clamped to y >= 0", () => {
    const tracker = new PredictiveEkfTracker();
    const path = tracker.forecastTrajectory(
      { x: 100, y: 30, z: 100 },
      { x: -10, y: -10, z: -10 },
      12,
      1.0
    );
    expect(path).toHaveLength(12);
    expect(path[0].y).toBe(20);
    expect(path[5].y).toBe(0);
    expect(path[11].y).toBe(0);
  });

  it("identifies primary threatened node in node-aware TEWA cascade scoring", () => {
    const nodes = createDefaultBatteryNodes();
    const tracker = new PredictiveEkfTracker();
    tracker.updateFromObservation({
      targetIndex: 0,
      detected: true,
      rangeM: 1200,
      azimuthRad: 0,
      elevationRad: 0.2,
      snrDb: 22,
      rfDetected: true,
      dt: 0.1,
    });
    const trk = tracker.getTrack(0)!;
    // Direct track vector straight toward Section 2.1 NODE-01 (0, 8.5, 0)
    trk.pos = { x: 0, y: 108.5, z: 500 };
    trk.vel = { x: 0, y: -10, z: -50 };

    const tewa = evaluateTrackThreatAcrossNodes(trk, nodes);
    expect(tewa.primaryThreatenedNode).toBe("RADAR_XTAR3D");
    expect(tewa.tCpaSeconds).toBeCloseTo(10.0, 0);
    expect(tewa.dCpaMeters).toBeLessThan(5);
  });

  it("escalates effector selection cleanly as nodes are destroyed or out of range", () => {
    const nodes = createDefaultBatteryNodes();
    // 1) RF-detected at 5km -> EW jam
    expect(
      recommendOptimalEffector({ rangeM: 5000, rfDetected: true, speedMps: 40, nodes })
    ).toBe("SOFT_KILL_EW_JAM");

    // 2) Destroy Jammer -> VLS at 5km
    nodes.ESM_RF_JAMMER.hp = 0;
    expect(
      recommendOptimalEffector({ rangeM: 5000, rfDetected: true, speedMps: 40, nodes })
    ).toBe("HARD_KILL_VLS_MISSILE");

    // 3) Expend VLS ammo -> 35mm CIWS inside 4km
    nodes.VLS_SKYKNIGHT.ammo = 0;
    nodes.EOIR_HEL_MSU.hp = 0;
    expect(
      recommendOptimalEffector({ rangeM: 3200, rfDetected: false, speedMps: 40, nodes })
    ).toBe("HARD_KILL_35MM_CIWS");

    // 4) Beyond all remaining ranges -> TRACK_AND_MONITOR
    expect(
      recommendOptimalEffector({ rangeM: 9000, rfDetected: false, speedMps: 40, nodes })
    ).toBe("TRACK_AND_MONITOR");
  });

  it("computes pre-launch Pk = 0 when node is offline or ammo is zero", () => {
    const nodes = createDefaultBatteryNodes();
    nodes.VLS_SKYKNIGHT.hp = 0;
    expect(
      computePredictedPk({
        effector: "HARD_KILL_VLS_MISSILE",
        trackPos: { x: 1500, y: 200, z: 1500 },
        speedMps: 50,
        uncertaintyRadiusM: 12,
        rfDetected: true,
        nodes,
      })
    ).toBe(0);

    expect(
      computePredictedPk({
        effector: "DIRECTED_ENERGY_HEL",
        trackPos: { x: 110 + 1200, y: 150, z: 90 },
        speedMps: 35,
        uncertaintyRadiusM: 10,
        rfDetected: false,
        nodes,
      })
    ).toBeGreaterThan(0.5);
  });

  it("solves ballistic lead point ahead of moving target for 35 mm AHEAD CIWS", () => {
    const shooter = { x: 40, y: 0, z: 190 };
    const trackPos = { x: 40, y: 200, z: 1240 }; // ~1050 m away -> ~1s TOF
    const trackVel = { x: 60, y: 0, z: 0 };
    const aim = computeLeadInterceptPoint(trackPos, trackVel, shooter, 1050);
    expect(aim.x).toBeGreaterThan(trackPos.x + 50);
    expect(aim.x).toBeLessThan(trackPos.x + 75);
  });

  it("models NODE-06 datalink latency jump from 20 ms to 450 ms when HP drops below 50%", () => {
    const nodes = createDefaultBatteryNodes();
    expect(computeDatalinkLatencyMs(nodes.C2_SKYMASTER)).toBe(20);
    nodes.C2_SKYMASTER.hp = 120; // < 50% of 250
    expect(computeDatalinkLatencyMs(nodes.C2_SKYMASTER)).toBe(450);
    nodes.C2_SKYMASTER.hp = 0;
    expect(computeDatalinkLatencyMs(nodes.C2_SKYMASTER)).toBe(9999);
  });

  it("enforces flat central FOB plateau (r < 185m) and rising hills beyond 185m", () => {
    expect(getTerrainHeight(0, 0)).toBe(0);
    expect(getTerrainHeight(120, -100)).toBe(0);
    expect(getTerrainHeight(600, 600)).toBeGreaterThan(15);
    expect(CIVILIAN_HOUSES).toHaveLength(14);
  });

  it("detects terrain ridge LOS occlusion via 24-step ray-march", () => {
    expect(isLosOccludedTs({ x: 0, y: 12, z: 0 }, { x: 100, y: 80, z: 100 })).toBe(false);
    // Low-altitude ray passing underground/through perimeter hill
    expect(isLosOccludedTs({ x: -180, y: 9, z: 120 }, { x: 900, y: 2, z: 900 })).toBe(true);
  });

  it("locks out 35mm CIWS via ROE when a civilian house sits in the backstop cone", () => {
    const roe = checkRoeAuthorization({
      operatorApproved: true,
      confirmedHits: 5,
      isBiologicalBird: false,
      effectorNodeHp: 180,
      ammoRemaining: 240,
      collateralHouseId: 4,
    });
    expect(roe.authorized).toBe(false);
    expect(roe.reason).toContain("HOUSE-04");
  });

  it("enforces LinUCB GUARDIAN ROE safety shield, updates online rewards & computes INR CER", () => {
    const rl = new LinUcbBanditPolicy();
    const birdDecision = rl.selectAction({
      rangeM: 900,
      closingSpeedMps: 12,
      rfDetected: false,
      maskEtaS: 10,
      maneuverProb: 0.1,
      humidityExtinction: 0.1,
      vlsAmmoFrac: 1,
      houseCollateralRisk: false,
      isFriendlyIff: false,
      isBiologicalBird: true,
    });
    expect(birdDecision.action).toBe("TRACK_AND_MONITOR");
    expect(birdDecision.roeBlocked).toContain("HARD_KILL_VLS_MISSILE");

    const swarmCtx = {
      rangeM: 1400,
      closingSpeedMps: 42,
      rfDetected: false,
      maskEtaS: 6,
      maneuverProb: 0.3,
      humidityExtinction: 0.12,
      vlsAmmoFrac: 1,
      houseCollateralRisk: true,
      isFriendlyIff: false,
      isBiologicalBird: false,
    };
    const armedDecision = rl.selectAction(swarmCtx);
    expect(armedDecision.roeBlocked).toContain("HARD_KILL_35MM_CIWS");

    rl.recordOutcome("OPTICAL_DAZZLE", swarmCtx, true, 3500000);
    const stats = rl.getStats();
    expect(stats.killsRecorded).toBe(1);
    expect(stats.totalDefenseSpendInr).toBe(80);
    expect(stats.costExchangeRatio).toBeGreaterThan(1000);
    expect(stats.costPerKillSparkline.length).toBe(1);
  });

  it("exports valid MIL-STD-2525 CoT XML & GeoJSON centered on Raipur/Bhilai WGS84 datum", () => {
    const tracker = new PredictiveEkfTracker();
    tracker.updateFromObservation({
      targetIndex: 0,
      detected: true,
      rangeM: 1200,
      azimuthRad: 0.5,
      elevationRad: 0.2,
      snrDb: 22,
      rfDetected: true,
      dt: 0.1,
    });
    const tracks = tracker.getTracks();
    const nodes = createDefaultBatteryNodes();
    const xml = generateCotXml(tracks, nodes);
    expect(xml).toContain('version="2.0"');
    expect(xml).toContain('uid="BHARAT-TRK-1"');
    expect(xml).toContain('type="a-h-A-M-F-Q"');

    const geo = generateGeoJson(tracks, nodes);
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.features.length).toBeGreaterThanOrEqual(7);

    const wgs = localToWgs84({ x: 0, y: 10, z: 0 });
    expect(wgs.lat).toBeCloseTo(21.2514, 4);
    expect(wgs.lon).toBeCloseTo(81.6296, 4);
  });

  it("generates zero-latency deterministic C2 briefs & doctrine in Comms-Denied Edge-Only mode", () => {
    const triage = buildDeterministicTriageBrief({
      seq: 1,
      trackId: 0,
      rangeM: 1100,
      speedMps: 52,
      cpaSeconds: 8,
      cpaDistanceM: 12,
      targetNodeId: "RADAR_XTAR3D",
      rfDetected: true,
      snrDb: 24,
      trackStatus: "CONFIRMED",
      uncertaintyRadiusM: 10,
      opticalBirdHint: false,
    });
    expect(triage.classification).toBe("SEAD_RADAR_HUNTER");
    expect(triage.aiSource).toBe("deterministic-fallback");

    const brief = buildDeterministicC2Brief({
      seq: 1,
      trackId: 0,
      rangeM: 1100,
      speedMps: 52,
      uncertaintyRadiusM: 10,
      trackStatus: "CONFIRMED",
      snrDb: 24,
      rfDetected: true,
      eoirDetected: true,
      opticalBirdHint: false,
      primaryThreatenedNode: "RADAR_XTAR3D",
      predictedBreachSeconds: 8,
      predictedMissDistanceM: 12,
      recommendedEffector: "SOFT_KILL_EW_JAM",
      predictedPk: 0.85,
      nodes: [],
    });
    expect(brief.threatSeverity).toBe("CRITICAL");
    expect(brief.modelUsed).toBe("edge-comms-denied");

    const doc = classifyEdgeDoctrine({
      trackId: 2,
      rangeM: 1500,
      speedMps: 45,
      altitudeM: 220,
      rcsM2: 0.055,
      rfWatts: 0,
      snrDb: 19,
      maneuverProbability: 0.25,
      acousticHz: 155,
      iffTransponder: false,
    });
    expect(doc.doctrine).toBe("DARK_SWARM");
  });
});
