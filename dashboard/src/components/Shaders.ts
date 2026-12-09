import * as THREE from "three";

export type OpticalShaderMode = "TACTICAL" | "FLIR_LWIR" | "NVG_PHOSPHOR";

/**
 * Custom GLSL Terrain Viewshed Shader:
 * Renders elevation contours and hatched amber radar-blind shadow zones wherever
 * ridges occlude line-of-sight from NODE-01 X-TAR3D Radar (0, 8.5, 0).
 */
export function createViewshedTerrainMaterial(isDay: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRadarPos: { value: new THREE.Vector3(0, 8.5, 0) },
      uRadarOnline: { value: 1.0 },
      uIsDay: { value: isDay ? 1.0 : 0.0 },
      uViewshedOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying float vElev;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vElev = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uRadarPos;
      uniform float uRadarOnline;
      uniform float uIsDay;
      uniform float uViewshedOpacity;
      varying vec3 vWorldPos;
      varying float vElev;

      float terrainHeightGlsl(vec2 xz) {
        float rFob = length(xz);
        float s = clamp((rFob - 185.0) / (440.0 - 185.0), 0.0, 1.0);
        s = s * s * (3.0 - 2.0 * s);
        if (s <= 0.0) return 0.0;
        float wave = 38.0 * sin(0.0052 * xz.x) * cos(0.0052 * xz.y)
                   + 22.0 * cos(0.0088 * xz.x + 0.0041 * xz.y) + 18.0;
        return s * max(0.0, wave);
      }

      bool isShadowedFromRadar(vec3 targetPt) {
        for (int i = 1; i < 12; i++) {
          float t = float(i) / 12.0;
          vec3 pt = mix(uRadarPos, targetPt + vec3(0.0, 2.0, 0.0), t);
          if (pt.y < terrainHeightGlsl(pt.xz) + 0.5) {
            return true;
          }
        }
        return false;
      }

      void main() {
        float tNorm = clamp(vElev / 78.0, 0.0, 1.0);
        vec3 plateauDay = vec3(0.11, 0.22, 0.21);
        vec3 ridgeDay = vec3(0.32, 0.37, 0.30);
        vec3 plateauNight = vec3(0.04, 0.09, 0.13);
        vec3 ridgeNight = vec3(0.14, 0.21, 0.27);

        vec3 baseCol = mix(
          mix(plateauNight, plateauDay, uIsDay),
          mix(ridgeNight, ridgeDay, uIsDay),
          tNorm
        );

        // Topographic contour isolines every 10m
        float contour = abs(fract(vElev * 0.1) - 0.5);
        float contourLine = 1.0 - smoothstep(0.02, 0.06, contour);
        baseCol = mix(baseCol, baseCol + vec3(0.08, 0.16, 0.20), contourLine * 0.45);

        // Radar shadow hatched amber (#EC9A3C) viewshed zone so it is never confused with hostile red
        float rDist = length(vWorldPos.xz);
        if (uViewshedOpacity > 0.01 && uRadarOnline > 0.5 && rDist > 195.0 && isShadowedFromRadar(vWorldPos)) {
          float hatch = step(0.45, fract((vWorldPos.x + vWorldPos.z) * 0.045));
          baseCol = mix(baseCol, vec3(0.925, 0.604, 0.235), (0.28 + 0.24 * hatch) * clamp(uViewshedOpacity, 0.0, 1.0));
        }

        gl_FragColor = vec4(baseCol, 1.0);
      }
    `,
  });
}

/**
 * Single Post-Processing Optical Mode ShaderPass supporting:
 *   0 = TACTICAL (HDR pass-through),
 *   1 = FLIR LWIR (ironbow / white-hot thermal palette),
 *   2 = NVG PHOSPHOR (monochrome phosphor green + subtle vignette + grain)
 */
export const OpticalModePostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uMode: { value: 0 }, // 0=TACTICAL, 1=FLIR_LWIR, 2=NVG_PHOSPHOR
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform int uMode;
    uniform float uTime;
    varying vec2 vUv;

    float rand2(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      if (uMode == 0) {
        gl_FragColor = texel;
        return;
      }

      float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
      if (uMode == 1) {
        // FLIR LWIR Thermal Ironbow / White-Hot ramp
        vec3 cold = vec3(0.05, 0.07, 0.18);
        vec3 mid = vec3(0.78, 0.22, 0.12);
        vec3 hot = vec3(1.0, 0.96, 0.72);
        vec3 therm = lum < 0.45
          ? mix(cold, mid, lum / 0.45)
          : mix(mid, hot, (lum - 0.45) / 0.55);
        gl_FragColor = vec4(therm, texel.a);
        return;
      }

      // NVG Green Phosphor + Grain + Vignette
      float noise = (rand2(vUv) - 0.5) * 0.08;
      float dCenter = distance(vUv, vec2(0.5, 0.5));
      float vig = smoothstep(0.85, 0.28, dCenter);
      float g = clamp((lum * 1.35 + noise) * vig, 0.0, 1.0);
      gl_FragColor = vec4(g * 0.18, g * 1.0, g * 0.36, texel.a);
    }
  `,
};
