"use client";

import * as THREE from "three";
import { MIL_STD_2525D_SPEC } from "@/types/v51";

export type MilStdAffiliation =
  | "HOSTILE"
  | "FRIENDLY"
  | "CIVIL"
  | "NEUTRAL"
  | "UNKNOWN";

export function getMilStdSpec(affiliation: MilStdAffiliation) {
  return MIL_STD_2525D_SPEC[affiliation];
}

export function getAffiliationForTrack(track: {
  iffConfirmed?: boolean;
  opticalBirdHint?: boolean;
  confirmedHits: number;
  status: string;
}): MilStdAffiliation {
  if (track.iffConfirmed) return "CIVIL";
  if (track.opticalBirdHint) return "NEUTRAL";
  if (track.confirmedHits < 3 && track.status === "TENTATIVE") return "UNKNOWN";
  return "HOSTILE";
}

/**
 * Authoritative MIL-STD-2525D inline SVG symbol with paired non-color inner glyph.
 * Distinguishable in grayscale / deuteranopia / protanopia purely by frame + inner glyph.
 */
export function MilStdGlyph({
  affiliation,
  size = 18,
  dotted = false,
  className = "",
}: {
  affiliation: MilStdAffiliation;
  size?: number;
  dotted?: boolean;
  className?: string;
}) {
  const spec = getMilStdSpec(affiliation);
  const strokeDasharray = dotted ? "2.5 2" : undefined;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      data-milstd-affiliation={affiliation}
      data-milstd-frame={spec.frame}
    >
      {affiliation === "HOSTILE" && (
        <>
          <polygon
            points="12,2 22,12 12,22 2,12"
            fill="rgba(231, 106, 110, 0.16)"
            stroke={spec.strokeColor}
            strokeWidth="2"
            strokeDasharray={strokeDasharray}
          />
          <polygon points="12,7 16.5,15.5 7.5,15.5" fill={spec.textColor} />
        </>
      )}

      {affiliation === "FRIENDLY" && (
        <>
          <rect
            x="3"
            y="5"
            width="18"
            height="14"
            rx="1.5"
            fill="rgba(76, 144, 240, 0.16)"
            stroke={spec.strokeColor}
            strokeWidth="2"
            strokeDasharray={strokeDasharray}
          />
          <rect x="9" y="9" width="6" height="6" fill={spec.textColor} />
        </>
      )}

      {affiliation === "CIVIL" && (
        <>
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="rgba(50, 164, 103, 0.16)"
            stroke={spec.strokeColor}
            strokeWidth="2"
            strokeDasharray={strokeDasharray}
          />
          <circle cx="12" cy="12" r="3.6" fill={spec.textColor} />
        </>
      )}

      {affiliation === "NEUTRAL" && (
        <>
          <rect
            x="4"
            y="4"
            width="16"
            height="16"
            fill="rgba(50, 164, 103, 0.16)"
            stroke={spec.strokeColor}
            strokeWidth="2"
            strokeDasharray={strokeDasharray}
          />
          <circle cx="12" cy="12" r="3.4" fill={spec.textColor} />
        </>
      )}

      {affiliation === "UNKNOWN" && (
        <>
          <path
            d="M12 2 C15 2, 16.5 4.5, 16.5 6.5 C18.5 6.5, 22 8.5, 22 12 C22 15.5, 18.5 17.5, 16.5 17.5 C16.5 19.5, 15 22, 12 22 C9 22, 7.5 19.5, 7.5 17.5 C5.5 17.5, 2 15.5, 2 12 C2 8.5, 5.5 6.5, 7.5 6.5 C7.5 4.5, 9 2, 12 2 Z"
            fill="rgba(236, 154, 60, 0.16)"
            stroke={spec.strokeColor}
            strokeWidth="1.8"
            strokeDasharray={strokeDasharray}
          />
          <rect x="9" y="9" width="6" height="6" fill={spec.textColor} />
        </>
      )}
    </svg>
  );
}

/**
 * Generates a crisp 64x64 CanvasTexture for Three.js MIL-STD-2525D map billboards.
 */
export function createMilStdSpriteTexture(
  affiliation: MilStdAffiliation,
  selected = false
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const spec = getMilStdSpec(affiliation);
  ctx.clearRect(0, 0, 64, 64);

  if (selected) {
    ctx.beginPath();
    ctx.arc(32, 32, 29, 0, Math.PI * 2);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.strokeStyle = spec.strokeColor;
  ctx.fillStyle = "rgba(17, 20, 24, 0.85)";
  ctx.lineWidth = 3.5;

  if (affiliation === "HOSTILE") {
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(56, 32);
    ctx.lineTo(32, 56);
    ctx.lineTo(8, 32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textColor;
    ctx.beginPath();
    ctx.moveTo(32, 19);
    ctx.lineTo(43, 40);
    ctx.lineTo(21, 40);
    ctx.closePath();
    ctx.fill();
  } else if (affiliation === "FRIENDLY") {
    ctx.beginPath();
    ctx.rect(10, 14, 44, 36);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textColor;
    ctx.fillRect(24, 24, 16, 16);
  } else if (affiliation === "CIVIL") {
    ctx.beginPath();
    ctx.arc(32, 32, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textColor;
    ctx.beginPath();
    ctx.arc(32, 32, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (affiliation === "NEUTRAL") {
    ctx.beginPath();
    ctx.rect(12, 12, 40, 40);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textColor;
    ctx.beginPath();
    ctx.arc(32, 32, 8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Quatrefoil Unknown
    ctx.beginPath();
    ctx.arc(32, 20, 12, 0, Math.PI * 2);
    ctx.arc(44, 32, 12, 0, Math.PI * 2);
    ctx.arc(32, 44, 12, 0, Math.PI * 2);
    ctx.arc(20, 32, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textColor;
    ctx.fillRect(24, 24, 16, 16);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
