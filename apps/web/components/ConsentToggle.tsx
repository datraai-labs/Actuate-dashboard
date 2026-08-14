"use client";

import { useEffect, useState } from "react";
import { listConsentSubjects, updateConsent } from "@/lib/api";
import { ShieldCheck, ShieldOff, Clock, Loader2 } from "lucide-react";

interface Props {
  sessionId: string;
  initialStatus: string;
  onUpdate?: (status: string) => void;
}

export function ConsentToggle({ sessionId, initialStatus, onUpdate }: Props) {
  const [status, setStatus] = useState(initialStatus);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subjects, setSubjects] = useState("");

  useEffect(() => {
    listConsentSubjects(sessionId).then((records) => {
      setSubjects(records.map((item) => item.subject_label).filter((value) => value !== "all_recorded_subjects").join(", "));
    }).catch(() => undefined);
  }, [sessionId]);

  async function handleGrant() {
    const labels = subjects.split(",").map((value) => value.trim()).filter(Boolean);
    if (!labels.length) {
      setError("Add a pseudonymous label for every recorded subject.");
      return;
    }
    await patch("granted", labels);
  }
  async function handleRevoke() {
    await patch("revoked");
  }

  async function patch(next: "pending" | "granted" | "revoked", labels: string[] = []) {
    setLoading(true);
    setError(null);
    try {
      const updated = await updateConsent(sessionId, next, labels);
      setStatus(updated.consent_status);
      onUpdate?.(updated.consent_status);
    } catch (e: unknown) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="card px-5 py-4"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.05em] text-stone-900 font-medium">Data consent</p>
          <p className="text-[11px] mt-1 font-mono text-gray-500">
            Record every subject separately. Revocation is append-only and blocks every later export.
          </p>
        </div>

        <ConsentBadge status={status} />
      </div>

      <label className="mt-4 block"><span className="font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">Pseudonymous subject labels</span><input className="input mt-1" value={subjects} onChange={(event) => setSubjects(event.target.value)} placeholder="operator-01, observer-02" /></label>
      <div className="flex items-center gap-2 mt-3">
        <button
          className="btn btn-secondary text-xs"
          onClick={handleGrant}
          disabled={loading || status === "granted"}
          id={`consent-grant-${sessionId}`}
          aria-label="Grant consent for this session"
        >
          {loading && status !== "granted" ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <ShieldCheck size={12} />
          )}
          Grant
        </button>
        <button
          className="btn btn-danger text-xs"
          onClick={handleRevoke}
          disabled={loading || status === "revoked"}
          id={`consent-revoke-${sessionId}`}
          aria-label="Revoke consent for this session"
        >
          {loading && status !== "revoked" ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <ShieldOff size={12} />
          )}
          Revoke
        </button>
      </div>

      {error && (
        <p className="text-xs mt-2" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      )}
    </div>
  );
}

function ConsentBadge({ status }: { status: string }) {
  if (status === "granted") {
    return (
      <div
        className="flex items-center gap-1.5 px-2 py-0.5 border flex-shrink-0"
        style={{ borderColor: "rgba(0,0,0,0.35)", borderRadius: "2px" }}
      >
        <ShieldCheck size={11} style={{ color: "#000000" }} />
        <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-black">
          Granted
        </span>
      </div>
    );
  }
  if (status === "revoked") {
    return (
      <div
        className="flex items-center gap-1.5 px-2 py-0.5 border flex-shrink-0"
        style={{ borderColor: "rgba(0,0,0,0.08)", borderRadius: "2px" }}
      >
        <ShieldOff size={11} style={{ color: "#888888" }} />
        <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-gray-500">
          Revoked
        </span>
      </div>
    );
  }
  return (
    <div
      className="flex items-center gap-1.5 px-2 py-0.5 border flex-shrink-0"
      style={{ borderColor: "rgba(0,0,0,0.15)", borderRadius: "2px" }}
    >
      <Clock size={11} style={{ color: "#666666" }} />
      <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-gray-600">
        Pending
      </span>
    </div>
  );
}
