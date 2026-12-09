"use client";

import {
  Checkbox,
  SegmentedControl,
  Slider,
  Tooltip,
  Tree,
  type TreeNodeInfo,
} from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import type { LayerOpacityState } from "@/components/TacticalArena";
import type { LayerVisibilityState, OpticalShaderMode } from "@/types/v51";

export interface LayersDrawerProps {
  layerOpacity: LayerOpacityState;
  cameraLocked: boolean;
  onChangeLayerOpacity: (key: keyof LayerOpacityState, val: number) => void;
}

interface LayerRowSpec {
  id: keyof LayerVisibilityState;
  label: string;
  info: string;
  opacityKey?: keyof LayerOpacityState;
}

const LAYER_SPECS: readonly LayerRowSpec[] = [
  {
    id: "viewshedShadow",
    label: "Viewshed shadows (Amber)",
    info: "Amber hatched terrain occlusion polygons from NODE-01 X-TAR3D.",
    opacityKey: "viewshed",
  },
  {
    id: "beliefClouds",
    label: "Particle clouds (2,048-SIR)",
    info: "Blue Bayesian belief cloud (opacity capped at 55% for terrain clarity).",
    opacityKey: "particles",
  },
  {
    id: "predictedPaths",
    label: "Ghost futures & MCTS",
    info: "Dashed blue 15s predicted trajectories with 5s pips & MCTS rollouts.",
    opacityKey: "ghostFutures",
  },
  {
    id: "historyTrails",
    label: "30s track history trails",
    info: "Fading historical paths; dotted during coasting/sensor-lost intervals.",
  },
  {
    id: "radarCones",
    label: "Radar sweep wedge",
    info: "60 rpm volumetric scan beam from NODE-01.",
  },
  {
    id: "civilianHouses",
    label: "Civilian ROE keep-out (14)",
    info: "14 perimeter houses protected by CIWS ballistic backstop ROE lock.",
  },
  {
    id: "civilTraffic",
    label: "Civil ADS-B IFF corridor",
    info: "Green circle ● friendly Mode-S airliners (weapons locked).",
  },
  {
    id: "groundTruthBda",
    label: "BDA Truth overlay [T]",
    info: "Reveals isolated C++ truth_buffer wireframes vs EKF estimates.",
  },
  {
    id: "declutterLabels",
    label: "Auto-declutter (>40 objects)",
    info: "Suppresses non-top-5 markers when track density exceeds 40.",
  },
];

export function LayersDrawer({
  layerOpacity,
  cameraLocked,
  onChangeLayerOpacity,
}: LayersDrawerProps) {
  const layers = useC2Store((s) => s.layers);
  const toggleLayer = useC2Store((s) => s.toggleLayer);
  const opticalMode = useC2Store((s) => s.opticalMode);
  const setOpticalMode = useC2Store((s) => s.setOpticalMode);
  const cameraPov = useC2Store((s) => s.cameraPov);
  const setCameraPov = useC2Store((s) => s.setCameraPov);
  const treeNodes: TreeNodeInfo[] = LAYER_SPECS.map((spec) => ({
    id: spec.id,
    label: (
      <div
        className="flex flex-col gap-1 py-0.5 pr-1"
      >
        <div className="flex items-center justify-between gap-2">
          <Checkbox
            checked={layers[spec.id]}
            onChange={() => toggleLayer(spec.id)}
            label={spec.label}
            className="!mb-0 !text-[12px] !text-[var(--text-primary)]"
          />
          <Tooltip content={spec.info} placement="right">
            <span
              tabIndex={0}
              aria-label={`Info about ${spec.label}`}
              className="cursor-help px-1 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            >
              ⓘ
            </span>
          </Tooltip>
        </div>
        {spec.opacityKey && (
          <div className="pl-6 pr-2">
            <Slider
              min={0.1}
              max={1}
              stepSize={0.05}
              labelStepSize={0.9}
              value={layerOpacity[spec.opacityKey]}
              onChange={(val) => onChangeLayerOpacity(spec.opacityKey!, val)}
              labelRenderer={(v) => `${Math.round(v * 100)}%`}
              handleHtmlProps={{ "aria-label": `${spec.label} opacity` }}
            />
          </div>
        )}
      </div>
    ),
  }));

  const normalizedCam =
    cameraPov === "OVERVIEW" || cameraPov === "DRONE_FPV"
      ? cameraPov
      : "ACTIVE_NODE_BORESIGHT";

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="label-micro mb-1.5">Spatial Layers</div>
        <Tree contents={treeNodes} className="!bg-transparent" />
      </div>

      <div>
        <div className="label-micro mb-1.5">Optical Shader</div>
        <SegmentedControl
          fill
          small
          value={opticalMode}
          onValueChange={(val) => setOpticalMode(val as OpticalShaderMode)}
          options={[
            { label: "TACTICAL", value: "TACTICAL" },
            { label: "FLIR", value: "FLIR_LWIR" },
            { label: "NVG", value: "NVG_PHOSPHOR" },
          ]}
        />
      </div>

      <div>
        <div className="label-micro mb-1.5">Camera Mode</div>
        <SegmentedControl
          fill
          small
          disabled={cameraLocked}
          value={normalizedCam}
          onValueChange={(val) =>
            setCameraPov(val as "OVERVIEW" | "DRONE_FPV" | "ACTIVE_NODE_BORESIGHT")
          }
          options={[
            { label: "OVERVIEW", value: "OVERVIEW" },
            { label: "FPV [V]", value: "DRONE_FPV" },
            { label: "NODE [N]", value: "ACTIVE_NODE_BORESIGHT" },
          ]}
        />
        {cameraLocked && (
          <p className="m-0 mt-1.5 text-[10px] text-[var(--text-tertiary)]">
            Camera mode is held while piloting.
          </p>
        )}
      </div>
    </div>
  );
}
