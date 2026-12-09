"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import {
  createViewshedTerrainMaterial,
  OpticalModePostShader,
  type OpticalShaderMode,
} from "./Shaders";
import {
  createMilStdSpriteTexture,
  getAffiliationForTrack,
  type MilStdAffiliation,
} from "./MilStd2525d";
import { getTerrainHeight, CIVILIAN_HOUSES, isLosOccludedTs, type TimeOfDay } from "@/engine/terrain";
import {
  EXPORT_PARTICLES_PER_TRACK,
  MAX_TARGETS,
} from "@/engine/wasmKernel";
import type {
  BatteryCounterfactualForecast,
  BatteryNodeState,
  CameraPovId,
  FusedTrack,
  HoverEntityState,
  LayerVisibilityState,
  MultiSelectItem,
  NodeId,
  ParticleCloudSnapshot,
  PerfTier,
  PipLayoutState,
  SelectedEntity,
  SingleSelectedEntity,
  TacticalArenaSnapshotV51,
  Vec3,
} from "@/types/v51";
import { formatNumberIn, formatTrackLabel } from "@/utils/formatters";

export type { CameraPovId, TacticalArenaSnapshotV51 as TacticalArenaSnapshot };

export interface LayerOpacityState {
  viewshed: number;
  particles: number;
  ghostFutures: number;
}

export interface TacticalArenaProps {
  snapshotRef: React.RefObject<TacticalArenaSnapshotV51 | null>;
  selectedTrack?: FusedTrack | null;
  selectedEntity: SelectedEntity | null;
  selectedTrackId: number | null;
  pilotedTrackId: number | null;
  pilotFlightStatus: { speedMps: number; altitudeM: number } | null;
  selectedNodeId: NodeId;
  layers: LayerVisibilityState;
  layerOpacity: LayerOpacityState;
  futureHorizonSec: number;
  cameraPov: CameraPovId;
  pipLayout: PipLayoutState;
  opticalMode: OpticalShaderMode;
  timeOfDay: TimeOfDay;
  forecast: BatteryCounterfactualForecast;
  nodes: Record<NodeId, BatteryNodeState>;
  activeMctsPreviewBranch: number | null;
  reducedMotion: boolean;
  cameraResetNonce: number;
  flyToTarget: { pos: Vec3; nonce: number } | null;
  perfTier: PerfTier;
  onSelectEntity: (entity: SingleSelectedEntity | null) => void;
  onToggleMultiSelect: (item: MultiSelectItem) => void;
  onMarqueeSelect: (items: MultiSelectItem[]) => void;
  onHoverEntity: (hover: HoverEntityState | null) => void;
  onContextMenuRequest: (payload: {
    screenX: number;
    screenY: number;
    entity: SingleSelectedEntity | null;
    worldPos: Vec3 | null;
  }) => void;
  onWebGlContextLost: (lost: boolean) => void;
  onPerfTierChange: (tier: PerfTier, fps: number) => void;
  onStopPiloting: () => void;
}

const NODE_IDS: NodeId[] = [
  "RADAR_XTAR3D",
  "EOIR_HEL_MSU",
  "ESM_RF_JAMMER",
  "VLS_SKYKNIGHT",
  "CIWS_35MM_GUN",
  "C2_SKYMASTER",
];

const COLORS = {
  cyan: 0x4c90f0,
  crimson: 0xe76a6e,
  amber: 0xec9a3c,
  emerald: 0x32a467,
  slate: 0x334155,
  darkArmor: 0x1c2127,
};

const ENV_THEMES: Record<
  TimeOfDay,
  {
    bg: number;
    fogColor: number;
    fogDensity: number;
    ambientColor: number;
    ambientInt: number;
    sunColor: number;
    sunInt: number;
    sunPos: [number, number, number];
    windowEmissive: number;
  }
> = {
  0: {
    bg: 0x111418,
    fogColor: 0x161e29,
    fogDensity: 0.00014,
    ambientColor: 0xdbeafe,
    ambientInt: 1.2,
    sunColor: 0xfff4e0,
    sunInt: 1.75,
    sunPos: [650, 1100, 480],
    windowEmissive: 0.0,
  },
  1: {
    bg: 0x171422,
    fogColor: 0x221b33,
    fogDensity: 0.0002,
    ambientColor: 0xfde68a,
    ambientInt: 0.85,
    sunColor: 0xfb923c,
    sunInt: 1.3,
    sunPos: [-900, 260, -450],
    windowEmissive: 0.9,
  },
  2: {
    bg: 0x0b0e13,
    fogColor: 0x0b0e13,
    fogDensity: 0.00024,
    ambientColor: 0x64748b,
    ambientInt: 0.55,
    sunColor: 0x93c5fd,
    sunInt: 0.9,
    sunPos: [300, 850, -500],
    windowEmissive: 1.5,
  },
};

interface NodeRig {
  group: THREE.Group;
  radarSpinner?: THREE.Group;
  radarWedge?: THREE.Mesh;
  helGimbal?: THREE.Group;
  esmMast?: THREE.Group;
  vlsCells?: THREE.Mesh[];
  ciwsTurret?: THREE.Group;
  ciwsBarrels?: THREE.Group;
  smokePoints?: THREE.Points;
  breachRing: THREE.Mesh;
  selHalo: THREE.Mesh;
}

interface TrackRig {
  group: THREE.Group;
  marker: THREE.Mesh;
  sprite: THREE.Sprite;
  spriteAffil: MilStdAffiliation;
  spriteSelected: boolean;
  uncSphere: THREE.Mesh;
  conformalSphere: THREE.Mesh;
  selHalo: THREE.Mesh;
  groundSelRing: THREE.Mesh;
  groundDropLine: THREE.Line;
  historyLineSolid: THREE.Line;
  historyLineCoasting: THREE.Line;
  predLine: THREE.Line;
  predPips: THREE.Mesh[];
  mctsPreviewLine: THREE.Line;
  whatIfGhostLine: THREE.Line;
  redGhostLine: THREE.Line;
  cyanGhostLine: THREE.Line;
  redGhostOrb: THREE.Mesh;
  cyanGhostOrb: THREE.Mesh;
  multipathGhost: THREE.Mesh;
}

function samplePathAtHorizon(origin: Vec3, pts: Vec3[], horizonSec: number): Vec3 {
  if (pts.length === 0 || horizonSec <= 0.1) return origin;
  const clamped = Math.max(0, Math.min(15, horizonSec));
  const segFloat = clamped / 3.0;
  const i0 = Math.floor(segFloat);
  const t = segFloat - i0;
  const p0 = i0 <= 0 ? origin : pts[Math.min(i0 - 1, pts.length - 1)];
  const p1 = pts[Math.min(i0, pts.length - 1)];
  return {
    x: p0.x + (p1.x - p0.x) * t,
    y: p0.y + (p1.y - p0.y) * t,
    z: p0.z + (p1.z - p0.z) * t,
  };
}

function makeLineGeometry(maxPoints: number, withColors = false): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(maxPoints * 3);
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (withColors) {
    const colors = new Float32Array(maxPoints * 3);
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  geom.setDrawRange(0, 0);
  return geom;
}

function createSmokeEmitter(): THREE.Points {
  const count = 24;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3 + 0] = (Math.random() - 0.5) * 14;
    positions[i * 3 + 1] = 6 + (i / count) * 32;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 14;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xec9a3c,
    size: 4.5,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const pts = new THREE.Points(geom, mat);
  pts.visible = false;
  return pts;
}

function createBreachRing(): THREE.Mesh {
  const geom = new THREE.RingGeometry(28, 34, 48);
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: COLORS.crimson,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = 1.4;
  mesh.visible = false;
  return mesh;
}

function buildTerrainMesh(isDay: boolean): {
  group: THREE.Group;
  solid: THREE.Mesh;
  viewshedMat: THREE.ShaderMaterial;
} {
  const terrainGroup = new THREE.Group();
  const size = 2400;
  const segs = 96;
  const geom = new THREE.PlaneGeometry(size, size, segs, segs);
  geom.rotateX(-Math.PI / 2);

  const posAttr = geom.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, getTerrainHeight(x, z));
  }
  geom.computeVertexNormals();

  const viewshedMat = createViewshedTerrainMaterial(isDay);
  const solid = new THREE.Mesh(geom, viewshedMat);
  terrainGroup.add(solid);

  const wire = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color: 0x4c90f0,
      wireframe: true,
      transparent: true,
      opacity: 0.07,
    })
  );
  wire.position.y = 0.35;
  terrainGroup.add(wire);

  return { group: terrainGroup, solid, viewshedMat };
}

