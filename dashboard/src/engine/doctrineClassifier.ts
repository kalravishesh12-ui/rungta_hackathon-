import weightsJson from "./doctrineWeights.json";
import type { ClassifyRequest, RaidDoctrine } from "./schemas";

interface LinearLayerWeights {
  weight: number[][];
  bias: number[];
}

const CLASSES = weightsJson.classes as RaidDoctrine[];
const LAYERS = weightsJson.layers as LinearLayerWeights[];

export function encodeDoctrineFeatures(input: ClassifyRequest): number[] {
  return [
    Math.min(input.rangeM / 10000.0, 2.0),
    Math.min(input.speedMps / 300.0, 2.0),
    Math.min(input.altitudeM / 5000.0, 3.0),
    Math.min((input.closingSpeedMps ?? input.speedMps * 0.85) / 300.0, 2.0),
    Math.min(input.rcsM2 / 10.0, 5.0),
    Math.min(Math.log1p(Math.max(0, input.rfWatts)) / 5.0, 1.5),
    Math.max(-0.5, Math.min(input.snrDb / 40.0, 2.0)),
    Math.max(0, Math.min(1, input.maneuverProbability)),
    Math.min((input.acousticHz ?? (input.rfWatts === 0 && !input.iffTransponder ? 148 : 0)) / 200.0, 1.5),
    input.terrainMasked ? 1.0 : 0.0,
    input.iffTransponder ? 1.0 : 0.0,
    Math.min((input.radialAccelMps2 ?? input.maneuverProbability * 12) / 30.0, 1.5),
  ];
}

/**
 * Deterministic TypeScript fallback executing the exact PyTorch-trained 12-feature
 * RaidIntentMLP weights exported alongside raid_intent.onnx.
 */
export function classifyDoctrineDeterministic(input: ClassifyRequest): {
  doctrine: RaidDoctrine;
  confidence: number;
  probabilities: Record<RaidDoctrine, number>;
} {
  let vec = encodeDoctrineFeatures(input);

  for (let l = 0; l < LAYERS.length; l++) {
    const layer = LAYERS[l];
    const nextVec = new Array<number>(layer.bias.length);
    for (let o = 0; o < layer.bias.length; o++) {
      let sum = layer.bias[o];
      const wRow = layer.weight[o];
      for (let i = 0; i < wRow.length; i++) {
        sum += wRow[i] * vec[i];
      }
      nextVec[o] = l < LAYERS.length - 1 ? Math.max(0, sum) : sum;
    }
    vec = nextVec;
  }

  const maxLogit = Math.max(...vec);
  const exps = vec.map((v) => Math.exp(v - maxLogit));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;

  const probabilities = {} as Record<RaidDoctrine, number>;
  let bestIdx = 0;
  let bestProb = -1;

  for (let i = 0; i < CLASSES.length; i++) {
    const p = Number((exps[i] / sumExp).toFixed(4));
    probabilities[CLASSES[i]] = p;
    if (p > bestProb) {
      bestProb = p;
      bestIdx = i;
    }
  }

  return {
    doctrine: CLASSES[bestIdx],
    confidence: probabilities[CLASSES[bestIdx]],
    probabilities,
  };
}
