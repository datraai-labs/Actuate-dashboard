"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { listSessions, Session } from "@/lib/api";
import { Plus, Search, RefreshCw } from "lucide-react";

const STATUS_OPTIONS = ["", "created", "queued", "running", "completed", "failed"];
const CONSENT_OPTIONS = ["", "pending", "granted", "revoked"];

export default function SessionsPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [consentFilter, setConsentFilter] = useState("");
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, string | number> = { page, page_size: 20 };
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;
      if (consentFilter) params.consent_status = consentFilter;
      const data = await listSessions(params);
      setSessions(data.items);
      setTotal(data.total);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, consentFilter]);

  useEffect(() => {
    let active = true;
    const params: Record<string, string | number> = { page, page_size: 20 };
    if (search) params.search = search;
    if (statusFilter) params.status = statusFilter;
    if (consentFilter) params.consent_status = consentFilter;
    void listSessions(params)
      .then((data) => {
        if (!active) return;
        setSessions(data.items);
        setTotal(data.total);
      })
      .catch((error) => {
        if (active) console.error(error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, search, statusFilter, consentFilter]);

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Page header */}
      <div className="flex items-end justify-between border-b pb-6" style={{ borderColor: "var(--color-surface-border)" }}>
        <div>
          <p className="page-kicker">Control plane / jobs</p>
          <h1 className="page-title">Processing runs</h1>
          <p className="serif-editorial text-sm mt-2 text-gray-600">
            Real run records from the connected orchestration API.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-secondary"
            onClick={load}
            id="sessions-refresh-btn"
          >
            <RefreshCw size={11} />
            Refresh
          </button>
          <Link href="/runs/new" className="btn btn-primary" id="sessions-new-btn">
            <Plus size={11} />
            New Run
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
          />
          <input
            className="input pl-9 text-xs"
            placeholder="Search sessions…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            id="sessions-search"
          />
        </div>
        <select
          className="input select w-36 text-xs"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          id="sessions-status-filter"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.filter(Boolean).map((s) => (
            <option key={s} value={s}>
              {s.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          className="input select w-36 text-xs"
          value={consentFilter}
          onChange={(e) => { setConsentFilter(e.target.value); setPage(1); }}
          id="sessions-consent-filter"
        >
          <option value="">All consent</option>
          {CONSENT_OPTIONS.filter(Boolean).map((s) => (
            <option key={s} value={s}>
              {s.toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--color-surface-border)" }}>
              {["Run", "Status", "Consent", "Config", "Created", ""].map((h) => (
                <th
                  key={h}
                  className="text-left px-5 py-3 text-[10px] font-medium uppercase tracking-[0.1em] text-gray-500"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="table-row">
                  {Array.from({ length: 6 }).map((_, j) => (
                    <td key={j} className="px-5 py-4">
                      <div className="skeleton h-3.5 rounded-sm" style={{ width: j === 0 ? "140px" : "80px" }} />
                    </td>
                  ))}
                </tr>
              ))
            ) : sessions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-16 text-center" style={{ color: "var(--color-muted)" }}>
                  <div className="space-y-3">
                    <p className="text-sm font-mono uppercase tracking-[0.05em]">No runs found</p>
                    <Link href="/runs/new" className="text-xs uppercase tracking-[0.08em] hover:text-black" style={{ color: "var(--color-brand-500)" }}>
                      Configure run →
                    </Link>
                  </div>
                </td>
              </tr>
            ) : (
              sessions.map((s) => <SessionRow key={s.id} session={s} />)
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {total > 20 && (
          <div
            className="flex items-center justify-between px-5 py-3 border-t"
            style={{ borderColor: "var(--color-surface-border)" }}
          >
            <span className="text-xs font-mono text-gray-500">
              Page {page} · {total} total
            </span>
            <div className="flex gap-2">
              <button className="btn btn-secondary text-xs py-1" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</button>
              <button className="btn btn-secondary text-xs py-1" onClick={() => setPage((p) => p + 1)} disabled={page * 20 >= total}>Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SessionRow({ session }: { session: Session }) {
  const created = new Date(session.created_at).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });
  const config = session.config_json;

  return (
    <tr className="table-row">
      <td className="px-5 py-4">
        <Link
          href={`/runs/${session.id}`}
          className="font-mono text-xs text-gray-900 font-semibold hover:text-black transition-colors"
        >
          {session.name}
        </Link>
        <p className="text-[10px] font-mono mt-1 text-gray-600">
          {session.id.slice(0, 8)}…
        </p>
      </td>
      <td className="px-5 py-4">
        <StatusPill status={session.status} />
      </td>
      <td className="px-5 py-4">
        <ConsentPill consent={session.consent_status} />
      </td>
      <td className="px-5 py-4">
        {config ? (
          <span className="text-xs font-mono text-gray-500">
            {(config.rig ?? "head_mounted").replaceAll("_", " ")} · {config.max_frames ? `${config.max_frames} frame sample` : "full source"}
          </span>
        ) : (
          <span className="text-xs font-mono text-gray-500">—</span>
        )}
      </td>
      <td className="px-5 py-4 text-xs font-mono text-gray-500">
        {created}
      </td>
      <td className="px-5 py-4 text-right">
        <Link
          href={`/runs/${session.id}`}
          className="btn btn-secondary text-[10px] py-1 px-3"
          id={`session-view-${session.id}`}
        >
          View →
        </Link>
      </td>
    </tr>
  );
}

function StatusPill({ status }: { status: string }) {
  const dotColors: Record<string, string> = {
    created: "#555555",
    queued: "#888888",
    running: "var(--color-brand-500)",
    completed: "#ffffff",
    failed: "#444444",
    uploading: "#555555",
  };
  return (
    <div className={`status-pill status-${status}`}>
      <div className={`w-1 h-1 rounded-none ${status === "running" ? "pulse-dot" : ""}`}
        style={{ background: dotColors[status] ?? "#6b7280" }}
      />
      {status}
    </div>
  );
}

function ConsentPill({ consent }: { consent: string }) {
  const borderColors: Record<string, string> = {
    pending: "#a8a29e",
    granted: "#047857",
    revoked: "#991b1b",
  };
  const textColors: Record<string, string> = {
    pending: "#57534e",
    granted: "#065f46",
    revoked: "#991b1b",
  };
  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 border text-[9px] font-mono uppercase tracking-[0.05em]"
      style={{
        borderColor: borderColors[consent] ?? "rgba(255,255,255,0.08)",
        color: textColors[consent] ?? "#888888",
        borderRadius: "2px",
      }}
    >
      {consent}
    </span>
  );
}