function buildNodeRig(nodeId: NodeId, pos: Vec3): NodeRig {
  const group = new THREE.Group();
  const baseGroundY = getTerrainHeight(pos.x, pos.z);
  group.position.set(pos.x, baseGroundY, pos.z);
  group.userData = { nodeId };

  const armorMat = new THREE.MeshStandardMaterial({
    color: COLORS.darkArmor,
    metalness: 0.55,
    roughness: 0.45,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: COLORS.cyan,
    emissive: 0x0c4a6e,
    metalness: 0.35,
    roughness: 0.35,
  });

  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(20, 23, 2, 24),
    new THREE.MeshStandardMaterial({
      color: 0x111418,
      metalness: 0.3,
      roughness: 0.8,
    })
  );
  pad.position.y = 1;
  pad.userData = { nodeId };
  group.add(pad);

  const ringOutline = new THREE.Mesh(
    new THREE.RingGeometry(23, 25, 32),
    new THREE.MeshBasicMaterial({
      color: COLORS.cyan,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
    })
  );
  ringOutline.rotation.x = -Math.PI / 2;
  ringOutline.position.y = 0.6;
  group.add(ringOutline);

  const selHalo = new THREE.Mesh(
    new THREE.RingGeometry(26, 29, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    })
  );
  selHalo.rotation.x = -Math.PI / 2;
  selHalo.position.y = 1.6;
  selHalo.visible = false;
  selHalo.renderOrder = 22;
  group.add(selHalo);

  const smokePoints = createSmokeEmitter();
  group.add(smokePoints);

  const breachRing = createBreachRing();
  group.add(breachRing);

  const rig: NodeRig = { group, smokePoints, breachRing, selHalo };

  if (nodeId === "RADAR_XTAR3D") {
    const trailer = new THREE.Mesh(new THREE.BoxGeometry(18, 6, 12), armorMat);
    trailer.position.y = 5;
    trailer.userData = { nodeId };
    group.add(trailer);

    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(2, 2.6, 14, 12),
      armorMat
    );
    mast.position.y = 14;
    mast.userData = { nodeId };
    group.add(mast);

    const spinner = new THREE.Group();
    spinner.position.y = 22;

    const panel = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 2.5), accentMat);
    panel.userData = { nodeId };
    spinner.add(panel);

    const wedgeGeom = new THREE.ConeGeometry(160, 440, 24, 1, true);
    wedgeGeom.translate(0, -220, 0);
    wedgeGeom.rotateX(Math.PI / 2);
    const wedgeMat = new THREE.MeshBasicMaterial({
      color: COLORS.cyan,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const radarWedge = new THREE.Mesh(wedgeGeom, wedgeMat);
    spinner.add(radarWedge);

    group.add(spinner);
    rig.radarSpinner = spinner;
    rig.radarWedge = radarWedge;
  } else if (nodeId === "EOIR_HEL_MSU") {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(16, 7, 14), armorMat);
    hull.position.y = 5.5;
    hull.userData = { nodeId };
    group.add(hull);

    const helGimbal = new THREE.Group();
    helGimbal.position.y = 12;

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 16, 16),
      accentMat
    );
    sphere.userData = { nodeId };
    helGimbal.add(sphere);

    const director = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.0, 7, 12),
      new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x0891b2 })
    );
    director.rotation.x = Math.PI / 2;
    director.position.z = 5;
    helGimbal.add(director);

    group.add(helGimbal);
    rig.helGimbal = helGimbal;
  } else if (nodeId === "ESM_RF_JAMMER") {
    const shelter = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 14), armorMat);
    shelter.position.y = 5;
    shelter.userData = { nodeId };
    group.add(shelter);

    const esmMast = new THREE.Group();
    esmMast.position.y = 8;

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.5, 24, 12),
      armorMat
    );
    pole.position.y = 12;
    pole.userData = { nodeId };
    esmMast.add(pole);

    for (let r = 0; r < 3; r++) {
      const dipole = new THREE.Mesh(
        new THREE.TorusGeometry(3.8 - r * 0.7, 0.5, 8, 24),
        accentMat
      );
      dipole.rotation.x = Math.PI / 2;
      dipole.position.y = 14 + r * 4.5;
      esmMast.add(dipole);
    }

    group.add(esmMast);
    rig.esmMast = esmMast;
  } else if (nodeId === "VLS_SKYKNIGHT") {
    const carrier = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 14), armorMat);
    carrier.position.y = 5;
    carrier.userData = { nodeId };
    group.add(carrier);

    const canister = new THREE.Mesh(
      new THREE.BoxGeometry(14, 9, 10),
      armorMat
    );
    canister.position.set(0, 12, 0);
    canister.userData = { nodeId };
    group.add(canister);

    const vlsCells: THREE.Mesh[] = [];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 0.9, 1.2, 10),
          new THREE.MeshStandardMaterial({
            color: COLORS.cyan,
            emissive: 0x0284c7,
          })
        );
        cap.position.set(-4.2 + col * 2.8, 17, -2.8 + row * 2.8);
        group.add(cap);
        vlsCells.push(cap);
      }
    }
    rig.vlsCells = vlsCells;
  } else if (nodeId === "CIWS_35MM_GUN") {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(9, 11, 6, 16),
      armorMat
    );
    base.position.y = 5;
    base.userData = { nodeId };
    group.add(base);

    const ciwsTurret = new THREE.Group();
    ciwsTurret.position.y = 10;

    const cupola = new THREE.Mesh(
      new THREE.SphereGeometry(6, 16, 12),
      armorMat
    );
    cupola.scale.set(1, 0.85, 1.25);
    cupola.userData = { nodeId };
    ciwsTurret.add(cupola);

    const ciwsBarrels = new THREE.Group();
    ciwsBarrels.position.set(0, 1, 4);
    for (const offset of [-1.2, 1.2]) {
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.7, 13, 10),
        accentMat
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(offset, 0, 5.5);
      ciwsBarrels.add(barrel);
    }
    ciwsTurret.add(ciwsBarrels);
    group.add(ciwsTurret);

    rig.ciwsTurret = ciwsTurret;
    rig.ciwsBarrels = ciwsBarrels;
  } else {
    const bunker = new THREE.Mesh(new THREE.BoxGeometry(26, 9, 20), armorMat);
    bunker.position.y = 6.5;
    bunker.userData = { nodeId };
    group.add(bunker);

    const roofDish = new THREE.Mesh(
      new THREE.CylinderGeometry(5, 3, 4, 16),
      accentMat
    );
    roofDish.position.y = 13;
    roofDish.userData = { nodeId };
    group.add(roofDish);

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 12, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.cyan })
    );
    beacon.position.y = 19;
    group.add(beacon);
  }

  return rig;
}

function isEntitySelected(
  selectedEntity: SelectedEntity | null,
  kind: SingleSelectedEntity["kind"],
  id: string | number
): boolean {
  if (!selectedEntity) return false;
  if (selectedEntity.kind === "multi") {
    return selectedEntity.items.some((i) => i.kind === kind && i.id === id);
  }
  return selectedEntity.kind === kind && selectedEntity.id === id;
}

