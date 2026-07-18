"use client";

import { AlertTriangle } from "lucide-react";

interface Props {
  needsHumanReview: boolean;
  disagreement: boolean;
  eisScore: number | null;
  compact?: boolean;
}

export function NeedsReviewBadge({
  needsHumanReview,
  disagreement,
  eisScore,
  compact = false,
}: Props) {
  const flags: string[] = [];
  if (needsHumanReview) flags.push("Human review required");
  if (disagreement) flags.push("Classification disagreement");
  if (eisScore !== null && eisScore < 0.5) flags.push(`Low EIS (${Math.round(eisScore * 100)})`);

  if (flags.length === 0) return null;

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-1 px-1.5 py-0.5 border text-[9px] uppercase tracking-[0.05em] font-medium"
        style={{ borderColor: "rgba(0,0,0,0.15)", color: "#000000" }}
        title={flags.join(" · ")}
      >
        <AlertTriangle size={9} className="text-gray-600" />
        Review
      </div>
    );
  }

  return (
    <div
      className="flex items-start gap-2 px-3.5 py-3 border"
      style={{ borderColor: "rgba(0,0,0,0.08)", background: "transparent" }}
    >
      <AlertTriangle size={13} style={{ color: "#000000", flexShrink: 0, marginTop: 1 }} />
      <div className="space-y-1">
        {flags.map((f) => (
          <p key={f} className="text-xs font-mono uppercase tracking-[0.02em]" style={{ color: "#555555" }}>
            {f}
          </p>
        ))}
      </div>
    </div>
  );
}
