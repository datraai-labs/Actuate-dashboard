"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Database,
  Minus,
  Play,
  RefreshCw,
  Search,
} from "lucide-react";
import { listSessions, Session } from "@/lib/api";

export default function DatasetsPage() {
  const [datasets, setDatasets] = useState<Session[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listSessions({
        page_size: 100,
        ...(search ? { search } : {}),
      });
      setDatasets(result.items);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timeout = window.setTimeout(load, 180);
    return () => window.clearTimeout(timeout);
  }, [load]);

  return (
    <div className="page-shell space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-5 border-b border-stone-300 pb-7">
        <div>
          <p className="page-kicker">Source registry</p>
          <h1 className="page-title">Datasets</h1>
          <p className="mt-4 max-w-xl text-sm leading-6 text-stone-600">
            Sources currently persisted by the transitional sessions API. Only
            modalities evidenced by uploaded files are marked present.
          </p>
        </div>
        <Link href="/runs/new" className="btn btn-primary">
          <Play size={12} /> Process dataset
        </Link>
      </header>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
          <input
            className="input pl-9"
            placeholder="Search registered sources"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <button className="btn btn-secondary" onClick={load} disabled={loading}>
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="border border-red-900/20 bg-red-50/30 p-3 font-mono text-xs text-red-800">
          API unavailable — {error}
        </div>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px]">
          <thead>
            <tr className="border-b border-stone-300">
              {["Dataset", "Source", "Modalities observed", "Last status", "Created", ""].map((heading) => (
                <th key={heading} className="px-4 py-3 text-left technical-label">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: 4 }).map((_, index) => (
              <tr className="table-row" key={index}>
                {Array.from({ length: 6 }).map((__, cell) => (
                  <td key={cell} className="px-4 py-5"><span className="skeleton block h-3 w-20" /></td>
                ))}
              </tr>
            ))}
            {!loading && datasets.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-16 text-center">
                  <Database size={24} strokeWidth={1.2} className="mx-auto text-stone-400" />
                  <p className="mt-4 font-mono text-xs uppercase tracking-[0.08em] text-stone-600">No registered datasets</p>
                  <Link href="/runs/new" className="mt-3 inline-block text-xs text-brand-700">Add a local source →</Link>
                </td>
              </tr>
            )}
            {!loading && datasets.map((dataset) => (
              <tr key={dataset.id} className="table-row text-xs">
                <td className="px-4 py-4">
                  <p className="font-mono font-medium text-stone-900">{dataset.name}</p>
                  <p className="mt-1 font-mono text-[9px] text-stone-400">{dataset.id.slice(0, 12)}</p>
                </td>
                <td className="px-4 py-4">
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-stone-600">
                    {dataset.raw_video_path || dataset.raw_imu_path ? "Local upload" : "Metadata only"}
                  </span>
                </td>
                <td className="px-4 py-4">
                  <div className="flex flex-wrap gap-1.5">
                    <Modality label="RGB" present={Boolean(dataset.raw_video_path)} />
                    <Modality label="IMU" present={Boolean(dataset.raw_imu_path)} />
                    <Modality label="Depth" present={false} />
                    <Modality label="Calibration" present={false} />
                  </div>
                </td>
                <td className="px-4 py-4"><span className={`status-pill status-${dataset.status}`}>{dataset.status}</span></td>
                <td className="px-4 py-4 font-mono text-[10px] text-stone-500">{new Date(dataset.created_at).toLocaleDateString()}</td>
                <td className="px-4 py-4 text-right">
                  <Link href={`/runs/${dataset.id}`} className="btn btn-secondary px-3 py-1.5">Inspect →</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="font-mono text-[10px] leading-5 text-stone-500">
        TRANSITION NOTE · A first-class Dataset entity is specified in the integration
        plan. Until that migration lands, each persisted session is shown once as its
        source record; no metadata is inferred from filenames.
      </p>
    </div>
  );
}

function Modality({ label, present }: { label: string; present: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 border px-1.5 py-1 font-mono text-[8px] uppercase tracking-[0.08em] ${
      present ? "border-emerald-900/20 text-emerald-800" : "border-stone-300 text-stone-400"
    }`}>
      {present ? <Check size={9} /> : <Minus size={9} />} {label}
    </span>
  );
}
