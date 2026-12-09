const INR_INTEGER_FORMATTER = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const EN_IN_INT_FORMATTER = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const EN_IN_ONE_DEC_FORMATTER = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const EN_IN_TWO_DEC_FORMATTER = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatInr(amount: number): string {
  if (!Number.isFinite(amount)) return "₹0";
  return INR_INTEGER_FORMATTER.format(Math.round(amount));
}

export function formatInrCompact(amount: number): string {
  if (!Number.isFinite(amount)) return "₹0";
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (abs >= 1e7) {
    return `${sign}₹${EN_IN_TWO_DEC_FORMATTER.format(abs / 1e7)} Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${EN_IN_ONE_DEC_FORMATTER.format(abs / 1e5)} L`;
  }
  if (abs >= 1e3) {
    return `${sign}₹${EN_IN_ONE_DEC_FORMATTER.format(abs / 1e3)} k`;
  }
  return `${sign}₹${EN_IN_INT_FORMATTER.format(Math.round(abs))}`;
}

export function formatNumberIn(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "0";
  if (decimals <= 0) return EN_IN_INT_FORMATTER.format(Math.round(value));
  if (decimals === 1) return EN_IN_ONE_DEC_FORMATTER.format(value);
  if (decimals === 2) return EN_IN_TWO_DEC_FORMATTER.format(value);
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(fraction: number, decimals = 1): string {
  if (!Number.isFinite(fraction)) return "0%";
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return `${formatNumberIn(pct, decimals)}%`;
}

export function formatDistanceM(meters: number): string {
  if (!Number.isFinite(meters)) return "0 m";
  const abs = Math.abs(meters);
  const sign = meters < 0 ? "-" : "";
  if (abs >= 1000) {
    return `${sign}${EN_IN_TWO_DEC_FORMATTER.format(abs / 1000)} km`;
  }
  return `${sign}${EN_IN_INT_FORMATTER.format(Math.round(abs))} m`;
}

export function formatSpeedMps(mps: number): string {
  if (!Number.isFinite(mps)) return "0.0 m/s";
  return `${EN_IN_ONE_DEC_FORMATTER.format(Math.max(0, mps))} m/s`;
}

export function formatCountdownSec(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0.0 s";
  return `${EN_IN_ONE_DEC_FORMATTER.format(Math.max(0, seconds))} s`;
}

export function formatSimOffsetSec(offsetSec: number): string {
  if (!Number.isFinite(offsetSec) || Math.abs(offsetSec) < 0.05) {
    return "NOW";
  }
  const sign = offsetSec > 0 ? "+" : "-";
  return `${sign}${EN_IN_ONE_DEC_FORMATTER.format(Math.abs(offsetSec))}s`;
}

export function formatSimTime(simTimeSec: number): string {
  if (!Number.isFinite(simTimeSec)) return "T+0.0s";
  return `T+${EN_IN_ONE_DEC_FORMATTER.format(Math.max(0, simTimeSec))}s`;
}

export function formatIsoTimeUtc(iso: string): string {
  if (!iso) return "--";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return "--";
  const d = new Date(parsed);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}Z`;
}

export function formatWgs84(
  lat: number,
  lon: number,
  haeMeters?: number
): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "--";
  const latHem = lat >= 0 ? "N" : "S";
  const lonHem = lon >= 0 ? "E" : "W";
  const base = `${Math.abs(lat).toFixed(4)}°${latHem}, ${Math.abs(lon).toFixed(4)}°${lonHem}`;
  if (typeof haeMeters === "number" && Number.isFinite(haeMeters)) {
    return `${base} · ${formatNumberIn(Math.round(haeMeters))} m HAE`;
  }
  return base;
}

export function formatTrackLabel(trackId: number): string {
  const num = Number.isFinite(trackId) ? Math.max(0, Math.floor(trackId)) + 1 : 1;
  return `TRK-${String(num).padStart(2, "0")}`;
}

export function formatHouseLabel(houseId: number): string {
  const num = Number.isFinite(houseId) ? Math.max(0, Math.floor(houseId)) : 0;
  return `HOUSE-${String(num).padStart(2, "0")}`;
}
