"use client";

import { PipelineRun } from "@/lib/api";
import { CheckCircle2, XCircle, Loader2, Clock, Circle } from "lucide-react";

const STAGE_LABELS: Record<string, string> = {
  ingest: "Ingest + IMU sync",
  perceive: "Hands · depth · objects · SLAM",
  canonical: "Canonical episode",
  label_actions: "Action labels",
  retarget: "Franka retarget",
  certify: "Quality certificate",
  language: "Language",
  package: "Package outputs",
  viz: "Visual proof",
};

const ALL_STAGES = Object.keys(STAGE_LABELS);

interface Props {
  sessionStatus: string;
  overallProgress: number;
  currentStage: string | null;
  pipelineRuns: PipelineRun[];
}

export function PipelineStatusPanel({
  sessionStatus,
  overallProgress,
  currentStage,
  pipelineRuns,
}: Props) {
  const runsByStage = Object.fromEntries(
    pipelineRuns.map((r) => [r.stage, r])
  );
  const completedCount = pipelineRuns.filter((run) => run.status === "completed").length;
  const skippedCount = pipelineRuns.filter((run) => run.status === "skipped").length;

  return (
    <div className="card overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between px-5 py-4 border-b"
        style={{ borderColor: "var(--color-surface-border)" }}
      >
        <div>
          <h3 className="text-xs uppercase tracking-[0.05em] text-gray-900 font-medium">Pipeline Progress</h3>
          <p className="text-[11px] font-mono mt-1 text-gray-500">
            {sessionStatus === "running"
              ? `Running · ${currentStage ? STAGE_LABELS[currentStage] ?? currentStage : "…"}`
              : sessionStatus === "completed"
              ? `${completedCount} completed · ${skippedCount} skipped`
              : sessionStatus === "failed"
              ? "Pipeline failed"
              : sessionStatus === "queued"
              ? "Waiting to start…"
              : "Not started"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-gray-900 font-semibold">{overallProgress}%</span>
          {sessionStatus === "running" && (
            <Loader2
              size={12}
              className="animate-spin"
              style={{ color: "var(--color-brand-500)" }}
            />
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div
        className="h-0.5 w-full"
        style={{ background: "var(--color-surface-border)" }}
      >
        <div
          className="h-full transition-all duration-700"
          style={{
            width: `${overallProgress}%`,
            background: sessionStatus === "failed"
              ? "#888888"
              : "var(--color-brand-500)",
          }}
        />
      </div>

      {/* Stage rows */}
      <div className="px-3 py-3 space-y-0.5">
        {ALL_STAGES.map((stage) => {
          const run = runsByStage[stage];
          const status = run?.status ?? "pending";

          return (
            <div key={stage} className="border-b border-black/5 last:border-0 py-2">
              <div className="stage-row !py-0">
                <StageIcon status={status} />
                <div className="flex-1 min-w-0">
                  <span
                  className="text-xs tracking-[0.02em]"
                  style={{
                    color:
                      status === "completed"
                        ? "#000000"
                        : status === "running"
                        ? "#000000"
                        : status === "failed"
                        ? "#888888"
                        : "#666666",
                    fontWeight: status === "running" ? 600 : 400,
                  }}
                  >
                    {STAGE_LABELS[stage]}
                  </span>
                </div>
                {run?.duration_seconds != null && (
                  <span
                  className="text-[10px] font-mono tabular-nums"
                  style={{ color: "#666666" }}
                  >
                    {run.duration_seconds.toFixed(1)}s
                  </span>
                )}
                {status === "running" && (
                  <Loader2
                  size={11}
                  className="animate-spin flex-shrink-0"
                  style={{ color: "var(--color-brand-500)" }}
                  />
                )}
              </div>
              {(run?.log_output || run?.error_message) && (
                <p className={`ml-6 mt-1 whitespace-pre-wrap font-mono text-[9px] leading-4 ${
                  status === "failed" ? "text-red-800" : "text-stone-500"
                }`}>
                  {run.error_message || run.log_output}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StageIcon({ status }: { status: string }) {
  const size = 13;
  switch (status) {
    case "completed":
      return <CheckCircle2 size={size} style={{ color: "#000000" }} />;
    case "failed":
      return <XCircle size={size} style={{ color: "#888888" }} />;
    case "skipped":
      return <Clock size={size} style={{ color: "#956013" }} />;
    case "running":
      return (
        <div
          className="w-2.5 h-2.5 pulse-dot flex-shrink-0"
          style={{ background: "var(--color-brand-500)", borderRadius: "1px" }}
        />
      );
    default:
      return (
        <Circle
          size={size}
          style={{ color: "rgba(0, 0, 0, 0.12)" }}
        />
      );
  }
}
