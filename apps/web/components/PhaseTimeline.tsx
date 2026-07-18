"use client";

import { PhaseSegment } from "@/lib/api";
import { useRef, useState } from "react";

interface Props {
  phases: PhaseSegment[];
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
}

const PHASE_COLORS: Record<string, string> = {
  reach: "#262626",      // neutral-800
  grasp: "#525252",      // neutral-600
  manipulate: "#ffffff", // white
  release: "#a3a3a3",    // neutral-400
  idle: "#0a0a0a",       // neutral-950
};

export function PhaseTimeline({ phases, currentTime, duration, onSeek }: Props) {
  const barRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<{ phase: PhaseSegment; x: number } | null>(null);

  const totalDuration = duration > 0 ? duration : phases[phases.length - 1]?.endTime ?? 1;

  function handleClick(e: React.MouseEvent) {
    if (!barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    onSeek(Math.max(0, Math.min(frac * totalDuration, totalDuration)));
  }

  function handleMouseMove(e: React.MouseEvent) {
    if (!barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const frac = x / rect.width;
    const t = frac * totalDuration;
    const phase = phases.find((p) => t >= p.startTime && t <= p.endTime);
    if (phase) setHovered({ phase, x });
    else setHovered(null);
  }

  const playheadPct = (currentTime / totalDuration) * 100;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-gray-500">Phase Timeline</p>
        <span className="text-[9px] font-mono" style={{ color: "var(--color-muted)" }}>
          {currentTime.toFixed(1)}s / {totalDuration.toFixed(1)}s
        </span>
      </div>

      {/* Segment bar */}
      <div
        ref={barRef}
        className="relative h-8 border cursor-pointer select-none"
        style={{ background: "#050505", borderColor: "var(--color-surface-border)" }}
        onClick={handleClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHovered(null)}
      >
        {/* Phase segments */}
        {phases.map((p, i) => {
          const left = (p.startTime / totalDuration) * 100;
          const width = ((p.endTime - p.startTime) / totalDuration) * 100;
          return (
            <div
              key={i}
              className="absolute top-0 h-full opacity-90 hover:opacity-100 transition-opacity border-r"
              style={{
                left: `${left}%`,
                width: `${width}%`,
                background: PHASE_COLORS[p.phase] ?? "#4b5563",
                borderColor: "rgba(255,255,255,0.05)",
              }}
            />
          );
        })}

        {/* Playhead */}
        <div
          className="absolute top-0 h-full w-0.5 z-10"
          style={{
            left: `${playheadPct}%`,
            background: "white",
          }}
        />

        {/* Hover tooltip */}
        {hovered && (
          <div
            className="absolute bottom-full mb-1 px-2 py-1 text-[10px] font-mono pointer-events-none z-20 whitespace-nowrap"
            style={{
              left: Math.min(hovered.x, barRef.current!.clientWidth - 120),
              background: "#000000",
              border: "1px solid var(--color-surface-border)",
              color: "white",
            }}
          >
            <span style={{ color: "white", fontWeight: "bold" }}>
              {hovered.phase.phase.toUpperCase()}
            </span>
            {" "}
            {hovered.phase.startTime.toFixed(1)}s – {hovered.phase.endTime.toFixed(1)}s
            {hovered.phase.primitives && hovered.phase.primitives.length > 0 && (
              <span className="text-gray-500">
                {" "}· {hovered.phase.primitives.join(", ")}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 flex-wrap">
        {Object.entries(PHASE_COLORS).map(([phase, color]) => (
          <div key={phase} className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5" style={{ background: color, border: "1px solid rgba(255,255,255,0.12)", borderRadius: "1px" }} />
            <span className="text-[10px] uppercase tracking-[0.05em] text-gray-500">
              {phase}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
