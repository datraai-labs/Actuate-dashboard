"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams } from "next/navigation";
import {
  getSession,
  getSessionStatus,
  listEpisodes,
  getEpisode,
  getEpisodeOverlays,
  getEpisodeVideoUrl,
  triggerPipelineRun,
  Session,
  SessionStatus,
  Episode,
  EpisodeOverlays,
} from "@/lib/api";
import { PipelineStatusPanel } from "@/components/PipelineStatusPanel";
import { EpisodeCertificateCard } from "@/components/EpisodeCertificateCard";
import { VideoPlayer } from "@/components/VideoPlayer";
import { PhaseTimeline } from "@/components/PhaseTimeline";
import { ConsentToggle } from "@/components/ConsentToggle";
import { NeedsReviewBadge } from "@/components/NeedsReviewBadge";
import {
  ChevronLeft,
  Play,
  Hand,
  Box,
  Layers,
  Loader2,
} from "lucide-react";
import Link from "next/link";

const POLL_INTERVAL_MS = 2500;

export default function SessionDetailPage() {
  const { id } = useParams<{ id: string }>();

  const [session, setSession] = useState<Session | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(null);
  const [selectedEpisode, setSelectedEpisode] = useState<Episode | null>(null);
  const [overlays, setOverlays] = useState<EpisodeOverlays | null>(null);

  // Video player state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekTo, setSeekTo] = useState<number | undefined>(undefined);

  // Overlay toggles
  const [showHandPose, setShowHandPose] = useState(true);
  const [showBoundingBoxes, setShowBoundingBoxes] = useState(true);
  const [showDepth, setShowDepth] = useState(false);

  // Trigger state
  const [triggering, setTriggering] = useState(false);

  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const loadSession = useCallback(async () => {
    const s = await getSession(id);
    setSession(s);
  }, [id]);

  const loadStatus = useCallback(async () => {
    const st = await getSessionStatus(id);
    setSessionStatus(st);
    return st;
  }, [id]);

  const loadEpisodes = useCallback(async () => {
    const data = await listEpisodes(id);
    setEpisodes(data.items);
    if (data.items.length > 0 && !selectedEpisodeId) {
      setSelectedEpisodeId(data.items[0].id);
    }
  }, [id, selectedEpisodeId]);

  // Load episode detail when selection changes
  useEffect(() => {
    if (!selectedEpisodeId) return;
    getEpisode(selectedEpisodeId).then(setSelectedEpisode);
  }, [selectedEpisodeId]);

  // Start polling while running/queued
  const startPolling = useCallback(() => {
    if (pollRef.current) return;
    pollRef.current = setInterval(async () => {
      const st = await loadStatus();
      if (st.status === "completed" || st.status === "failed") {
        clearInterval(pollRef.current!);
        pollRef.current = null;
        loadEpisodes();
        loadSession();
        getEpisodeOverlays(id).then(setOverlays).catch(() => setOverlays(null));
      }
    }, POLL_INTERVAL_MS);
  }, [loadStatus, loadEpisodes, loadSession, id]);

  useEffect(() => {
    Promise.all([loadSession(), loadStatus(), loadEpisodes()]).then(([, st]) => {
      if (st.status === "running" || st.status === "queued") {
        startPolling();
      } else if (st.status === "completed") {
        getEpisodeOverlays(id).then(setOverlays).catch(() => setOverlays(null));
      }
    });
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadSession, loadStatus, loadEpisodes, startPolling, id]);

  async function handleTriggerRun() {
    setTriggering(true);
    try {
      await triggerPipelineRun(id);
      await loadStatus();
      startPolling();
    } finally {
      setTriggering(false);
    }
  }

  const isRunning = sessionStatus?.status === "running" || sessionStatus?.status === "queued";

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div
        className="glass-nav flex items-center gap-4 px-6 py-3.5 sticky top-0 z-10"
      >
        <Link
          href="/sessions"
          className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-gray-500 hover:text-black transition-colors"
        >
          <ChevronLeft size={12} /> Sessions
        </Link>
        <div className="h-4 w-px" style={{ background: "var(--color-surface-border)" }} />
        <div className="flex-1 min-w-0">
          <h1 className="text-xs uppercase tracking-[0.05em] text-gray-900 truncate font-medium">
            {session?.name ?? "Loading…"}
          </h1>
          <p className="text-[10px] font-mono mt-0.5 text-gray-500">
            {id.slice(0, 8)}…
          </p>
        </div>

        {session && (
          <div className="flex items-center gap-2">
            {!isRunning && (
              <button
                className="btn btn-primary text-xs"
                onClick={handleTriggerRun}
                disabled={triggering}
                id="trigger-pipeline-btn"
              >
                {triggering ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Play size={11} />
                )}
                {sessionStatus?.status === "completed" ? "Re-run Pipeline" : "Run Pipeline"}
              </button>
            )}
            {isRunning && (
              <div className="flex items-center gap-2 px-3 py-1.5 border" style={{ borderColor: "var(--color-brand-500)", borderRadius: "2px" }}>
                <Loader2 size={11} className="animate-spin text-gray-900" />
                <span className="text-[10px] font-mono tracking-[0.05em] uppercase text-gray-900 font-semibold">
                  {sessionStatus?.overall_progress}% · {sessionStatus?.current_stage ?? "running"}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main content */}
      <div className="flex-1 overflow-y-auto p-8">
        <div className="max-w-7xl mx-auto">
          {/* Two-column layout: left=video+timeline+episodes, right=status+cert+consent */}
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-8">
            {/* LEFT COLUMN */}
            <div className="space-y-6">
              {/* Video Player */}
              {selectedEpisode && (
                <div className="card overflow-hidden">
                  <div
                    className="flex items-center justify-between px-4 py-3 border-b"
                    style={{ borderColor: "var(--color-surface-border)" }}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-mono text-gray-900 font-medium">
                        {selectedEpisode.episode_id_str}
                      </span>
                      {selectedEpisode.task_label && (
                        <span
                          className="text-[9px] font-mono px-2 py-0.5 border"
                          style={{
                            borderColor: "rgba(0, 0, 0, 0.08)",
                            color: "#666666",
                            background: "transparent",
                            borderRadius: "2px",
                          }}
                        >
                          {selectedEpisode.task_label.replace(/_/g, " ").toUpperCase()}
                        </span>
                      )}
                      <NeedsReviewBadge
                        needsHumanReview={selectedEpisode.needs_human_review}
                        disagreement={selectedEpisode.task_classification_disagreement}
                        eisScore={selectedEpisode.eis_score}
                        compact
                      />
                    </div>
                    {/* Overlay toggles */}
                    <div className="flex items-center gap-1.5">
                      <OverlayToggle
                        icon={<Hand size={11} />}
                        label="Hand Pose"
                        active={showHandPose}
                        onToggle={() => setShowHandPose((v) => !v)}
                        id="toggle-hand-pose"
                      />
                      <OverlayToggle
                        icon={<Box size={11} />}
                        label="Objects"
                        active={showBoundingBoxes}
                        onToggle={() => setShowBoundingBoxes((v) => !v)}
                        id="toggle-bboxes"
                      />
                      <OverlayToggle
                        icon={<Layers size={11} />}
                        label="Depth"
                        active={showDepth}
                        onToggle={() => setShowDepth((v) => !v)}
                        id="toggle-depth"
                      />
                    </div>
                  </div>
                  <div className="p-3 bg-black">
                    <VideoPlayer
                      videoSrc={getEpisodeVideoUrl(id)}
                      overlays={overlays}
                      showHandPose={showHandPose}
                      showBoundingBoxes={showBoundingBoxes}
                      showDepth={showDepth}
                      onTimeUpdate={setCurrentTime}
                      onDurationChange={setDuration}
                      seekTo={seekTo}
                    />
                  </div>
                  {/* Phase timeline */}
                  {selectedEpisode.phases_json && selectedEpisode.phases_json.length > 0 && (
                    <div
                      className="px-5 pb-5 border-t pt-4 bg-black"
                      style={{ borderColor: "var(--color-surface-border)" }}
                    >
                      <PhaseTimeline
                        phases={selectedEpisode.phases_json}
                        currentTime={currentTime}
                        duration={duration}
                        onSeek={setSeekTo}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Episode list */}
              {episodes.length > 0 && (
                <div className="card overflow-hidden">
                  <div
                    className="px-5 py-3.5 border-b"
                    style={{ borderColor: "var(--color-surface-border)" }}
                  >
                    <h3 className="text-xs uppercase tracking-[0.05em] text-gray-900 font-medium">
                      Episodes ({episodes.length})
                    </h3>
                  </div>
                  <div className="divide-y" style={{ borderColor: "var(--color-surface-border)" }}>
                    {episodes.map((ep) => (
                      <button
                        key={ep.id}
                        id={`episode-select-${ep.id}`}
                        className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-black/[0.02] transition-all text-left border-l-2"
                        style={
                          ep.id === selectedEpisodeId
                            ? { background: "rgba(0, 0, 0, 0.03)", borderLeftColor: "var(--color-brand-500)" }
                            : { borderLeftColor: "transparent" }
                        }
                        onClick={() => setSelectedEpisodeId(ep.id)}
                      >
                        <span
                          className="text-[10px] font-mono font-semibold"
                          style={{ color: "#000000" }}
                        >
                          {ep.episode_id_str}
                        </span>
                        <span className="flex-1 text-xs text-gray-400 truncate tracking-[0.02em]">
                          {ep.task_label?.replace(/_/g, " ").toUpperCase() ?? "UNKNOWN TASK"}
                        </span>
                        {ep.eis_score !== null && (
                          <EISBadge score={ep.eis_score} />
                        )}
                        <NeedsReviewBadge
                          needsHumanReview={ep.needs_human_review}
                          disagreement={ep.task_classification_disagreement}
                          eisScore={ep.eis_score}
                          compact
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* No video state */}
              {!selectedEpisode && sessionStatus?.status !== "running" && sessionStatus?.status !== "queued" && (
                <div
                  className="card flex items-center justify-center text-center py-20"
                  style={{ minHeight: 320 }}
                >
                  <div className="space-y-2">
                    <p className="text-sm font-mono uppercase tracking-[0.05em] text-gray-900">
                      {sessionStatus?.status === "completed"
                        ? "No episodes found"
                        : "Run the pipeline to process this session"}
                    </p>
                    <p className="text-xs text-gray-500">
                      {sessionStatus?.status !== "completed" && "Click 'Run Pipeline' above to start."}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-6">
              {/* Pipeline status */}
              <PipelineStatusPanel
                sessionStatus={sessionStatus?.status ?? "created"}
                overallProgress={sessionStatus?.overall_progress ?? 0}
                currentStage={sessionStatus?.current_stage ?? null}
                pipelineRuns={sessionStatus?.pipeline_runs ?? []}
              />

              {/* Episode certificate */}
              {selectedEpisode && (
                <EpisodeCertificateCard episode={selectedEpisode} />
              )}

              {/* Consent */}
              {session && (
                <ConsentToggle
                  sessionId={session.id}
                  initialStatus={session.consent_status}
                  onUpdate={(newStatus: string) =>
                    setSession((s: Session | null) => (s ? { ...s, consent_status: newStatus } : s))
                  }
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function OverlayToggle({
  icon, label, active, onToggle, id,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onToggle: () => void;
  id: string;
}) {
  return (
    <button
      id={id}
      onClick={onToggle}
      className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono uppercase tracking-[0.05em] transition-all"
      style={{
        background: active ? "#000000" : "transparent",
        color: active ? "#ffffff" : "#666666",
        border: `1px solid ${active ? "#000000" : "rgba(0,0,0,0.12)"}`,
        borderRadius: "2px",
      }}
      aria-pressed={active}
      title={`${active ? "Hide" : "Show"} ${label}`}
    >
      {icon}
      {label}
    </button>
  );
}

function EISBadge({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  return (
    <span className="text-[10px] font-mono font-bold tracking-[0.02em] text-gray-900">
      EIS {pct}
    </span>
  );
}
