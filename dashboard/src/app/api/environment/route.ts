import { NextResponse } from "next/server";
import { EnvironmentFeedSchema, type CivilAircraft } from "@/engine/schemas";

// Raipur / Bhilai Sector Datum (Section 3.1: 21.2514°N, 81.6296°E)
const REF_LAT = 21.2514;
const REF_LON = 81.6296;

const FALLBACK_CIVIL_AIRCRAFT: CivilAircraft[] = [
  {
    icao24: "8014A2",
    callsign: "AIC652",
    x: -3400,
    y: 2650,
    z: -2200,
    vx: 165,
    vz: 68,
    altitudeM: 2650,
    speedMps: 178,
  },
  {
    icao24: "8009F1",
    callsign: "IGO418",
    x: 3900,
    y: 3400,
    z: 1800,
    vx: -195,
    vz: -52,
    altitudeM: 3400,
    speedMps: 202,
  },
];

function wmoToFog(code: number | undefined, humidityPct: number): number {
  if (code !== undefined && (code === 45 || code === 48)) return 0.78;
  if (code !== undefined && code >= 61 && code <= 82) return 0.48;
  if (humidityPct >= 88) return 0.36;
  return Math.max(0.06, Math.min(0.45, (humidityPct - 35) / 140));
}

export async function GET() {
  let temperatureC = 24.5;
  let humidityPct = 62;
  let windSpeedMps = 4.2;
  let windDirDeg = 240;
  let fogDensity = 0.14;
  let weatherSource: "open-meteo" | "raipur-fallback" = "raipur-fallback";

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${REF_LAT}&longitude=${REF_LON}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,weather_code&wind_speed_unit=ms`,
      { signal: AbortSignal.timeout(2000), cache: "no-store" }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          weather_code?: number;
        };
      };
      if (json.current) {
        temperatureC = Number(json.current.temperature_2m ?? temperatureC);
        humidityPct = Math.max(0, Math.min(100, Number(json.current.relative_humidity_2m ?? humidityPct)));
        windSpeedMps = Math.max(0, Number(json.current.wind_speed_10m ?? windSpeedMps));
        windDirDeg = ((Number(json.current.wind_direction_10m ?? windDirDeg) % 360) + 360) % 360;
        fogDensity = wmoToFog(json.current.weather_code, humidityPct);
        weatherSource = "open-meteo";
      }
    }
  } catch {
    // Deterministic cached Raipur sector weather fallback
  }

  let civilAircraft: CivilAircraft[] = FALLBACK_CIVIL_AIRCRAFT;
  let adsbSource: "adsb-lol" | "raipur-replay-fallback" = "raipur-replay-fallback";

  try {
    const res = await fetch(
      `https://api.adsb.lol/v2/point/${REF_LAT}/${REF_LON}/40`,
      { signal: AbortSignal.timeout(2000), cache: "no-store" }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        ac?: Array<{
          hex?: string;
          flight?: string;
          lat?: number;
          lon?: number;
          alt_baro?: number | string;
          gs?: number;
          track?: number;
        }>;
      };
      const parsedAc = (json.ac ?? [])
        .filter((a) => typeof a.lat === "number" && typeof a.lon === "number")
        .slice(0, 3)
        .map((a, idx) => {
          const dxM = ((a.lon! - REF_LON) * 103000) / 8;
          const dzM = ((a.lat! - REF_LAT) * 111000) / 8;
          const speedMps = Math.max(90, Number(a.gs ?? 320) * 0.514444);
          const hdgRad = ((Number(a.track ?? 90) - 90) * Math.PI) / 180;
          const altRaw = typeof a.alt_baro === "number" ? a.alt_baro * 0.3048 : 2800;
          const altitudeM = Math.max(900, Math.min(4800, altRaw));
          return {
            icao24: (a.hex ?? `IFF${idx}`).trim().slice(0, 12),
            callsign: (a.flight ?? `CIVIL-${idx + 1}`).trim().slice(0, 12) || `CIVIL-${idx + 1}`,
            x: Math.max(-4500, Math.min(4500, dxM)),
            y: altitudeM,
            z: Math.max(-4500, Math.min(4500, dzM)),
            vx: Math.cos(hdgRad) * speedMps,
            vz: Math.sin(hdgRad) * speedMps,
            altitudeM,
            speedMps,
          };
        });
      if (parsedAc.length > 0) {
        civilAircraft = parsedAc;
        adsbSource = "adsb-lol";
      }
    }
  } catch {
    // Recorded Raipur commercial airspace fallback
  }

  const payload = EnvironmentFeedSchema.parse({
    locationName: "Raipur / Bhilai Sector (21.25°N, 81.63°E)",
    temperatureC,
    humidityPct,
    windSpeedMps,
    windDirDeg,
    fogDensity,
    weatherSource,
    adsbSource,
    civilAircraft,
    fetchedAtIso: new Date().toISOString(),
  });

  return NextResponse.json(payload);
}
