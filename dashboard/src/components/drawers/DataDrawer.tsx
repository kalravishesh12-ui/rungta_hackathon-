"use client";

import { useEffect, useState, type ChangeEvent, type DragEvent } from "react";
import { Button, Callout, Dialog, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import { parseDroneRfCsvText } from "@/components/DataIngestModal";
import type { DroneRfPolarRow } from "@/engine/schemas";
import { formatIsoTimeUtc } from "@/utils/formatters";

const SAMPLE_DRONERF_CSV = `timestamp,trackId,rangeM,azRad,elRad,snrDb,rfPowerW,acousticHz
0.05,0,2150,2.11,0.16,24.2,2.4,132
0.10,1,1920,1.18,0.19,22.8,0.0,158
0.15,2,2380,-0.62,0.18,21.5,1.9,144
0.20,3,890,0.78,0.21,11.2,0.0,0
0.25,4,1480,-2.05,0.14,19.4,0.0,164`;

export interface DataDrawerProps {
  uploadStatus: string | null;
  onUploadFile: (file: File) => void;
  onLoadSampleRaid: (rows: DroneRfPolarRow[], label: string) => void;
  onBuildCotXml: () => string;
  onBuildGeoJson: () => string;
  onBuildReportJson: () => string;
  onDownloadText: (filename: string, content: string, mime: string) => void;
  onRetryEnvironment: () => void;
}

export function DataDrawer({
  uploadStatus,
  onUploadFile,
  onLoadSampleRaid,
  onBuildCotXml,
  onBuildGeoJson,
  onBuildReportJson,
  onDownloadText,
  onRetryEnvironment,
}: DataDrawerProps) {
  const sources = useC2Store((s) => s.health.sources);
  const edgeOnly = useC2Store((s) => s.health.edgeOnly);
  const panelError = useC2Store((s) => s.health.panelErrors.data);

  const [dragging, setDragging] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [preview, setPreview] = useState<{
    title: string;
    filename: string;
    mime: string;
    content: string;
  } | null>(null);

  useEffect(() => {
    const syncNow = () => setNowMs(Date.now());
    const kick = window.setTimeout(syncNow, 0);
    const timer = window.setInterval(syncNow, 1000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, []);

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

  const openPreview = (kind: "cot" | "geojson" | "report") => {
    if (kind === "cot") {
      setPreview({
        title: "Preview MIL-STD-2525D CoT XML (with Audit Trail)",
        filename: "bharat-shield-cot.xml",
        mime: "application/xml",
        content: onBuildCotXml(),
      });
    } else if (kind === "geojson") {
      setPreview({
        title: "Preview Tactical GeoJSON FeatureCollection",
        filename: "bharat-shield.geojson",
        mime: "application/geo+json",
        content: onBuildGeoJson(),
      });
    } else {
      setPreview({
        title: "Preview C2 Intelligence Report JSON (with Audit Trail)",
        filename: "bharat-shield-report.json",
        mime: "application/json",
        content: onBuildReportJson(),
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {panelError && (
        <Callout intent="danger" title="Source Feed Error">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span>{panelError}</span>
            <Button small intent="danger" text="Retry" onClick={onRetryEnvironment} />
          </div>
        </Callout>
      )}

      <div>
        <div className="label-micro mb-1.5">Data Source Freshness</div>
        <div className="space-y-1.5">
          {Object.values(sources).map((src) => {
            const isWarn = src.isStale || src.status === "STALE" || src.status === "DEGRADED";
            const ageSec =
              nowMs !== null
                ? Math.max(0, Math.round((nowMs - src.lastUpdatedMs) / 1000))
                : 0;
            return (
              <div
                key={src.id}
                data-testid={`source-health-${src.id}`}
                className="flex items-center justify-between rounded-[2px] border border-[var(--surface-border)] bg-[var(--surface-rail)] px-2.5 py-1.5 text-[12px]"
              >
                <div>
                  <div className="font-medium text-[var(--text-primary)]">{src.label}</div>
                  <div className="tabular-nums text-[10px] text-[var(--text-tertiary)]">
                    {edgeOnly && src.cachedAtIso
                      ? `Cached · ${formatIsoTimeUtc(src.cachedAtIso)}`
                      : `${ageSec}s ago`}
                  </div>
                </div>
                <Tag
                  minimal
                  intent={isWarn ? "warning" : "success"}
                  className="!text-[10px] !font-semibold"
                >
                  {isWarn ? `◆ ${src.status}` : `● ${src.status}`}
                </Tag>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="label-micro mb-1.5">Sensor Ingest (Zod Validated)</div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-[2px] border border-dashed p-3 text-center ${
            dragging
              ? "border-[var(--border-active)] bg-[#4C90F0]/10"
              : "border-[var(--surface-border-strong)] bg-[var(--surface-rail)]"
          }`}
        >
          <p className="m-0 text-[12px] text-[var(--text-primary)]">
            Drop DroneRF Polar CSV or Cartesian JSON
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
            {uploadStatus ?? "Validates schema strictly before kernel inject."}
          </p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
            <label className="bp6-button bp6-small cursor-pointer !text-[11px]">
              Choose File
              <input
                type="file"
                accept=".csv,.json"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            <Button
              small
              intent="success"
              text="Load Sample Raid"
              onClick={handleSampleClick}
              className="!text-[11px]"
            />
          </div>
        </div>
      </div>

      <div>
        <div className="label-micro mb-1.5">Export (Preview Before Download)</div>
        <div className="grid grid-cols-1 gap-1.5">
          <Button
            small
            icon="document"
            text="Export CoT XML (with Audit)"
            aria-label="Preview and Export MIL-STD-2525D CoT XML"
            onClick={() => openPreview("cot")}
          />
          <Button
            small
            icon="map"
            text="Export Tactical GeoJSON"
            aria-label="Preview and Export GeoJSON"
            onClick={() => openPreview("geojson")}
          />
          <Button
            small
            icon="code"
            text="Export C2 Report JSON"
            aria-label="Preview and Export C2 Intelligence Report JSON"
            onClick={() => openPreview("report")}
          />
        </div>
      </div>

      <Dialog
        isOpen={preview !== null}
        onClose={() => setPreview(null)}
        title={preview?.title ?? "Export Preview"}
        portalClassName="v51-dialog-portal"
        style={{ width: 620 }}
        className="bp6-dark !max-w-[92vw] !bg-[var(--surface-popover)] !text-[var(--text-primary)]"
      >
        <div className="p-3">
          <pre className="max-h-[320px] overflow-auto rounded-[2px] border border-[var(--surface-border)] bg-[var(--bg-canvas)] p-2 font-mono text-[11px] text-[var(--text-secondary)]">
            {preview?.content ?? ""}
          </pre>
          <div className="mt-3 flex justify-end gap-2">
            <Button small text="Cancel" onClick={() => setPreview(null)} />
            <Button
              small
              intent="primary"
              icon="download"
              text="Confirm Download"
              onClick={() => {
                if (!preview) return;
                onDownloadText(preview.filename, preview.content, preview.mime);
                setPreview(null);
              }}
            />
          </div>
        </div>
      </Dialog>
    </div>
  );
}
