"use client";

import { useState, type ChangeEvent, type DragEvent } from "react";
import { DroneRfPolarRowSchema, type DroneRfPolarRow } from "@/engine/schemas";

const SAMPLE_DRONERF_CSV = `timestamp,trackId,rangeM,azRad,elRad,snrDb,rfPowerW,acousticHz
0.05,0,2150,2.11,0.16,24.2,2.4,132
0.10,1,1920,1.18,0.19,22.8,0.0,158
0.15,2,2380,-0.62,0.18,21.5,1.9,144
0.20,3,890,0.78,0.21,11.2,0.0,0
0.25,4,1480,-2.05,0.14,19.4,0.0,164`;

export function parseDroneRfCsvText(text: string): DroneRfPolarRow[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const header = lines[0].toLowerCase().replace(/\s+/g, "");
  if (!header.includes("rangem") || !header.includes("azrad")) {
    return null;
  }
  const cols = lines[0].split(",").map((c) => c.trim());
  const rows: DroneRfPolarRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(",");
    const rec: Record<string, number> = {};
    cols.forEach((c, idx) => {
      rec[c] = Number(parts[idx]);
    });
    const parsed = DroneRfPolarRowSchema.safeParse(rec);
    if (parsed.success) rows.push(parsed.data);
  }
  return rows.length > 0 ? rows : null;
}

export interface DataIngestModalProps {
  open: boolean;
  onClose: () => void;
  uploadStatus: string | null;
  onUploadFile: (file: File) => void;
  onLoadSampleRaid: (rows: DroneRfPolarRow[], label: string) => void;
  onExportC2Json: () => void;
  onExportCotXml: () => void;
  onExportGeoJson: () => void;
}

export function DataIngestModal({
  open,
  onClose,
  uploadStatus,
  onUploadFile,
  onLoadSampleRaid,
  onExportC2Json,
  onExportCotXml,
  onExportGeoJson,
}: DataIngestModalProps) {
  const [dragging, setDragging] = useState(false);

  if (!open) return null;

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onUploadFile(file);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onUploadFile(file);
  };

  const handleSampleClick = () => {
    const rows = parseDroneRfCsvText(SAMPLE_DRONERF_CSV);
    if (rows) onLoadSampleRaid(rows, "dronerf_sample_raid.csv");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Data Ingest and Tactical Export"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 font-mono"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-700 bg-[#0D1322] p-4 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
          <h2 className="text-sm font-bold tracking-wide text-[#38BDF8]">
            TELEMETRY INGEST &amp; TACTICAL EXPORT
          </h2>
          <button
            type="button"
            aria-label="Close Data Ingest and Export Modal"
            onClick={onClose}
            className="rounded border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:border-[#F43F5E] hover:text-[#F43F5E]"
          >
            ESC / CLOSE
          </button>
        </div>

        {/* Drag and Drop / File Picker */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`mt-3 rounded border-2 border-dashed p-4 text-center transition ${
            dragging
              ? "border-[#38BDF8] bg-[#38BDF8]/10"
              : "border-slate-700 bg-[#090D16]"
          }`}
        >
          <p className="text-xs font-semibold text-slate-200">
            Drop DroneRF Polar CSV (`rangeM, azRad, elRad, rfPowerW, acousticHz`) or Cartesian CSV/JSON
          </p>
          <p className="mt-1 text-[10px] text-slate-400">
            {uploadStatus ?? "Validates schema strictly via Zod before injecting into Wasm kernel."}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <label className="cursor-pointer rounded border border-[#38BDF8] bg-[#38BDF8]/15 px-3 py-1.5 text-xs font-bold text-[#38BDF8] hover:bg-[#38BDF8]/25">
              CHOOSE CSV / JSON FILE
              <input
                type="file"
                accept=".csv,.json"
                onChange={handleFileChange}
                aria-label="Upload DroneRF CSV or JSON Sensor Log"
                className="sr-only"
              />
            </label>
            <button
              type="button"
              aria-label="Load Sample DroneRF Raid CSV Preset"
              onClick={handleSampleClick}
              className="rounded border border-[#10B981] bg-[#10B981]/15 px-3 py-1.5 text-xs font-bold text-[#10B981] hover:bg-[#10B981]/25"
            >
              LOAD SAMPLE RAID (5 FRAMES)
            </button>
          </div>
        </div>

        {/* Exports: CoT XML, GeoJSON, C2 JSON */}
        <div className="mt-4 border-t border-slate-800 pt-3">
          <div className="mb-2 text-xs font-bold text-[#FBBF24]">
            INTEROPERABLE STANDARDS EXPORT (ATAK / TAK SERVER)
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-label="Export MIL-STD-2525 Cursor-on-Target XML"
              onClick={onExportCotXml}
              className="rounded border border-[#38BDF8] bg-[#38BDF8]/10 px-2 py-2 text-xs font-bold text-[#38BDF8] hover:bg-[#38BDF8]/20"
            >
              EXPORT CoT XML
            </button>
            <button
              type="button"
              aria-label="Export Tactical GeoJSON FeatureCollection"
              onClick={onExportGeoJson}
              className="rounded border border-[#10B981] bg-[#10B981]/10 px-2 py-2 text-xs font-bold text-[#10B981] hover:bg-[#10B981]/20"
            >
              EXPORT GeoJSON
            </button>
            <button
              type="button"
              aria-label="Export Full C2 Intelligence JSON"
              onClick={onExportC2Json}
              className="rounded border border-slate-600 bg-slate-900 px-2 py-2 text-xs font-bold text-slate-200 hover:border-slate-400"
            >
              EXPORT C2 JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
