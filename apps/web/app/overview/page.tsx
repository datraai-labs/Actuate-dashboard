"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Database,
  HardDrive,
  RefreshCw,
  ScanLine,
  Terminal,
} from "lucide-react";
import { getOverview, Overview } from "@/lib/api";

function formatDuration(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

function formatBytes(bytes: number) {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

export default function OverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getOverview());
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getOverview()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((caught) => {
        if (active) setError((caught as Error).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const metrics = [
    { label: "Datasets uploaded", value: data?.datasets_uploaded, icon: Database },
    { label: "Processing runs", value: data?.processing_runs, icon: Activity },
    {
      label: "Processing time",
      value: data ? formatDuration(data.processing_seconds) : undefined,
      icon: Clock3,
    },
    { label: "Total frames", value: data?.total_frames, icon: ScanLine },
    { label: "Successful", value: data?.successful_jobs, icon: CheckCircle2 },
    { label: "Failed", value: data?.failed_jobs, icon: AlertTriangle },
    {
      label: "Storage observed",
      value: data ? formatBytes(data.storage_bytes) : undefined,
      icon: HardDrive,
    },
    { label: "API requests", value: data?.api_requests, icon: Terminal },
  ];

  return (
    <div className="page-shell space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-6 border-b border-stone-300 pb-7">
        <div>
          <p className="page-kicker">Control plane / workspace</p>
          <h1 className="page-title">Overview</h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
            Operational state reported by the connected Actuate API. Empty fields
            mean the backend does not yet measure that signal.
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <Link href="/runs/new" className="btn btn-primary">
            New run ↗
          </Link>
        </div>
      </header>

      {error && (
        <div className="border border-red-900/20 bg-red-50/30 px-4 py-3 font-mono text-xs text-red-800">
          API unavailable — {error}
        </div>
      )}

      <section className="grid grid-cols-2 border-l border-t border-stone-300 md:grid-cols-4">
        {metrics.map(({ label, value, icon: Icon }, index) => (
          <div
            key={label}
            className="min-h-32 border-b border-r border-stone-300 bg-[#fafaf7]/70 p-4"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] text-stone-400">
                {String(index + 1).padStart(2, "0")}
              </span>
              <Icon size={14} strokeWidth={1.25} className="text-stone-500" />
            </div>
            <p className="mt-7 text-2xl font-medium tracking-[-0.04em] text-stone-900">
              {loading ? (
                <span className="skeleton block h-7 w-16" />
              ) : value === null || value === undefined ? (
                <span className="unavailable">NOT REPORTED</span>
              ) : (
                value
              )}
            </p>
            <p className="technical-label mt-2">{label}</p>
          </div>
        ))}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="technical-label">Run tape</p>
            <h2 className="mt-1 text-xl font-medium tracking-[-0.025em]">Recent processing</h2>
          </div>
          <Link href="/runs" className="font-mono text-[10px] uppercase tracking-[0.1em] text-brand-700 hover:text-black">
            All runs →
          </Link>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[680px]">
            <thead>
              <tr className="border-b border-stone-300">
                {["Run", "Status", "Task", "Rig", "Created"].map((heading) => (
                  <th key={heading} className="px-4 py-3 text-left technical-label">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && data?.recent_runs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center">
                    <p className="font-mono text-xs uppercase tracking-[0.08em] text-stone-500">
                      No persisted runs
                    </p>
                    <Link href="/runs/new" className="mt-3 inline-block text-xs text-brand-700">
                      Configure the first run →
                    </Link>
                  </td>
                </tr>
              )}
              {(data?.recent_runs ?? []).map((run) => (
                <tr key={run.id} className="table-row text-xs">
                  <td className="px-4 py-4">
                    <Link href={`/runs/${run.id}`} className="font-mono font-medium text-stone-900 hover:text-brand-700">
                      {run.name}
                    </Link>
                    <p className="mt-1 font-mono text-[9px] text-stone-400">{run.id.slice(0, 12)}</p>
                  </td>
                  <td className="px-4 py-4"><Status status={run.status} /></td>
                  <td className="px-4 py-4 text-stone-600">{run.config?.task ?? <span className="unavailable">—</span>}</td>
                  <td className="px-4 py-4 font-mono text-[10px] text-stone-600">{run.config?.rig?.replaceAll("_", " ") ?? "—"}</td>
                  <td className="px-4 py-4 font-mono text-[10px] text-stone-500">
                    {new Date(run.created_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Status({ status }: { status: string }) {
  return (
    <span className={`status-pill status-${status}`}>
      <span className={`h-1.5 w-1.5 ${status === "running" ? "pulse-dot" : ""}`} style={{ background: "currentColor" }} />
      {status}
    </span>
  );
}
