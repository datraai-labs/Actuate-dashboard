"use client";

import { Episode } from "@/lib/api";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Tag,
  MessageSquare,
  BarChart2,
  Box,
} from "lucide-react";

interface Props {
  episode: Episode;
}

export function EpisodeCertificateCard({ episode }: Props) {
  const eisPct = episode.eis_score != null ? Math.round(episode.eis_score * 100) : null;
  const confPct =
    episode.task_confidence != null
      ? Math.round(episode.task_confidence * 100)
      : null;

  const eligibilityColor =
    episode.retargeting_eligible === "eligible"
      ? "var(--color-success)"
      : episode.retargeting_eligible === "ineligible"
      ? "var(--color-danger)"
      : "var(--color-warning)";

  return (
    <div className="card overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-4 border-b"
        style={{ borderColor: "var(--color-surface-border)" }}
      >
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-xs uppercase tracking-[0.05em] text-gray-900 font-medium">
              Episode Certificate
            </h3>
            <span
              className="text-[9px] font-mono border px-1"
              style={{
                borderColor: "rgba(0, 0, 0, 0.08)",
                color: "#666666",
                borderRadius: "2px",
              }}
            >
              {episode.episode_id_str}
            </span>
          </div>
          <p className="text-[11px] font-mono mt-0.5" style={{ color: "var(--color-muted)" }}>
            Quality assessment output
          </p>
        </div>
        <RetargetingBadge eligibility={episode.retargeting_eligible} />
      </div>

      {/* Review alerts */}
      {(episode.needs_human_review || episode.task_classification_disagreement) && (
        <div
          className="flex items-start gap-2.5 px-5 py-3 border-b"
          style={{
            background: "transparent",
            borderColor: "var(--color-surface-border)",
          }}
        >
          <AlertTriangle size={13} style={{ color: "#000000", flexShrink: 0, marginTop: 1 }} />
          <p className="text-xs font-mono uppercase tracking-[0.02em]" style={{ color: "#666666" }}>
            {episode.needs_human_review && "Human review required. "}
            {episode.task_classification_disagreement &&
              "Classification disagreement detected."}
          </p>
        </div>
      )}

      <div className="px-5 py-4 space-y-4">
        {/* Task Label */}
        <CertRow
          icon={<Tag size={13} />}
          label="TASK LABEL"
          value={
            episode.task_label ? (
              <span className="flex items-center gap-2">
                <span className="font-mono text-xs text-gray-900 font-semibold">
                  {episode.task_label.replace(/_/g, " ")}
                </span>
                {confPct !== null && (
                  <span
                    className="text-[9px] font-mono border px-1"
                    style={{
                      borderColor: confPct >= 85 ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.08)",
                      color: confPct >= 85 ? "#000000" : "#666666",
                      background: "transparent",
                      borderRadius: "2px",
                    }}
                  >
                    {confPct}% conf
                  </span>
                )}
              </span>
            ) : (
              <span style={{ color: "var(--color-muted)" }}>—</span>
            )
          }
        />

        {/* EIS Score */}
        <CertRow
          icon={<BarChart2 size={13} />}
          label="EIS SCORE"
          value={
            eisPct !== null ? (
              <div className="flex items-center gap-2 w-full">
                <span
                  className="text-xs font-mono font-bold text-gray-900"
                >
                  {eisPct}
                  <span className="text-[10px] font-normal opacity-50">/100</span>
                </span>
                <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: "rgba(0,0,0,0.06)" }}>
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${eisPct}%`,
                      background: "#000000",
                    }}
                  />
                </div>
              </div>
            ) : (
              <span style={{ color: "var(--color-muted)" }}>—</span>
            )
          }
        />

        {/* Language Instruction */}
        <CertRow
          icon={<MessageSquare size={13} />}
          label="LANGUAGE INSTRUCTION"
          value={
            episode.language_instruction ? (
              <span
                className="serif-editorial text-sm leading-relaxed text-gray-800 block"
              >
                &ldquo;{episode.language_instruction}&rdquo;
              </span>
            ) : (
              <span style={{ color: "var(--color-muted)" }}>—</span>
            )
          }
        />

        {/* Object Class */}
        <CertRow
          icon={<Box size={13} />}
          label="OBJECT CLASS"
          value={
            episode.object_class ? (
              <span
                className="font-mono text-[10px] px-1.5 py-0.5 border"
                style={{
                  borderColor: "rgba(0,0,0,0.08)",
                  color: "#555555",
                  background: "transparent",
                  borderRadius: "2px",
                }}
              >
                {episode.object_class}
              </span>
            ) : (
              <span style={{ color: "var(--color-muted)" }}>—</span>
            )
          }
        />

        {/* Recommended Use */}
        {episode.recommended_use && (
          <div
            className="flex items-center gap-2 pt-3 border-t"
            style={{ borderColor: "var(--color-surface-border)" }}
          >
            <span className="text-[10px] uppercase tracking-[0.05em] text-gray-500 font-medium">
              Recommended use:
            </span>
            <span
              className="text-[10px] uppercase tracking-[0.05em] font-mono border px-1.5 py-0.5"
              style={{
                borderColor: "rgba(0,0,0,0.12)",
                color: "#000000",
                background: "transparent",
                borderRadius: "2px",
              }}
            >
              {episode.recommended_use.replace(/_/g, " ")}
            </span>
          </div>
        )}

        {/* Confidence Tree */}
        {episode.confidence_tree_json && (
          <details className="group">
            <summary
              className="text-[10px] uppercase tracking-[0.05em] cursor-pointer select-none text-gray-500 hover:text-black"
            >
              Confidence tree ›
            </summary>
            <div className="mt-2 pl-3 border-l" style={{ borderColor: "var(--color-surface-border)" }}>
              <ConfidenceTree node={episode.confidence_tree_json} />
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function CertRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex-shrink-0 text-gray-500">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[9px] font-medium tracking-[0.08em] uppercase mb-1 text-gray-500">
          {label}
        </p>
        <div className="text-sm">{value}</div>
      </div>
    </div>
  );
}

function RetargetingBadge({ eligibility }: { eligibility: string }) {
  if (eligibility === "eligible") {
    return (
      <div className="flex items-center gap-1.5 px-2 py-0.5 border" style={{ borderColor: "rgba(0,0,0,0.35)", borderRadius: "2px" }}>
        <CheckCircle2 size={11} style={{ color: "#000000" }} />
        <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-black">
          Eligible
        </span>
      </div>
    );
  }
  if (eligibility === "ineligible") {
    return (
      <div className="flex items-center gap-1.5 px-2 py-0.5 border" style={{ borderColor: "rgba(0,0,0,0.08)", borderRadius: "2px" }}>
        <XCircle size={11} style={{ color: "#666666" }} />
        <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-gray-500">
          Ineligible
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 px-2 py-0.5 border" style={{ borderColor: "rgba(0,0,0,0.15)", borderRadius: "2px" }}>
      <AlertTriangle size={11} style={{ color: "#666666" }} />
      <span className="text-[9px] uppercase tracking-[0.05em] font-medium text-gray-600">
        Needs Review
      </span>
    </div>
  );
}

function ConfidenceTree({ node }: { node: { label: string; confidence: number; children?: unknown[] } }) {
  const pct = Math.round(node.confidence * 100);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-mono text-gray-600">
          {node.label.replace(/_/g, " ")}
        </span>
        <span className="text-[9px] font-mono text-gray-400">
          {pct}%
        </span>
      </div>
      {node.children?.map((child: unknown, i: number) => {
        const c = child as { label: string; confidence: number; children?: unknown[] };
        return (
          <div key={i} className="pl-3 border-l" style={{ borderColor: "var(--color-surface-border)" }}>
            <ConfidenceTree node={c} />
          </div>
        );
      })}
    </div>
  );
}
