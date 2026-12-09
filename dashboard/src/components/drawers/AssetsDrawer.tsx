"use client";

import { useMemo, useState } from "react";
import { HTMLTable, InputGroup, ProgressBar, Tag } from "@blueprintjs/core";
import { useC2Store } from "@/store/c2Store";
import type { NodeId } from "@/types/v51";

export interface AssetsDrawerProps {
  onFocusNode: (nodeId: NodeId) => void;
}

type SortKey = "code" | "hp" | "ammo";

export function AssetsDrawer({ onFocusNode }: AssetsDrawerProps) {
  const nodes = useC2Store((s) => s.telemetry.nodes);
  const selectedEntity = useC2Store((s) => s.selectedEntity);
  const selectEntity = useC2Store((s) => s.selectEntity);

  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("code");
  const [sortAsc, setSortAsc] = useState(true);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = Object.values(nodes).filter(
      (n) =>
        !q ||
        n.code.toLowerCase().includes(q) ||
        n.label.toLowerCase().includes(q) ||
        n.status.toLowerCase().includes(q)
    );
    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "code") cmp = a.code.localeCompare(b.code);
      else if (sortBy === "hp") cmp = a.hp / a.maxHp - b.hp / b.maxHp;
      else cmp = a.ammo - b.ammo;
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [nodes, filter, sortBy, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(key === "code");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <InputGroup
        small
        leftIcon="filter"
        placeholder="Filter NODE-01…06, status…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label="Filter battery nodes"
      />

      <HTMLTable
        compact
        interactive
        striped
        className="w-full text-[12px]"
        aria-label="Battery Assets Table"
      >
        <thead>
          <tr>
            <th>
              <button
                type="button"
                onClick={() => handleSort("code")}
                className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--text-secondary)]"
              >
                Node {sortBy === "code" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
            </th>
            <th>
              <button
                type="button"
                onClick={() => handleSort("hp")}
                className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--text-secondary)]"
              >
                HP {sortBy === "hp" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
            </th>
            <th>
              <button
                type="button"
                onClick={() => handleSort("ammo")}
                className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--text-secondary)]"
              >
                Ammo {sortBy === "ammo" ? (sortAsc ? "▲" : "▼") : ""}
              </button>
            </th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const pct = Math.max(0, Math.min(1, n.hp / n.maxHp));
            const isSelected =
              selectedEntity?.kind === "node" && selectedEntity.id === n.id;
            const intent =
              n.status === "DESTROYED"
                ? "danger"
                : n.status === "DEGRADED"
                  ? "warning"
                  : "success";
            const focusNode = () => {
              selectEntity({ kind: "node", id: n.id }, "manual");
              onFocusNode(n.id);
            };

            return (
              <tr
                key={n.id}
                onClick={focusNode}
                className={`cursor-pointer ${
                  isSelected ? "!bg-[#4C90F0]/20" : ""
                }`}
              >
                <td>
                  <button
                    type="button"
                    aria-label={`Focus ${n.code} ${n.label}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      focusNode();
                    }}
                    className="w-full cursor-pointer appearance-none border-0 bg-transparent p-0 text-left [font:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--border-active)]"
                  >
                    <div className="font-semibold text-[var(--text-primary)]">
                      ■ {n.code}
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)]">
                      {n.label}
                    </div>
                  </button>
                </td>
                <td className="w-[70px] tabular-nums">
                  <ProgressBar
                    value={pct}
                    intent={intent}
                    stripes={false}
                    animate={false}
                    className="!h-1.5"
                  />
                  <div className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                    {Math.round(pct * 100)}%
                  </div>
                </td>
                <td className="tabular-nums text-[var(--text-primary)]">
                  {n.id === "VLS_SKYKNIGHT"
                    ? `${n.ammo}/12`
                    : n.id === "CIWS_35MM_GUN"
                      ? `${n.ammo} rds`
                      : "—"}
                </td>
                <td>
                  <Tag minimal intent={intent} className="!text-[10px]">
                    {n.status}
                  </Tag>
                </td>
              </tr>
            );
          })}
        </tbody>
      </HTMLTable>
    </div>
  );
}