export function TacticalArena({
  snapshotRef,
  selectedTrack = null,
  selectedEntity,
  selectedTrackId,
  pilotedTrackId,
  pilotFlightStatus,
  selectedNodeId,
  layers,
  layerOpacity,
  futureHorizonSec,
  cameraPov,
  pipLayout,
  opticalMode,
  timeOfDay,
  forecast,
  nodes,
  activeMctsPreviewBranch,
  reducedMotion,
  cameraResetNonce,
  flyToTarget,
  perfTier,
  onSelectEntity,
  onToggleMultiSelect,
  onMarqueeSelect,
  onHoverEntity,
  onContextMenuRequest,
  onWebGlContextLost,
  onPerfTierChange,
  onStopPiloting,
}: TacticalArenaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selectedEntityRef = useRef(selectedEntity);
  const selectedTrackRef = useRef(selectedTrackId);
  const pilotedTrackRef = useRef(pilotedTrackId);
  const selectedNodeRef = useRef(selectedNodeId);
  const layersRef = useRef(layers);
  const layerOpacityRef = useRef(layerOpacity);
  const futureHorizonRef = useRef(futureHorizonSec);
  const cameraPovRef = useRef(cameraPov);
  const pipLayoutRef = useRef(pipLayout);
  const opticalModeRef = useRef(opticalMode);
  const timeOfDayRef = useRef(timeOfDay);
  const activeBranchRef = useRef(activeMctsPreviewBranch);
  const reducedMotionRef = useRef(reducedMotion);
  const perfTierRef = useRef<PerfTier>(perfTier);

  const callbacksRef = useRef({
    onSelectEntity,
    onToggleMultiSelect,
    onMarqueeSelect,
    onHoverEntity,
    onContextMenuRequest,
    onWebGlContextLost,
    onPerfTierChange,
  });

  const envApplyRef = useRef<((tod: TimeOfDay) => void) | null>(null);
  const resetOverviewRef = useRef<(() => void) | null>(null);
  const flyToFnRef = useRef<((pos: Vec3) => void) | null>(null);

  const [marqueeBox, setMarqueeBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  useEffect(() => {
    selectedEntityRef.current = selectedEntity;
  }, [selectedEntity]);

  useEffect(() => {
    selectedTrackRef.current = selectedTrackId;
  }, [selectedTrackId]);

  useEffect(() => {
    pilotedTrackRef.current = pilotedTrackId;
  }, [pilotedTrackId]);

  useEffect(() => {
    selectedNodeRef.current = selectedNodeId;
  }, [selectedNodeId]);

  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);

  useEffect(() => {
    layerOpacityRef.current = layerOpacity;
  }, [layerOpacity]);

  useEffect(() => {
    futureHorizonRef.current = futureHorizonSec;
  }, [futureHorizonSec]);

  useEffect(() => {
    cameraPovRef.current = cameraPov;
  }, [cameraPov]);

  useEffect(() => {
    pipLayoutRef.current = pipLayout;
  }, [pipLayout]);

  useEffect(() => {
    opticalModeRef.current = opticalMode;
  }, [opticalMode]);

  useEffect(() => {
    activeBranchRef.current = activeMctsPreviewBranch;
  }, [activeMctsPreviewBranch]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    perfTierRef.current = perfTier;
  }, [perfTier]);

  useEffect(() => {
    timeOfDayRef.current = timeOfDay;
    envApplyRef.current?.(timeOfDay);
  }, [timeOfDay]);

  useEffect(() => {
    callbacksRef.current = {
      onSelectEntity,
      onToggleMultiSelect,
      onMarqueeSelect,
      onHoverEntity,
      onContextMenuRequest,
      onWebGlContextLost,
      onPerfTierChange,
    };
  }, [
    onSelectEntity,
    onToggleMultiSelect,
    onMarqueeSelect,
    onHoverEntity,
    onContextMenuRequest,
    onWebGlContextLost,
    onPerfTierChange,
  ]);

  useEffect(() => {
    if (cameraResetNonce > 0) {
      resetOverviewRef.current?.();
    }
  }, [cameraResetNonce]);

  useEffect(() => {
    if (flyToTarget) {
      flyToFnRef.current?.(flyToTarget.pos);
    }
  }, [flyToTarget]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const theme = ENV_THEMES[timeOfDayRef.current];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(theme.bg);
    scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

    const width = container.clientWidth || 1920;
    const height = container.clientHeight || 1080;

    const camera = new THREE.PerspectiveCamera(50, width / height, 2, 22000);
    camera.position.set(0, 620, 960);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      callbacksRef.current.onWebGlContextLost(true);
    };
    const handleContextRestored = () => {
      callbacksRef.current.onWebGlContextLost(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      handleContextRestored
    );

    const pipCamera = new THREE.PerspectiveCamera(46, 320 / 180, 1.5, 16000);

    let composer: EffectComposer | null = null;
    let opticalPass: ShaderPass | null = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      composer.addPass(
        new UnrealBloomPass(
          new THREE.Vector2(
            Math.max(1, Math.floor(width / 2)),
            Math.max(1, Math.floor(height / 2))
          ),
          0.32,
          0.42,
          0.86
        )
      );
      opticalPass = new ShaderPass(OpticalModePostShader);
      composer.addPass(opticalPass);
    } catch {
      composer = null;
      opticalPass = null;
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 50;
    controls.maxDistance = 6500;
    controls.target.set(0, 20, 0);

    let activeFlyAnim: {
      startPos: THREE.Vector3;
      endPos: THREE.Vector3;
      startTarget: THREE.Vector3;
      endTarget: THREE.Vector3;
      startMs: number;
      durationMs: number;
    } | null = null;
    let lastPilotedTargetId: number | null = null;
    let pilotRestorePose: {
      position: THREE.Vector3;
      target: THREE.Vector3;
    } | null = null;

    const startCameraTransition = (endPos: THREE.Vector3, endTarget: THREE.Vector3) => {
      if (reducedMotionRef.current) {
        activeFlyAnim = null;
        camera.position.copy(endPos);
        controls.target.copy(endTarget);
        controls.update();
        return;
      }
      activeFlyAnim = {
        startPos: camera.position.clone(),
        endPos,
        startTarget: controls.target.clone(),
        endTarget,
        startMs: performance.now(),
        durationMs: 400,
      };
    };

    resetOverviewRef.current = () => {
      startCameraTransition(
        new THREE.Vector3(0, 620, 960),
        new THREE.Vector3(0, 20, 0)
      );
    };

    flyToFnRef.current = (pos: Vec3) => {
      const target = new THREE.Vector3(pos.x, pos.y, pos.z);
      const offset = new THREE.Vector3(160, 175, 220);
      startCameraTransition(target.clone().add(offset), target);
    };

    const ambientLight = new THREE.AmbientLight(
      theme.ambientColor,
      theme.ambientInt
    );
    scene.add(ambientLight);
    const dirLight = new THREE.DirectionalLight(theme.sunColor, theme.sunInt);
    dirLight.position.set(...theme.sunPos);
    scene.add(dirLight);

    const terrainBuild = buildTerrainMesh(timeOfDayRef.current === 0);
    scene.add(terrainBuild.group);

    for (const radius of [185, 500, 1000, 2000, 3000]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius - 2, radius + 2, 96),
        new THREE.MeshBasicMaterial({
          color:
            radius === 185
              ? COLORS.emerald
              : radius === 3000
                ? COLORS.cyan
                : 0x1e293b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: radius === 3000 ? 0.35 : 0.48,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.6;
      scene.add(ring);
    }

    // 14 Civilian Perimeter Houses (clickable for House Inspector view)
    const housesGroup = new THREE.Group();
    scene.add(housesGroup);
    const houseWindowMaterials: THREE.MeshStandardMaterial[] = [];
    const houseAlertRings: THREE.Mesh[] = [];
    const houseSelRings: THREE.Mesh[] = [];
    const housePickMeshes: THREE.Mesh[] = [];

    for (const h of CIVILIAN_HOUSES) {
      const hg = new THREE.Group();
      hg.position.set(h.x, h.y, h.z);
      hg.userData = { houseId: h.id };

      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(h.width, h.height, h.depth),
        new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 })
      );
      wall.position.y = h.height * 0.5;
      wall.userData = { houseId: h.id };
      hg.add(wall);
      housePickMeshes.push(wall);

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(12.5, 4.2, 4),
        new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.9 })
      );
      roof.rotation.y = Math.PI / 4;
      roof.position.y = h.height + 2.1;
      roof.userData = { houseId: h.id };
      hg.add(roof);

      const winMat = new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: theme.windowEmissive,
      });
      houseWindowMaterials.push(winMat);
      const winBand = new THREE.Mesh(
        new THREE.BoxGeometry(h.width + 0.4, 2.0, h.depth + 0.4),
        winMat
      );
      winBand.position.y = h.height * 0.55;
      hg.add(winBand);

      const alertRing = new THREE.Mesh(
        new THREE.RingGeometry(16, 20, 24),
        new THREE.MeshBasicMaterial({
          color: COLORS.amber,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        })
      );
      alertRing.rotation.x = -Math.PI / 2;
      alertRing.position.y = 0.8;
      alertRing.visible = false;
      hg.add(alertRing);
      houseAlertRings.push(alertRing);

      const selRing = new THREE.Mesh(
        new THREE.RingGeometry(21, 24, 24),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.95,
        })
      );
      selRing.rotation.x = -Math.PI / 2;
      selRing.position.y = 1.2;
      selRing.visible = false;
      hg.add(selRing);
      houseSelRings.push(selRing);

      housesGroup.add(hg);
    }

    envApplyRef.current = (tod: TimeOfDay) => {
      const th = ENV_THEMES[tod];
      scene.background = new THREE.Color(th.bg);
      scene.fog = new THREE.FogExp2(th.fogColor, th.fogDensity);
      ambientLight.color.setHex(th.ambientColor);
      ambientLight.intensity = th.ambientInt;
      dirLight.color.setHex(th.sunColor);
      dirLight.intensity = th.sunInt;
      dirLight.position.set(...th.sunPos);
      for (const wm of houseWindowMaterials) {
        wm.emissiveIntensity = th.windowEmissive;
      }
      terrainBuild.viewshedMat.uniforms.uIsDay.value = tod === 0 ? 1.0 : 0.0;
    };

    const defaultSnap = snapshotRef.current;
    const nodeRigs = new Map<NodeId, NodeRig>();
    const extraNodeRigs = new Map<string, NodeRig>();
    const datalinkLines = new Map<NodeId, THREE.Line>();

    const initialPositions: Record<NodeId, Vec3> = {
      RADAR_XTAR3D: { x: 0, y: 8.5, z: 0 },
      EOIR_HEL_MSU: { x: -48, y: 5.0, z: 36 },
      ESM_RF_JAMMER: { x: 52, y: 9.0, z: 32 },
      VLS_SKYKNIGHT: { x: -58, y: 3.5, z: -46 },
      CIWS_35MM_GUN: { x: 60, y: 4.0, z: -42 },
      C2_SKYMASTER: { x: 0, y: 3.0, z: -72 },
    };

    const c2Pos =
      defaultSnap?.nodes.C2_SKYMASTER?.pos ?? initialPositions.C2_SKYMASTER;
    const c2Y = getTerrainHeight(c2Pos.x, c2Pos.z) + 3.0;
    for (const nodeId of NODE_IDS) {
      const p = defaultSnap?.nodes[nodeId]?.pos ?? initialPositions[nodeId];
      const rig = buildNodeRig(nodeId, p);
      scene.add(rig.group);
      nodeRigs.set(nodeId, rig);

      if (nodeId !== "C2_SKYMASTER") {
        const ny = getTerrainHeight(p.x, p.z) + 3.0;
        const dlGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(c2Pos.x, c2Y, c2Pos.z),
          new THREE.Vector3(p.x, ny, p.z),
        ]);
        const dlMat = new THREE.LineDashedMaterial({
          color: COLORS.cyan,
          dashSize: 14,
          gapSize: 6,
          transparent: true,
          opacity: 0.8,
        });
        const line = new THREE.Line(dlGeom, dlMat);
        line.computeLineDistances();
        scene.add(line);
        datalinkLines.set(nodeId, line);
      }
    }

    // Highlighted Sensor Cone ("Show on map" in Evidence tab)
    const highlightedSensorCone = new THREE.Mesh(
      new THREE.ConeGeometry(280, 720, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: COLORS.cyan,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    highlightedSensorCone.geometry.translate(0, -360, 0);
    highlightedSensorCone.geometry.rotateX(Math.PI / 2);
    highlightedSensorCone.visible = false;
    scene.add(highlightedSensorCone);

    // 30 kW HEL Beam
    const helBeamGeom = new THREE.CylinderGeometry(1.1, 1.8, 1, 10, 1, true);
    helBeamGeom.translate(0, 0.5, 0);
    helBeamGeom.rotateX(Math.PI / 2);
    const helBeamMat = new THREE.MeshBasicMaterial({
      color: 0x4c90f0,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const helBeam = new THREE.Mesh(helBeamGeom, helBeamMat);
    helBeam.visible = false;
    scene.add(helBeam);

    // EW Jammer Rings
    const jammerRings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const rMesh = new THREE.Mesh(
        new THREE.RingGeometry(8, 11, 32),
        new THREE.MeshBasicMaterial({
          color: COLORS.amber,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.6,
        })
      );
      rMesh.visible = false;
      scene.add(rMesh);
      jammerRings.push(rMesh);
    }

    // Cache MIL-STD-2525D textures by affiliation+selection
    const spriteTextures = new Map<string, THREE.CanvasTexture>();
    const getSpriteTexture = (affil: MilStdAffiliation, selected: boolean) => {
      const key = `${affil}:${selected ? "1" : "0"}`;
      let tex = spriteTextures.get(key);
      if (!tex) {
        const created = createMilStdSpriteTexture(affil, selected);
        if (created) {
          spriteTextures.set(key, created);
          tex = created;
        }
      }
      return tex ?? null;
    };

    const trackRigs = new Map<number, TrackRig>();
    const truthRigs = new Map<
      number,
      { ghost: THREE.Mesh; tether: THREE.Line }
    >();
    const interceptorRigs = new Map<
      number,
      { mesh: THREE.Mesh; trail: THREE.Line; trailPts: THREE.Vector3[] }
    >();
    const burstGroup = new THREE.Group();
    scene.add(burstGroup);

    // Belief Clouds (blue, capped <= 0.55 opacity)
    const maxParticlePts = MAX_TARGETS * EXPORT_PARTICLES_PER_TRACK;
    const particlePositions = new Float32Array(maxParticlePts * 3);
    const particleColors = new Float32Array(maxParticlePts * 3);
    const particleGeom = new THREE.BufferGeometry();
    particleGeom.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    particleGeom.setAttribute("color", new THREE.BufferAttribute(particleColors, 3));
    particleGeom.setDrawRange(0, 0);
    const particleMaterial = new THREE.PointsMaterial({
      size: 6.0,
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const particlePointsMesh = new THREE.Points(particleGeom, particleMaterial);
    particlePointsMesh.renderOrder = 5;
    scene.add(particlePointsMesh);

    function getOrCreateTrackRig(trackId: number): TrackRig {
      const existing = trackRigs.get(trackId);
      if (existing) return existing;

      const group = new THREE.Group();
      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(10, 0),
        new THREE.MeshBasicMaterial({ color: COLORS.crimson })
      );
      marker.userData = { trackId };
      group.add(marker);

      const initialTex = getSpriteTexture("HOSTILE", false);
      const spriteMat = new THREE.SpriteMaterial({
        map: initialTex,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.scale.set(34, 34, 1);
      sprite.position.set(0, 22, 0);
      sprite.userData = { trackId };
      group.add(sprite);

      const uncSphere = new THREE.Mesh(
        new THREE.SphereGeometry(1, 18, 14),
        new THREE.MeshBasicMaterial({
          color: COLORS.cyan,
          wireframe: true,
          transparent: true,
          opacity: 0.22,
        })
      );
      group.add(uncSphere);

      const conformalSphere = new THREE.Mesh(
        new THREE.SphereGeometry(1, 20, 14),
        new THREE.MeshBasicMaterial({
          color: COLORS.cyan,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      );
      group.add(conformalSphere);

      // 2px white selection halo
      const selHalo = new THREE.Mesh(
        new THREE.RingGeometry(17, 20, 32),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.96,
          depthTest: false,
        })
      );
      selHalo.rotation.x = -Math.PI / 2;
      selHalo.visible = false;
      selHalo.renderOrder = 25;
      group.add(selHalo);

      scene.add(group);

      const groundSelRing = new THREE.Mesh(
        new THREE.RingGeometry(20, 24, 32),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      groundSelRing.rotation.x = -Math.PI / 2;
      groundSelRing.visible = false;
      groundSelRing.renderOrder = 24;
      scene.add(groundSelRing);

      const groundDropLine = new THREE.Line(
        makeLineGeometry(2),
        new THREE.LineDashedMaterial({
          color: 0xffffff,
          dashSize: 8,
          gapSize: 6,
          transparent: true,
          opacity: 0.65,
        })
      );
      groundDropLine.visible = false;
      scene.add(groundDropLine);

      // 30s Fading History Trails (solid + dotted coasting)
      const historyLineSolid = new THREE.Line(
        makeLineGeometry(200, true),
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.6,
        })
      );
      scene.add(historyLineSolid);

      const historyLineCoasting = new THREE.Line(
        makeLineGeometry(200),
        new THREE.LineDashedMaterial({
          color: COLORS.amber,
          dashSize: 6,
          gapSize: 6,
          transparent: true,
          opacity: 0.55,
        })
      );
      scene.add(historyLineCoasting);

      // Dashed Blue Predicted Path + 5s Pips
      const predLine = new THREE.Line(
        makeLineGeometry(16),
        new THREE.LineDashedMaterial({
          color: COLORS.cyan,
          dashSize: 20,
          gapSize: 10,
          transparent: true,
          opacity: 0.82,
        })
      );
      scene.add(predLine);

      const predPips: THREE.Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const pip = new THREE.Mesh(
          new THREE.SphereGeometry(3.2, 10, 10),
          new THREE.MeshBasicMaterial({ color: COLORS.cyan })
        );
        pip.visible = false;
        scene.add(pip);
        predPips.push(pip);
      }

      // Thinner MCTS Counter-Plan Preview Line
      const mctsPreviewLine = new THREE.Line(
        makeLineGeometry(8),
        new THREE.LineDashedMaterial({
          color: COLORS.emerald,
          dashSize: 10,
          gapSize: 8,
          transparent: true,
          opacity: 0.85,
        })
      );
      mctsPreviewLine.visible = false;
      scene.add(mctsPreviewLine);

      // Distinct WHAT-IF Dashed Polyline
      const whatIfGhostLine = new THREE.Line(
        makeLineGeometry(8),
        new THREE.LineDashedMaterial({
          color: COLORS.amber,
          dashSize: 12,
          gapSize: 10,
          transparent: true,
          opacity: 0.9,
        })
      );
      whatIfGhostLine.visible = false;
      scene.add(whatIfGhostLine);

      const redGhostLine = new THREE.Line(
        makeLineGeometry(6),
        new THREE.LineDashedMaterial({
          color: COLORS.crimson,
          dashSize: 14,
          gapSize: 8,
          transparent: true,
          opacity: 0.7,
        })
      );
      scene.add(redGhostLine);

      const cyanGhostLine = new THREE.Line(
        makeLineGeometry(6),
        new THREE.LineDashedMaterial({
          color: COLORS.cyan,
          dashSize: 14,
          gapSize: 8,
          transparent: true,
          opacity: 0.82,
        })
      );
      scene.add(cyanGhostLine);

      const redGhostOrb = new THREE.Mesh(
        new THREE.OctahedronGeometry(9, 0),
        new THREE.MeshBasicMaterial({
          color: COLORS.crimson,
          wireframe: true,
          transparent: true,
          opacity: 0.78,
        })
      );
      redGhostOrb.visible = false;
      scene.add(redGhostOrb);

      const cyanGhostOrb = new THREE.Mesh(
        new THREE.OctahedronGeometry(9, 0),
        new THREE.MeshBasicMaterial({
          color: COLORS.cyan,
          wireframe: true,
          transparent: true,
          opacity: 0.86,
        })
      );
      cyanGhostOrb.visible = false;
      scene.add(cyanGhostOrb);

      const multipathGhost = new THREE.Mesh(
        new THREE.OctahedronGeometry(7, 0),
        new THREE.MeshBasicMaterial({
          color: COLORS.amber,
          wireframe: true,
          transparent: true,
          opacity: 0.5,
        })
      );
      multipathGhost.visible = false;
      scene.add(multipathGhost);

      const rig: TrackRig = {
        group,
        marker,
        sprite,
        spriteAffil: "HOSTILE",
        spriteSelected: false,
        uncSphere,
        conformalSphere,
        selHalo,
        groundSelRing,
        groundDropLine,
        historyLineSolid,
        historyLineCoasting,
        predLine,
        predPips,
        mctsPreviewLine,
        whatIfGhostLine,
        redGhostLine,
        cyanGhostLine,
        redGhostOrb,
        cyanGhostOrb,
        multipathGhost,
      };
      trackRigs.set(trackId, rig);
      return rig;
    }

    function getOrCreateTruthRig(idx: number) {
      const existing = truthRigs.get(idx);
      if (existing) return existing;

      const ghost = new THREE.Mesh(
        new THREE.ConeGeometry(9, 20, 4),
        new THREE.MeshBasicMaterial({
          color: COLORS.emerald,
          wireframe: true,
        })
      );
      ghost.rotation.x = Math.PI / 2;
      scene.add(ghost);

      const tether = new THREE.Line(
        makeLineGeometry(2),
        new THREE.LineDashedMaterial({
          color: COLORS.emerald,
          dashSize: 8,
          gapSize: 5,
          transparent: true,
          opacity: 0.75,
        })
      );
      scene.add(tether);

      const rig = { ghost, tether };
      truthRigs.set(idx, rig);
      return rig;
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let isShiftDrag = false;
    let hoverTimer: number | null = null;

    const resolveHitEntity = (
      clientX: number,
      clientY: number
    ): SingleSelectedEntity | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const pickTargets: THREE.Object3D[] = [];
      for (const r of trackRigs.values()) {
        if (r.group.visible) {
          pickTargets.push(r.marker, r.sprite);
        }
      }
      for (const r of nodeRigs.values()) {
        pickTargets.push(r.group);
      }
      if (layersRef.current.civilianHouses) {
        for (const hm of housePickMeshes) {
          pickTargets.push(hm);
        }
      }

      const hits = raycaster.intersectObjects(pickTargets, true);
      if (hits.length === 0) return null;
      let obj: THREE.Object3D | null = hits[0].object;
      while (obj) {
        if (typeof obj.userData?.trackId === "number") {
          const tid = obj.userData.trackId as number;
          const trk = snapshotRef.current?.tracks.find((t) => t.id === tid);
          if (trk?.iffConfirmed) {
            return {
              kind: "civilFlight",
              id: formatTrackLabel(tid),
            };
          }
          return { kind: "track", id: tid };
        }
        if (typeof obj.userData?.nodeId === "string") {
          return { kind: "node", id: obj.userData.nodeId as NodeId };
        }
        if (typeof obj.userData?.houseId === "number") {
          return { kind: "house", id: obj.userData.houseId as number };
        }
        obj = obj.parent;
      }
      return null;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (e.shiftKey) {
        isShiftDrag = true;
        controls.enabled = false;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (isShiftDrag) {
        const x = Math.min(pointerDownPos.x, e.clientX);
        const y = Math.min(pointerDownPos.y, e.clientY);
        const w = Math.abs(e.clientX - pointerDownPos.x);
        const h = Math.abs(e.clientY - pointerDownPos.y);
        setMarqueeBox({ x, y, w, h });
        return;
      }

      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      const cx = e.clientX;
      const cy = e.clientY;
      hoverTimer = window.setTimeout(() => {
        const hit = resolveHitEntity(cx, cy);
        if (!hit) {
          callbacksRef.current.onHoverEntity(null);
          return;
        }
        const snap = snapshotRef.current;
        if (hit.kind === "track") {
          const trk = snap?.tracks.find((t) => t.id === hit.id);
          callbacksRef.current.onHoverEntity({
            entity: hit,
            screenX: cx,
            screenY: cy,
            label: formatTrackLabel(hit.id),
            sublabel: trk ? getAffiliationForTrack(trk) : "UNKNOWN",
          });
        } else if (hit.kind === "node") {
          const n = snap?.nodes[hit.id];
          callbacksRef.current.onHoverEntity({
            entity: hit,
            screenX: cx,
            screenY: cy,
            label: n?.code ?? hit.id,
            sublabel: `${n?.status ?? "ONLINE"} · ${Math.round(n?.hp ?? 0)} HP`,
          });
        } else if (hit.kind === "house") {
          callbacksRef.current.onHoverEntity({
            entity: hit,
            screenX: cx,
            screenY: cy,
            label: `HOUSE-${String(hit.id).padStart(2, "0")}`,
            sublabel: "CIVILIAN ROE KEEP-OUT",
          });
        } else {
          callbacksRef.current.onHoverEntity({
            entity: hit,
            screenX: cx,
            screenY: cy,
            label: String(hit.id),
            sublabel: "CIVIL · 🔒 WEAPONS LOCKED",
          });
        }
      }, 120);
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;

      if (isShiftDrag) {
        isShiftDrag = false;
        controls.enabled =
          cameraPovRef.current === "OVERVIEW" && pilotedTrackRef.current === null;
        const x1 = Math.min(pointerDownPos.x, e.clientX);
        const y1 = Math.min(pointerDownPos.y, e.clientY);
        const x2 = Math.max(pointerDownPos.x, e.clientX);
        const y2 = Math.max(pointerDownPos.y, e.clientY);
        setMarqueeBox(null);

        if (x2 - x1 > 10 && y2 - y1 > 10) {
          const rect = renderer.domElement.getBoundingClientRect();
          const selected: MultiSelectItem[] = [];
          const snap = snapshotRef.current;
          if (snap) {
            for (const trk of snap.tracks) {
              if (trk.targetStatusObs === 2) continue;
              const projected = new THREE.Vector3(
                trk.pos.x,
                trk.pos.y,
                trk.pos.z
              ).project(camera);
              const sx = ((projected.x + 1) * 0.5) * rect.width + rect.left;
              const sy = ((-projected.y + 1) * 0.5) * rect.height + rect.top;
              if (projected.z < 1 && sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) {
                selected.push({ kind: "track", id: trk.id });
              }
            }
            for (const nodeId of NODE_IDS) {
              const n = snap.nodes[nodeId];
              const projected = new THREE.Vector3(
                n.pos.x,
                n.pos.y,
                n.pos.z
              ).project(camera);
              const sx = ((projected.x + 1) * 0.5) * rect.width + rect.left;
              const sy = ((-projected.y + 1) * 0.5) * rect.height + rect.top;
              if (projected.z < 1 && sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) {
                selected.push({ kind: "node", id: nodeId });
              }
            }
          }
          if (selected.length > 0) {
            callbacksRef.current.onMarqueeSelect(selected);
          }
          return;
        }
      }

      const moved = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y
      );
      if (moved > 6) return;

      const hit = resolveHitEntity(e.clientX, e.clientY);
      if (hit) {
        if (e.shiftKey) {
          callbacksRef.current.onToggleMultiSelect({
            kind: hit.kind,
            id: hit.id,
          });
        } else {
          callbacksRef.current.onSelectEntity(hit);
        }
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const hit = resolveHitEntity(e.clientX, e.clientY);
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      let worldPos: Vec3 | null = null;
      const terrainHits = raycaster.intersectObject(terrainBuild.solid, false);
      if (terrainHits.length > 0) {
        const pt = terrainHits[0].point;
        worldPos = { x: pt.x, y: pt.y, z: pt.z };
      }

      callbacksRef.current.onContextMenuRequest({
        screenX: e.clientX,
        screenY: e.clientY,
        entity: hit,
        worldPos,
      });
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("contextmenu", handleContextMenu);

    let viewportW = width;
    let viewportH = height;
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      viewportW = w;
      viewportH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const startMs = performance.now();
    let frameCounter = 0;
    let fpsSampleStart = performance.now();
    let lastPipRenderMs = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const nowMs = performance.now();
      const elapsed = (nowMs - startMs) * 0.001;

      // Rolling FPS Monitor & Automatic Degradation Ladder
      frameCounter++;
      if (nowMs - fpsSampleStart >= 1500) {
        const fps = Math.round((frameCounter * 1000) / (nowMs - fpsSampleStart));
        let nextTier = perfTierRef.current;
        if (fps < 42 && nextTier < 4) {
          nextTier = (nextTier + 1) as PerfTier;
          callbacksRef.current.onPerfTierChange(nextTier, fps);
        } else if (fps >= 56 && nextTier > 0) {
          nextTier = (nextTier - 1) as PerfTier;
          callbacksRef.current.onPerfTierChange(nextTier, fps);
        }
        frameCounter = 0;
        fpsSampleStart = nowMs;
      }

      // Smooth 400ms Fly-To Easing
      if (activeFlyAnim) {
        const u = Math.min(1, (nowMs - activeFlyAnim.startMs) / activeFlyAnim.durationMs);
        const easeOut = 1 - Math.pow(1 - u, 3);
        camera.position.lerpVectors(activeFlyAnim.startPos, activeFlyAnim.endPos, easeOut);
        controls.target.lerpVectors(activeFlyAnim.startTarget, activeFlyAnim.endTarget, easeOut);
        if (u >= 1) activeFlyAnim = null;
      }

      const snap = snapshotRef.current;
      const pov = cameraPovRef.current;
      const layerState = layersRef.current;
      const opacities = layerOpacityRef.current;
      const pilotTarget =
        pilotedTrackRef.current === null
          ? null
          : snap?.truthBda.find(
              (target) =>
                target.idx === pilotedTrackRef.current && target.status === 0
            ) ?? null;

      const activePilotedTargetId = pilotTarget?.idx ?? null;
      if (lastPilotedTargetId === null && activePilotedTargetId !== null) {
        pilotRestorePose = {
          position: camera.position.clone(),
          target: controls.target.clone(),
        };
        activeFlyAnim = null;
      } else if (
        lastPilotedTargetId !== null &&
        activePilotedTargetId === null &&
        pilotRestorePose !== null
      ) {
        startCameraTransition(
          pilotRestorePose.position,
          pilotRestorePose.target
        );
        pilotRestorePose = null;
      }
      lastPilotedTargetId = activePilotedTargetId;

      controls.enabled =
        pilotTarget === null && pov === "OVERVIEW" && !isShiftDrag;
      if (pov === "OVERVIEW" && pilotTarget === null) {
        controls.update();
      }

      housesGroup.visible = layerState.civilianHouses;

      if (snap) {
        const extraNodeIds = new Set(snap.extraNodes.map((node) => node.instanceId ?? node.code));
        for (const node of snap.extraNodes) {
          const id = node.instanceId ?? node.code;
          let rig = extraNodeRigs.get(id);
          if (!rig) {
            rig = buildNodeRig(node.id, node.pos);
            scene.add(rig.group);
            extraNodeRigs.set(id, rig);
          }
          rig.group.visible = true;
          rig.group.position.set(node.pos.x, getTerrainHeight(node.pos.x, node.pos.z), node.pos.z);
          if (rig.smokePoints) rig.smokePoints.visible = node.hp <= 0;
        }
        for (const [id, rig] of extraNodeRigs) {
          if (!extraNodeIds.has(id)) rig.group.visible = false;
        }
        terrainBuild.viewshedMat.uniforms.uRadarOnline.value =
          snap.nodes.RADAR_XTAR3D.hp > 0 || snap.extraNodes.some((node) => node.id === "RADAR_XTAR3D" && node.hp > 0) ? 1.0 : 0.0;
        terrainBuild.viewshedMat.uniforms.uViewshedOpacity.value =
          layerState.viewshedShadow ? opacities.viewshed : 0.0;

        for (let h = 0; h < houseAlertRings.length; h++) {
          houseAlertRings[h].visible = snap.forecast.collateralHouseId === h;
          if (houseAlertRings[h].visible && !reducedMotionRef.current) {
            const sc = 1 + 0.14 * Math.sin(elapsed * 8);
            houseAlertRings[h].scale.set(sc, sc, 1);
          }
          houseSelRings[h].visible = isEntitySelected(
            selectedEntityRef.current,
            "house",
            h
          );
        }

        // Highlighted Sensor Cone ("Show on map")
        if (snap.highlightedSensorNodeId) {
          const sn = snap.nodes[snap.highlightedSensorNodeId];
          if (sn) {
            highlightedSensorCone.visible = true;
            highlightedSensorCone.position.set(sn.pos.x, sn.pos.y + 8, sn.pos.z);
            const selTrk = snap.tracks.find((t) => t.id === selectedTrackRef.current);
            if (selTrk) {
              highlightedSensorCone.lookAt(selTrk.pos.x, selTrk.pos.y, selTrk.pos.z);
            } else {
              highlightedSensorCone.lookAt(0, 60, 400);
            }
          }
        } else {
          highlightedSensorCone.visible = false;
        }

        const threatenedNodes = new Set<NodeId>();
        for (const trk of snap.tracks) {
          if (trk.targetStatusObs === 2) continue;
          const tewa = snap.tewaByTrack[trk.id];
          if (tewa && tewa.dCpaMeters <= 95 && tewa.tCpaSeconds <= 20) {
            threatenedNodes.add(tewa.primaryThreatenedNode);
          }
        }

        const c2Degraded =
          snap.nodes.C2_SKYMASTER.hp < snap.nodes.C2_SKYMASTER.maxHp * 0.5;

        for (const nodeId of NODE_IDS) {
          const node = snap.nodes[nodeId];
          const rig = nodeRigs.get(nodeId);
          if (!node || !rig) continue;

          const dead = node.hp <= 0;
          const degraded = !dead && node.hp < node.maxHp * 0.5;

          rig.selHalo.visible = isEntitySelected(
            selectedEntityRef.current,
            "node",
            nodeId
          );

          if (rig.smokePoints) {
            rig.smokePoints.visible = dead;
            if (dead && !reducedMotionRef.current) {
              rig.smokePoints.rotation.y += 0.025;
            }
          }

          rig.breachRing.visible = !dead && threatenedNodes.has(nodeId);
          if (rig.breachRing.visible && !reducedMotionRef.current) {
            const s = 1 + 0.16 * Math.sin(elapsed * 8);
            rig.breachRing.scale.set(s, s, 1);
          }

          if (nodeId === "RADAR_XTAR3D" && rig.radarSpinner && rig.radarWedge) {
            rig.radarWedge.visible = !dead && layerState.radarCones;
            if (!dead) {
              rig.radarSpinner.rotation.y =
                (snap.simTimeSec * Math.PI * 2) % (Math.PI * 2);
            }
          }

          if (nodeId === "EOIR_HEL_MSU" && rig.helGimbal) {
            if (dead) {
              rig.helGimbal.rotation.x = 0.65;
            } else {
              const targetTrack =
                snap.tracks.find((t) => t.id === snap.activeLaserTargetIdx) ??
                snap.tracks.find((t) => t.id === selectedTrackRef.current);
              if (targetTrack) {
                rig.helGimbal.lookAt(
                  targetTrack.pos.x,
                  targetTrack.pos.y,
                  targetTrack.pos.z
                );
              }
            }
          }

          if (nodeId === "ESM_RF_JAMMER" && rig.esmMast) {
            rig.esmMast.rotation.z = dead ? 1.18 : 0;
          }

          if (nodeId === "VLS_SKYKNIGHT" && rig.vlsCells) {
            for (let c = 0; c < rig.vlsCells.length; c++) {
              const mat = rig.vlsCells[c].material as THREE.MeshStandardMaterial;
              const loaded = !dead && c < node.ammo;
              mat.color.setHex(loaded ? COLORS.cyan : COLORS.slate);
              mat.emissive.setHex(loaded ? 0x0284c7 : 0x000000);
            }
          }

          if (nodeId === "CIWS_35MM_GUN" && rig.ciwsTurret && rig.ciwsBarrels) {
            if (!dead) {
              const targetTrack = snap.tracks.find(
                (t) => t.id === selectedTrackRef.current && t.targetStatusObs !== 2
              );
              if (targetTrack) {
                const dx = targetTrack.pos.x - node.pos.x;
                const dz = targetTrack.pos.z - node.pos.z;
                const dy = targetTrack.pos.y - (node.pos.y + 10);
                const horiz = Math.hypot(dx, dz);
                rig.ciwsTurret.rotation.y = Math.atan2(dx, dz);
                rig.ciwsBarrels.rotation.x = -Math.atan2(dy, Math.max(horiz, 1));
              }
            }
          }

          const dl = datalinkLines.get(nodeId);
          if (dl) {
            const mat = dl.material as THREE.LineDashedMaterial;
            if (dead) {
              mat.color.setHex(COLORS.crimson);
              mat.opacity = reducedMotionRef.current
                ? 0.75
                : 0.35 + 0.55 * Math.abs(Math.sin(elapsed * 6));
            } else if (degraded || c2Degraded) {
              mat.color.setHex(COLORS.amber);
              mat.opacity = reducedMotionRef.current
                ? 0.75
                : 0.45 + 0.45 * Math.abs(Math.sin(elapsed * 4));
            } else {
              mat.color.setHex(COLORS.cyan);
              mat.opacity = 0.8;
            }
          }
        }

        // HEL Beam
        const laserTarget = snap.tracks.find(
          (t) => t.id === snap.activeLaserTargetIdx && t.targetStatusObs !== 2
        );
        if (laserTarget && snap.nodes.EOIR_HEL_MSU.hp > 0) {
          const origin = new THREE.Vector3(
            snap.nodes.EOIR_HEL_MSU.pos.x,
            snap.nodes.EOIR_HEL_MSU.pos.y + 12,
            snap.nodes.EOIR_HEL_MSU.pos.z
          );
          const dest = new THREE.Vector3(
            laserTarget.pos.x,
            laserTarget.pos.y,
            laserTarget.pos.z
          );
          helBeam.visible = true;
          helBeam.position.copy(origin);
          helBeam.lookAt(dest);
          helBeam.scale.set(1, 1, Math.max(1, origin.distanceTo(dest)));
          helBeamMat.color.setHex(
            laserTarget.laserEnergyNorm > 0.65 ? COLORS.crimson : COLORS.cyan
          );
        } else {
          helBeam.visible = false;
        }

        // EW Jammer Rings
        const jamTarget = snap.tracks.find(
          (t) => t.id === snap.activeJammerTargetIdx && t.targetStatusObs === 0
        );
        if (jamTarget && snap.nodes.ESM_RF_JAMMER.hp > 0) {
          const jOrigin = new THREE.Vector3(
            snap.nodes.ESM_RF_JAMMER.pos.x,
            snap.nodes.ESM_RF_JAMMER.pos.y + 24,
            snap.nodes.ESM_RF_JAMMER.pos.z
          );
          const jDest = new THREE.Vector3(
            jamTarget.pos.x,
            jamTarget.pos.y,
            jamTarget.pos.z
          );
          for (let i = 0; i < jammerRings.length; i++) {
            const phase = (elapsed * 1.4 + i / jammerRings.length) % 1;
            const ring = jammerRings[i];
            ring.visible = true;
            ring.position.lerpVectors(jOrigin, jDest, phase);
            ring.lookAt(jDest);
            const scale = 1 + phase * 3.5;
            ring.scale.set(scale, scale, 1);
            (ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - phase);
          }
        } else {
          for (const r of jammerRings) r.visible = false;
        }

        // Belief Clouds (blue, capped <= 0.55 opacity, respecting perfTier stride)
        const particleCloudsById = new Map<number, ParticleCloudSnapshot>(
          snap.particles.map((pc) => [pc.idx, pc])
        );
        const shadowPlan = snap.shadowWhatIf?.active ? snap.shadowWhatIf : null;
        const horizonSec = futureHorizonRef.current;
        const tier = perfTierRef.current;
        const particleStep = tier === 0 ? 1 : tier === 1 ? 2 : 4;
        const ghostStep = tier >= 3 ? 2 : 1;

        particleMaterial.opacity = Math.min(0.55, 0.52 * opacities.particles);

        let pWrite = 0;
        if (layerState.beliefClouds && opacities.particles > 0.01) {
          for (const pc of snap.particles) {
            const trkMeta = snap.tracks.find((t) => t.id === pc.idx);
            if (!trkMeta || trkMeta.targetStatusObs === 2) continue;
            if (trkMeta.iffConfirmed && !layerState.civilTraffic) continue;

            for (let s = 0; s < EXPORT_PARTICLES_PER_TRACK; s += particleStep) {
              if (pWrite >= maxParticlePts) break;
              const src = s * 4;
              particlePositions[pWrite * 3 + 0] = pc.points[src + 0];
              particlePositions[pWrite * 3 + 1] = pc.points[src + 1];
              particlePositions[pWrite * 3 + 2] = pc.points[src + 2];
              // Blue belief clouds (#4C90F0), caution amber if coasting
              if (trkMeta.status === "COASTING") {
                particleColors[pWrite * 3 + 0] = 0.92;
                particleColors[pWrite * 3 + 1] = 0.6;
                particleColors[pWrite * 3 + 2] = 0.24;
              } else {
                particleColors[pWrite * 3 + 0] = 0.3;
                particleColors[pWrite * 3 + 1] = 0.56;
                particleColors[pWrite * 3 + 2] = 0.94;
              }
              pWrite++;
            }
          }
        }
        particlePointsMesh.visible = layerState.beliefClouds && pWrite > 0;
        if (pWrite > 0) {
          (particleGeom.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
          (particleGeom.getAttribute("color") as THREE.BufferAttribute).needsUpdate = true;
          particleGeom.setDrawRange(0, pWrite);
        }

        // Declutter: if > 40 visible objects, suppress non-top5/non-selected sprites
        const activeList = snap.tracks.filter(
          (t) => t.targetStatusObs !== 2 && (!t.iffConfirmed || layerState.civilTraffic)
        );
        const declutterActive = layerState.declutterLabels && activeList.length > 40;
        const top5Ids = new Set(activeList.slice(0, 5).map((t) => t.id));

        const activeTrackIds = new Set<number>();
        for (const trk of activeList) {
          activeTrackIds.add(trk.id);

          const rig = getOrCreateTrackRig(trk.id);
          rig.group.visible = true;
          rig.group.position.set(trk.pos.x, trk.pos.y, trk.pos.z);

          const isSelected =
            isEntitySelected(selectedEntityRef.current, "track", trk.id) ||
            (Boolean(trk.iffConfirmed) &&
              isEntitySelected(
                selectedEntityRef.current,
                "civilFlight",
                formatTrackLabel(trk.id)
              ));

          const affil = getAffiliationForTrack(trk);
          const colorHex =
            affil === "CIVIL"
              ? COLORS.emerald
              : affil === "NEUTRAL"
                ? COLORS.emerald
                : affil === "UNKNOWN"
                  ? COLORS.amber
                  : COLORS.crimson;

          if (rig.spriteAffil !== affil || rig.spriteSelected !== isSelected) {
            const tex = getSpriteTexture(affil, isSelected);
            if (tex) {
              (rig.sprite.material as THREE.SpriteMaterial).map = tex;
              (rig.sprite.material as THREE.SpriteMaterial).needsUpdate = true;
            }
            rig.spriteAffil = affil;
            rig.spriteSelected = isSelected;
          }
          rig.sprite.visible = !declutterActive || isSelected || top5Ids.has(trk.id);
          rig.sprite.renderOrder = isSelected ? 30 : 12;
          (rig.sprite.material as THREE.SpriteMaterial).depthTest = !isSelected;

          (rig.marker.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
          (rig.uncSphere.material as THREE.MeshBasicMaterial).color.setHex(
            trk.status === "COASTING" ? COLORS.amber : COLORS.cyan
          );
          (rig.uncSphere.material as THREE.MeshBasicMaterial).opacity =
            trk.status === "COASTING" ? 0.36 : 0.18;

          const visRadius = Math.max(10, trk.uncertaintyRadiusM);
          rig.uncSphere.scale.set(visRadius, visRadius, visRadius);

          const conf = snap.conformal.perTrack[trk.id];
          if (conf && !trk.opticalBirdHint && !trk.iffConfirmed) {
            rig.conformalSphere.visible = true;
            const cRadius =
              horizonSec >= 10 ? conf.q15sM : horizonSec >= 5 ? conf.q10sM : conf.q5sM;
            const rClamped = Math.max(visRadius + 8, cRadius * 0.45);
            rig.conformalSphere.scale.set(rClamped, rClamped, rClamped);
            (rig.conformalSphere.material as THREE.MeshBasicMaterial).color.setHex(
              conf.regimeChanged ? COLORS.amber : COLORS.cyan
            );
            (rig.conformalSphere.material as THREE.MeshBasicMaterial).opacity =
              conf.regimeChanged ? 0.22 : 0.12;
          } else {
            rig.conformalSphere.visible = false;
          }

          rig.selHalo.visible = isSelected;
          rig.groundSelRing.visible = isSelected;
          rig.groundDropLine.visible = isSelected;
          if (isSelected) {
            const gy = getTerrainHeight(trk.pos.x, trk.pos.z) + 1.2;
            rig.groundSelRing.position.set(trk.pos.x, gy, trk.pos.z);
            const dropAttr = rig.groundDropLine.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;
            dropAttr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
            dropAttr.setXYZ(1, trk.pos.x, gy, trk.pos.z);
            dropAttr.needsUpdate = true;
            rig.groundDropLine.geometry.setDrawRange(0, 2);
            rig.groundDropLine.computeLineDistances();
          }

          // 30s Fading History Trails (dotted for coasting intervals)
          const trailPts = snap.trailsByTrack[trk.id] ?? [];
          if (layerState.historyTrails && trailPts.length > 1) {
            const solidAttr = rig.historyLineSolid.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;
            const solidColAttr = rig.historyLineSolid.geometry.getAttribute(
              "color"
            ) as THREE.BufferAttribute;
            const coastAttr = rig.historyLineCoasting.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;

            let sCount = 0;
            let cCount = 0;
            const latestTime = trailPts[trailPts.length - 1].timeSec;
            const baseRgb =
              affil === "CIVIL" || affil === "NEUTRAL"
                ? [0.2, 0.64, 0.4]
                : [0.9, 0.41, 0.43];

            for (let p = 0; p < trailPts.length && p < 200; p++) {
              const pt = trailPts[p];
              const ageFrac = Math.max(0, 1 - (latestTime - pt.timeSec) / 30);
              if (pt.coasting) {
                coastAttr.setXYZ(cCount, pt.x, pt.y, pt.z);
                cCount++;
              } else {
                solidAttr.setXYZ(sCount, pt.x, pt.y, pt.z);
                solidColAttr.setXYZ(
                  sCount,
                  baseRgb[0] * ageFrac,
                  baseRgb[1] * ageFrac,
                  baseRgb[2] * ageFrac
                );
                sCount++;
              }
            }

            if (sCount > 1) {
              solidAttr.needsUpdate = true;
              solidColAttr.needsUpdate = true;
              rig.historyLineSolid.geometry.setDrawRange(0, sCount);
              rig.historyLineSolid.visible = true;
            } else {
              rig.historyLineSolid.visible = false;
            }

            if (cCount > 1) {
              coastAttr.needsUpdate = true;
              rig.historyLineCoasting.geometry.setDrawRange(0, cCount);
              rig.historyLineCoasting.computeLineDistances();
              rig.historyLineCoasting.visible = true;
            } else {
              rig.historyLineCoasting.visible = false;
            }
          } else {
            rig.historyLineSolid.visible = false;
            rig.historyLineCoasting.visible = false;
          }

          const pCloud = particleCloudsById.get(trk.id);
          if (
            pCloud &&
            !trk.opticalBirdHint &&
            !trk.iffConfirmed &&
            Math.hypot(pCloud.ghostPos.x - trk.pos.x, pCloud.ghostPos.z - trk.pos.z) > 15
          ) {
            rig.multipathGhost.visible = layerState.beliefClouds;
            rig.multipathGhost.position.set(
              pCloud.ghostPos.x,
              pCloud.ghostPos.y,
              pCloud.ghostPos.z
            );
          } else {
            rig.multipathGhost.visible = false;
          }

          // Dashed Blue Predicted Path + 5s Pips
          if (
            layerState.predictedPaths &&
            trk.predictedPath.length > 0 &&
            !trk.opticalBirdHint
          ) {
            rig.predLine.visible = true;
            (rig.predLine.material as THREE.LineDashedMaterial).opacity =
              0.82 * opacities.ghostFutures;
            const attr = rig.predLine.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;
            attr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
            const count = Math.min(15, trk.predictedPath.length);
            for (let p = 0; p < count; p += ghostStep) {
              const pt = trk.predictedPath[p];
              attr.setXYZ(p + 1, pt.x, pt.y, pt.z);
            }
            attr.needsUpdate = true;
            rig.predLine.geometry.setDrawRange(0, count + 1);
            rig.predLine.computeLineDistances();

            const pipIndices = [4, 9, 14];
            for (let i = 0; i < rig.predPips.length; i++) {
              const idx = pipIndices[i];
              if (idx < trk.predictedPath.length) {
                const pt = trk.predictedPath[idx];
                rig.predPips[i].visible = true;
                rig.predPips[i].position.set(pt.x, pt.y, pt.z);
              } else {
                rig.predPips[i].visible = false;
              }
            }
          } else {
            rig.predLine.visible = false;
            for (const pip of rig.predPips) pip.visible = false;
          }

          // Ghost Futures / MCTS Preview / WHAT-IF distinct dashed polylines
          const ghostSource =
            shadowPlan?.perTrack[trk.id] ?? snap.mctsPlan.perTrack[trk.id];
          if (
            layerState.predictedPaths &&
            ghostSource &&
            !trk.opticalBirdHint &&
            !trk.iffConfirmed
          ) {
            const isWhatIf = snap.timelineMode === "WHAT-IF" || Boolean(shadowPlan);
            if (isWhatIf) {
              const wAttr = rig.whatIfGhostLine.geometry.getAttribute(
                "position"
              ) as THREE.BufferAttribute;
              wAttr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
              const nPts = Math.min(5, ghostSource.cyanGhostPath.length);
              for (let p = 0; p < nPts; p++) {
                const cp = ghostSource.cyanGhostPath[p];
                wAttr.setXYZ(p + 1, cp.x, cp.y, cp.z);
              }
              wAttr.needsUpdate = true;
              rig.whatIfGhostLine.geometry.setDrawRange(0, nPts + 1);
              rig.whatIfGhostLine.computeLineDistances();
              rig.whatIfGhostLine.visible = true;
            } else {
              rig.whatIfGhostLine.visible = false;
            }

            const redAttr = rig.redGhostLine.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;
            const cyanAttr = rig.cyanGhostLine.geometry.getAttribute(
              "position"
            ) as THREE.BufferAttribute;
            redAttr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
            cyanAttr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
            const nPts = Math.min(5, ghostSource.redGhostPath.length);
            for (let p = 0; p < nPts; p++) {
              const rp = ghostSource.redGhostPath[p];
              const cpPt = ghostSource.cyanGhostPath[p];
              redAttr.setXYZ(p + 1, rp.x, rp.y, rp.z);
              cyanAttr.setXYZ(p + 1, cpPt.x, cpPt.y, cpPt.z);
            }
            redAttr.needsUpdate = true;
            cyanAttr.needsUpdate = true;
            rig.redGhostLine.geometry.setDrawRange(0, nPts + 1);
            rig.cyanGhostLine.geometry.setDrawRange(0, nPts + 1);
            rig.redGhostLine.computeLineDistances();
            rig.cyanGhostLine.computeLineDistances();
            rig.redGhostLine.visible = !isWhatIf;
            rig.cyanGhostLine.visible = !isWhatIf;

            if (activeBranchRef.current !== null && isSelected) {
              const mAttr = rig.mctsPreviewLine.geometry.getAttribute(
                "position"
              ) as THREE.BufferAttribute;
              mAttr.setXYZ(0, trk.pos.x, trk.pos.y, trk.pos.z);
              const shift = (activeBranchRef.current + 1) * 18;
              for (let p = 0; p < nPts; p++) {
                const cpPt = ghostSource.cyanGhostPath[p];
                mAttr.setXYZ(p + 1, cpPt.x + shift * 0.4, cpPt.y + 8, cpPt.z - shift * 0.3);
              }
              mAttr.needsUpdate = true;
              rig.mctsPreviewLine.geometry.setDrawRange(0, nPts + 1);
              rig.mctsPreviewLine.computeLineDistances();
              rig.mctsPreviewLine.visible = true;
            } else {
              rig.mctsPreviewLine.visible = false;
            }

            if (horizonSec > 0.2) {
              const rSample = samplePathAtHorizon(
                trk.pos,
                ghostSource.redGhostPath,
                horizonSec
              );
              const cSample = samplePathAtHorizon(
                trk.pos,
                ghostSource.cyanGhostPath,
                horizonSec
              );
              rig.redGhostOrb.visible = true;
              rig.redGhostOrb.position.set(rSample.x, rSample.y, rSample.z);
              rig.cyanGhostOrb.visible = true;
              rig.cyanGhostOrb.position.set(cSample.x, cSample.y, cSample.z);
            } else {
              rig.redGhostOrb.visible = false;
              rig.cyanGhostOrb.visible = false;
            }
          } else {
            rig.redGhostLine.visible = false;
            rig.cyanGhostLine.visible = false;
            rig.whatIfGhostLine.visible = false;
            rig.mctsPreviewLine.visible = false;
            rig.redGhostOrb.visible = false;
            rig.cyanGhostOrb.visible = false;
          }
        }

        for (const [tid, rig] of trackRigs.entries()) {
          if (!activeTrackIds.has(tid)) {
            rig.group.visible = false;
            rig.groundSelRing.visible = false;
            rig.groundDropLine.visible = false;
            rig.historyLineSolid.visible = false;
            rig.historyLineCoasting.visible = false;
            rig.predLine.visible = false;
            for (const pip of rig.predPips) pip.visible = false;
            rig.mctsPreviewLine.visible = false;
            rig.whatIfGhostLine.visible = false;
            rig.redGhostLine.visible = false;
            rig.cyanGhostLine.visible = false;
            rig.redGhostOrb.visible = false;
            rig.cyanGhostOrb.visible = false;
            rig.multipathGhost.visible = false;
          }
        }

        // Interceptors + Ribbons
        const activeMissileIds = new Set<number>();
        for (const m of snap.interceptors) {
          activeMissileIds.add(m.idx);
          let rig = interceptorRigs.get(m.idx);
          if (!rig) {
            const mesh = new THREE.Mesh(
              new THREE.ConeGeometry(3.2, 16, 8),
              new THREE.MeshBasicMaterial({ color: 0xe5e8eb })
            );
            scene.add(mesh);
            const trail = new THREE.Line(
              makeLineGeometry(120),
              new THREE.LineBasicMaterial({
                color: COLORS.cyan,
                transparent: true,
                opacity: 0.9,
              })
            );
            scene.add(trail);
            rig = { mesh, trail, trailPts: [] };
            interceptorRigs.set(m.idx, rig);
          }

          rig.mesh.visible = true;
          rig.trail.visible = true;
          rig.mesh.position.set(m.pos.x, m.pos.y, m.pos.z);
          (rig.mesh.material as THREE.MeshBasicMaterial).color.setHex(
            m.seekerLocked ? 0xe5e8eb : COLORS.amber
          );

          const dir = new THREE.Vector3(m.vel.x, m.vel.y, m.vel.z);
          if (dir.lengthSq() > 1) {
            dir.normalize();
            rig.mesh.quaternion.setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              dir
            );
          }

          rig.trailPts.push(new THREE.Vector3(m.pos.x, m.pos.y, m.pos.z));
          if (rig.trailPts.length > 120) rig.trailPts.shift();
          const attr = rig.trail.geometry.getAttribute(
            "position"
          ) as THREE.BufferAttribute;
          for (let p = 0; p < rig.trailPts.length; p++) {
            const pt = rig.trailPts[p];
            attr.setXYZ(p, pt.x, pt.y, pt.z);
          }
          attr.needsUpdate = true;
          rig.trail.geometry.setDrawRange(0, rig.trailPts.length);
        }

        for (const [mid, rig] of interceptorRigs.entries()) {
          if (!activeMissileIds.has(mid)) {
            rig.mesh.visible = false;
            rig.trail.visible = false;
            rig.trailPts.length = 0;
          }
        }

        // Ground-Truth BDA Overlay
        const showTruth = layerState.groundTruthBda;
        const activeTruthIds = new Set<number>();
        if (showTruth) {
          for (const tr of snap.truthBda) {
            if (tr.status === 2) continue;
            activeTruthIds.add(tr.idx);
            const trig = getOrCreateTruthRig(tr.idx);
            trig.ghost.visible = true;
            trig.ghost.position.set(tr.pos.x, tr.pos.y, tr.pos.z);

            const est = snap.tracks.find((t) => t.id === tr.idx);
            if (est && est.targetStatusObs !== 2) {
              trig.tether.visible = true;
              const attr = trig.tether.geometry.getAttribute(
                "position"
              ) as THREE.BufferAttribute;
              attr.setXYZ(0, tr.pos.x, tr.pos.y, tr.pos.z);
              attr.setXYZ(1, est.pos.x, est.pos.y, est.pos.z);
              attr.needsUpdate = true;
              trig.tether.geometry.setDrawRange(0, 2);
              trig.tether.computeLineDistances();
            } else {
              trig.tether.visible = false;
            }
          }
        }

        for (const [idx, trig] of truthRigs.entries()) {
          if (!showTruth || !activeTruthIds.has(idx)) {
            trig.ghost.visible = false;
            trig.tether.visible = false;
          }
        }

        // Transient Bursts
        while (burstGroup.children.length > 0) {
          const child = burstGroup.children.pop()!;
          if ((child as THREE.Mesh).geometry)
            (child as THREE.Mesh).geometry.dispose();
          if ((child as THREE.Mesh).material) {
            const mat = (child as THREE.Mesh).material;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else mat.dispose();
          }
        }

        for (const fx of snap.visualEffects) {
          const progress = Math.min(1, fx.ageSec / fx.maxAgeSec);
          if (fx.kind === "CIWS_AIRBURST") {
            const tracerGeom = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(fx.origin.x, fx.origin.y, fx.origin.z),
              new THREE.Vector3(fx.target.x, fx.target.y, fx.target.z),
            ]);
            burstGroup.add(
              new THREE.Line(
                tracerGeom,
                new THREE.LineBasicMaterial({
                  color: 0xfde047,
                  transparent: true,
                  opacity: 1 - progress,
                })
              )
            );
            const cloud = new THREE.Mesh(
              new THREE.SphereGeometry(8 + progress * 28, 12, 10),
              new THREE.MeshBasicMaterial({
                color: fx.hit ? COLORS.amber : COLORS.crimson,
                wireframe: true,
                transparent: true,
                opacity: (1 - progress) * 0.85,
              })
            );
            cloud.position.set(fx.target.x, fx.target.y, fx.target.z);
            burstGroup.add(cloud);
          } else {
            const shock = new THREE.Mesh(
              new THREE.SphereGeometry(
                (fx.kind === "WARHEAD_BLAST" ? 85 : 38) * progress + 6,
                16,
                12
              ),
              new THREE.MeshBasicMaterial({
                color: fx.kind === "WARHEAD_BLAST" ? COLORS.crimson : COLORS.cyan,
                wireframe: true,
                transparent: true,
                opacity: (1 - progress) * 0.9,
              })
            );
            shock.position.set(fx.target.x, fx.target.y, fx.target.z);
            burstGroup.add(shock);
          }
        }

        // Camera POV Controller
        if (pilotTarget) {
          const speed = Math.hypot(pilotTarget.vel.x, pilotTarget.vel.z);
          const forward =
            speed > 1
              ? new THREE.Vector3(pilotTarget.vel.x, 0, pilotTarget.vel.z).normalize()
              : new THREE.Vector3(0, 0, -1);
          const targetPosition = new THREE.Vector3(
            pilotTarget.pos.x,
            pilotTarget.pos.y,
            pilotTarget.pos.z
          );
          const chasePosition = targetPosition
            .clone()
            .addScaledVector(forward, -240);
          chasePosition.y += 86;
          camera.up.set(0, 1, 0);
          camera.position.lerp(chasePosition, 0.16);
          camera.lookAt(
            targetPosition
              .clone()
              .addScaledVector(forward, 85)
              .add(new THREE.Vector3(0, 14, 0))
          );
        } else if (pov !== "OVERVIEW") {
          const sel =
            snap.tracks.find(
              (t) => t.id === selectedTrackRef.current && t.targetStatusObs !== 2
            ) ?? snap.tracks.find((t) => t.targetStatusObs !== 2);

          if (pov === "DRONE_FPV" && sel) {
            const spd = Math.hypot(sel.vel.x, sel.vel.y, sel.vel.z);
            const fwd =
              spd > 1
                ? new THREE.Vector3(sel.vel.x, sel.vel.y, sel.vel.z).normalize()
                : new THREE.Vector3(0, 0, -1);
            camera.position
              .set(sel.pos.x, sel.pos.y, sel.pos.z)
              .addScaledVector(fwd, 1.5);
            const lookPt = camera.position.clone().addScaledVector(fwd, 150);
            camera.up.set(
              Math.max(-0.35, Math.min(0.35, sel.acc.x * 0.02)),
              1,
              0
            );
            camera.lookAt(lookPt);
          } else {
            camera.up.set(0, 1, 0);
            const lookTarget = sel
              ? new THREE.Vector3(sel.pos.x, sel.pos.y, sel.pos.z)
              : new THREE.Vector3(0, 50, 0);

            const effectivePov: CameraPovId =
              pov === "ACTIVE_NODE_BORESIGHT"
                ? ((
                    {
                      RADAR_XTAR3D: "NODE_01",
                      EOIR_HEL_MSU: "NODE_02",
                      ESM_RF_JAMMER: "NODE_03",
                      VLS_SKYKNIGHT: "NODE_04",
                      CIWS_35MM_GUN: "NODE_05",
                      C2_SKYMASTER: "NODE_06",
                    } as Record<NodeId, CameraPovId>
                  )[selectedNodeRef.current] ?? "NODE_02")
                : pov;

            if (effectivePov === "NODE_01") {
              const p = snap.nodes.RADAR_XTAR3D.pos;
              camera.position.set(p.x, p.y + 9, p.z);
              camera.lookAt(lookTarget);
            } else if (effectivePov === "NODE_02") {
              const p = snap.nodes.EOIR_HEL_MSU.pos;
              camera.position.set(p.x, p.y + 13, p.z);
              camera.lookAt(lookTarget);
            } else if (effectivePov === "NODE_03") {
              const p = snap.nodes.ESM_RF_JAMMER.pos;
              camera.position.set(p.x, p.y + 24, p.z);
              camera.lookAt(lookTarget);
            } else if (effectivePov === "NODE_04") {
              const p = snap.nodes.VLS_SKYKNIGHT.pos;
              camera.position.set(p.x + 28, p.y + 15, p.z + 24);
              const activeM = snap.interceptors[0];
              if (activeM) {
                camera.lookAt(activeM.pos.x, activeM.pos.y, activeM.pos.z);
              } else {
                camera.lookAt(lookTarget);
              }
            } else if (effectivePov === "NODE_05") {
              const p = snap.nodes.CIWS_35MM_GUN.pos;
              camera.position.set(p.x, p.y + 12, p.z);
              camera.lookAt(lookTarget);
            } else if (effectivePov === "NODE_06") {
              const p = snap.nodes.C2_SKYMASTER.pos;
              camera.position.set(p.x + 35, p.y + 120, p.z + 45);
              camera.lookAt(lookTarget);
            }
          }
        } else {
          camera.up.set(0, 1, 0);
        }
      }

      if (opticalPass) {
        opticalPass.uniforms.uTime.value = elapsed;
        opticalPass.uniforms.uMode.value =
          opticalModeRef.current === "FLIR_LWIR"
            ? 1
            : opticalModeRef.current === "NVG_PHOSPHOR"
              ? 2
              : 0;
      }

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, viewportW, viewportH);
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      // Dynamic Scissored PiP Targeting Pod synced to pipLayout corner & expand/minimize
      const pip = pipLayoutRef.current;
      const pipCapMs = perfTierRef.current >= 4 ? 1000 / 15 : 0;
      if (
        !pip.minimized &&
        pip.mode !== "OFF" &&
        snap &&
        viewportW >= 640 &&
        viewportH >= 360 &&
        (pipCapMs === 0 || nowMs - lastPipRenderMs >= pipCapMs)
      ) {
        lastPipRenderMs = nowMs;
        const sel =
          snap.tracks.find(
            (t) => t.id === selectedTrackRef.current && t.targetStatusObs !== 2
          ) ?? snap.tracks.find((t) => t.targetStatusObs !== 2);

        if (pip.mode === "DRONE_FPV" && sel) {
          const spd = Math.hypot(sel.vel.x, sel.vel.y, sel.vel.z);
          const fwd =
            spd > 1
              ? new THREE.Vector3(sel.vel.x, sel.vel.y, sel.vel.z).normalize()
              : new THREE.Vector3(0, 0, -1);
          pipCamera.position
            .set(sel.pos.x, sel.pos.y, sel.pos.z)
            .addScaledVector(fwd, 2.0);
          pipCamera.lookAt(pipCamera.position.clone().addScaledVector(fwd, 150));
          pipCamera.up.set(
            Math.max(-0.35, Math.min(0.35, sel.acc.x * 0.02)),
            1,
            0
          );
        } else {
          pipCamera.up.set(0, 1, 0);
          const boresightNode =
            snap.nodes[selectedNodeRef.current] ?? snap.nodes.EOIR_HEL_MSU;
          pipCamera.position.set(
            boresightNode.pos.x,
            boresightNode.pos.y + 4.0,
            boresightNode.pos.z
          );
          if (sel) {
            pipCamera.lookAt(sel.pos.x, sel.pos.y, sel.pos.z);
          } else {
            pipCamera.lookAt(0, 60, 0);
          }
        }

        const pipW = pip.expanded ? 480 : 320;
        const pipH = pip.expanded ? 270 : 180;
        const rightMargin = 16;
        const leftMargin = 64; // Clear 48px left rail + 16px
        const topMargin = 52; // Clear 4px strip + 36px navbar + 12px
        const bottomMargin = 88; // Clear dock

        const pipX =
          pip.corner === "bottom-left" || pip.corner === "top-left"
            ? leftMargin
            : Math.max(leftMargin, viewportW - pipW - rightMargin);
        const pipY =
          pip.corner === "top-left" || pip.corner === "top-right"
            ? Math.max(bottomMargin, viewportH - pipH - topMargin)
            : bottomMargin;

        renderer.setViewport(pipX, pipY, pipW, pipH);
        renderer.setScissor(pipX, pipY, pipW, pipH);
        renderer.setScissorTest(true);
        renderer.clearDepth();
        renderer.render(scene, pipCamera);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewportW, viewportH);
      }
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener(
        "webglcontextrestored",
        handleContextRestored
      );
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("contextmenu", handleContextMenu);
      for (const tex of spriteTextures.values()) tex.dispose();
      composer?.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [snapshotRef]);

  const effectiveHudPov: CameraPovId =
    cameraPov === "ACTIVE_NODE_BORESIGHT"
      ? ((
          {
            RADAR_XTAR3D: "NODE_01",
            EOIR_HEL_MSU: "NODE_02",
            ESM_RF_JAMMER: "NODE_03",
            VLS_SKYKNIGHT: "NODE_04",
            CIWS_35MM_GUN: "NODE_05",
            C2_SKYMASTER: "NODE_06",
          } as Record<NodeId, CameraPovId>
        )[selectedNodeId] ?? "NODE_02")
      : cameraPov;

  const isNightLwir = effectiveHudPov === "NODE_02" && timeOfDay === 2;
  const selectedSnapTrack = selectedTrack ?? null;
  const radarOccluded =
    selectedSnapTrack &&
    isLosOccludedTs(
      {
        x: nodes.RADAR_XTAR3D.pos.x,
        y: nodes.RADAR_XTAR3D.pos.y + 9,
        z: nodes.RADAR_XTAR3D.pos.z,
      },
      selectedSnapTrack.pos
    );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none overflow-hidden bg-[var(--bg-canvas)]"
      data-testid="tactical-arena-canvas"
    >
      {isNightLwir && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-emerald-500/10 mix-blend-screen"
        />
      )}

      {marqueeBox && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-10 border border-[var(--border-active)] bg-[#4C90F0]/15"
          style={{
            left: marqueeBox.x,
            top: marqueeBox.y,
            width: marqueeBox.w,
            height: marqueeBox.h,
          }}
        />
      )}

      {pilotedTrackId !== null && (
        <div className="pointer-events-none absolute left-[var(--chrome-overlay-left)] right-[var(--chrome-overlay-right)] top-[420px] z-30 flex justify-center px-2">
          <section
            className="gotham-glass pointer-events-auto flex w-full max-w-[460px] flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[2px] border border-[var(--accent-caution-stroke)] px-3 py-2"
            data-testid="pilot-hud"
            role="region"
            aria-label="Pilot flight status"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] font-semibold text-[var(--accent-caution-text)]">
                THIRD-PERSON PILOT · {formatTrackLabel(pilotedTrackId)}
              </div>
              <div className="text-[10px] text-[var(--text-secondary)]">
                SPD {pilotFlightStatus === null ? "—" : formatNumberIn(pilotFlightStatus.speedMps)} M/S
                <span aria-hidden="true"> · </span>
                ALT {pilotFlightStatus === null ? "—" : formatNumberIn(pilotFlightStatus.altitudeM)} M
                <span className="ml-2 font-mono text-[var(--text-tertiary)]">
                  W/S SPEED · A/D TURN · Q/E ALT · ESC EXIT
                </span>
              </div>
            </div>
            <button
              type="button"
              className="shrink-0 rounded-[2px] border border-[var(--accent-hostile-stroke)] bg-[var(--surface-card)] px-2.5 py-1 text-[10px] font-semibold text-[var(--accent-hostile-text)] hover:bg-[var(--surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--border-active)]"
              aria-label={`Exit pilot mode for ${formatTrackLabel(pilotedTrackId)}`}
              data-testid="pilot-stop-button"
              onClick={onStopPiloting}
            >
              EXIT PILOT
            </button>
          </section>
        </div>
      )}

      {cameraPov === "DRONE_FPV" && selectedSnapTrack && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center">
          <div className="gotham-glass rounded-[2px] border border-[var(--accent-caution-stroke)] px-3 py-1.5 text-center text-[12px] font-semibold">
            <div className="text-[var(--accent-predict-text)]">
              FPV NOSE-CAM · {formatTrackLabel(selectedSnapTrack.id)}
            </div>
            {selectedSnapTrack.radarDetected && (
              <div className="text-[var(--accent-hostile-text)]">
                ▲ RWR LOCK: X-TAR3D ({selectedSnapTrack.snrDb.toFixed(1)} dB)
              </div>
            )}
          </div>
        </div>
      )}

      {effectiveHudPov === "NODE_01" && (
        <div className="pointer-events-none absolute left-16 top-14 z-10 gotham-glass rounded-[2px] px-2.5 py-1 text-[12px]">
          <div className="font-semibold text-[var(--accent-predict-text)]">
            NODE-01 X-TAR3D BORESIGHT
          </div>
          <div
            className={
              radarOccluded
                ? "text-[var(--accent-caution-text)]"
                : "text-[var(--accent-civil-text)]"
            }
          >
            {radarOccluded ? "◆ TERRAIN OCCLUDED" : "● LOS CLEAR"}
          </div>
        </div>
      )}

      {effectiveHudPov === "NODE_05" && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center">
          <div
            className={`gotham-glass rounded-[2px] px-3 py-1 text-[12px] font-semibold ${
              forecast.collateralHouseId >= 0
                ? "text-[var(--accent-caution-text)]"
                : "text-[var(--accent-civil-text)]"
            }`}
          >
            {forecast.collateralHouseId >= 0
              ? `◆ ROE LOCK · HOUSE-${String(forecast.collateralHouseId).padStart(2, "0")} BACKSTOP`
              : "● CIWS BACKSTOP CLEAR"}
          </div>
        </div>
      )}
    </div>
  );
}
