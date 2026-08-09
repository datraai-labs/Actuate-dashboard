"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownToLine,
  ChevronLeft,
  CircleCheck,
  Cpu,
  FileCode2,
  Film,
  Loader2,
  Play,
  RotateCcw,
} from "lucide-react";
import {
  getArtifactUrl,
  getSession,
  getEpisodeOverlays,
  listEpisodes,
  getSessionResults,
  getSessionStatus,
  triggerPipelineRun,
  ResultArtifact,
  Episode,
  EpisodeOverlays,
  Session,
  SessionResults,
  SessionStatus,
} from "@/lib/api";
import { PipelineStatusPanel } from "@/components/PipelineStatusPanel";
import { ConsentToggle } from "@/components/ConsentToggle";
import { EpisodeCertificateCard } from "@/components/EpisodeCertificateCard";
import { PhaseTimeline } from "@/components/PhaseTimeline";
import { VideoPlayer } from "@/components/VideoPlayer";

const POLL_INTERVAL_MS = 2500;

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function percent(value?: number | null) {
  return value == null ? "—" : `${Math.round(value * 100)}%`;
}

export default function SessionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<SessionStatus | null>(null);
  const [results, setResults] = useState<SessionResults | null>(null);
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [overlays, setOverlays] = useState<EpisodeOverlays | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekTo, setSeekTo] = useState<number | undefined>();
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const refresh = useCallback(async () => {
    const [nextSession, nextStatus, nextResults, nextEpisodes, nextOverlays] = await Promise.all([
      getSession(id),
      getSessionStatus(id),
      getSessionResults(id),
      listEpisodes(id),
      getEpisodeOverlays(id),
    ]);
    setSession(nextSession);
    setStatus(nextStatus);
    setResults(nextResults);
    setEpisode(nextEpisodes.items[0] ?? null);
    setOverlays(nextOverlays);
    return nextStatus;
  }, [id]);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const nextStatus = await refresh();
        if (
          alive &&
          (nextStatus.status === "running" || nextStatus.status === "queued")
        ) {
          pollRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        }
      } catch (caught) {
        if (alive) setError((caught as Error).message);
      }
    };
    poll();
    return () => {
      alive = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [refresh]);

  async function rerun() {
    setTriggering(true);
    setError(null);
    try {
      await triggerPipelineRun(id);
      await refresh();
      window.location.reload();
    } catch (caught) {
      setError((caught as Error).message);
      setTriggering(false);
    }
  }

  const running = status?.status === "running" || status?.status === "queued";
  const complete = status?.status === "completed" && results?.ready;
  const artifactsReady = Boolean(results?.ready);
  const sourceUrl = results?.source_video_url
    ? getArtifactUrl(results.source_video_url)
    : null;
  const finishedUrl = results?.finished_video_url
    ? getArtifactUrl(results.finished_video_url)
    : null;
  const config = session?.config_json;
  const retarget = results?.retargeting;
  const certificate = results?.certificate;
  const processedFrames = results?.summary?.num_frames;
  const sourceFrames = results?.summary?.source_frames;
  const coverageText =
    processedFrames != null && sourceFrames != null
      ? `${processedFrames} / ${sourceFrames}`
      : String(processedFrames ?? "—");
  const headline = running
    ? "Processing is underway."
    : status?.status === "failed" && artifactsReady
    ? "Processing stopped; completed artifacts were preserved."
    : status?.status === "failed"
    ? "Processing stopped before canonical output."
    : complete && results?.summary?.sampled
    ? `Sampled processing finished for ${processedFrames} of ${sourceFrames} frames.`
    : complete
    ? "Full-source processing finished."
    : session?.consent_status !== "granted"
    ? "Review consent before processing."
    : "Ready to start processing."

  return (
    <div className="min-h-full">
      <header className="glass-nav sticky top-0 z-20 flex items-center gap-4 px-5 py-3.5 sm:px-8">
        <Link
          href="/runs"
          className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-stone-500 hover:text-black"
        >
          <ChevronLeft size={12} /> Runs
        </Link>
        <div className="h-5 w-px bg-stone-300" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-stone-900">
            {session?.name ?? "Loading footage…"}
          </p>
          <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-stone-500">
            {id.slice(0, 8)} · {status?.status ?? "loading"}
          </p>
        </div>
        {!running && session && (
          <button className="btn btn-secondary" onClick={rerun} disabled={triggering}>
            {triggering ? (
              <Loader2 size={12} className="animate-spin" />
            ) : complete ? (
              <RotateCcw size={12} />
            ) : (
              <Play size={12} />
            )}
            {complete ? "Run again" : "Start run"}
          </button>
        )}
      </header>

      <main className="page-shell">
        <section className="mb-8 grid gap-7 border-b border-stone-300 pb-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="page-kicker">Footage processing workbench</p>
            <h1 className="page-title max-w-4xl">
              {headline}
            </h1>
          </div>
          <div className="max-w-sm border-l-2 border-brand-500 pl-4 text-xs leading-5 text-stone-600">
            Actuate reports measured, inferred, skipped, and blocked outputs separately.
            Robot targets are included only after a trained estimator and physics gate pass.
          </div>
        </section>

        {error && (
          <div className="mb-6 flex items-start gap-3 border border-red-800/30 bg-red-50/50 p-4 text-xs text-red-900">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-7">
            <section className="output-bay">
              <div className="grid lg:grid-cols-2">
                <VideoBay
                  eyebrow="Input / source"
                  title="Your uploaded footage"
                  videoUrl={sourceUrl}
                  emptyText="The uploaded source will appear here."
                />
                <VideoBay
                  eyebrow="Output / processed"
                  title={complete ? "Actuate finished preview" : "Building finished preview"}
                  videoUrl={finishedUrl}
                  active={running}
                  progress={status?.overall_progress ?? 0}
                  emptyText={
                    status?.status === "failed"
                      ? "Processing failed. Read the failed stage on the right."
                      : "RGB, metric depth, detections, quality and Franka targets will appear here."
                  }
                />
              </div>
              <div className="output-readout">
                <Readout label="Frame coverage" value={coverageText} />
                <Readout label="Quality (provisional)" value={certificate?.quality == null ? "—" : `${certificate.quality} / 5`} />
                <Readout label="Franka IK" value={percent(retarget?.ik_convergence)} />
                <Readout
                  label="Retarget"
                  value={
                    retarget?.eligible === true
                      ? "Eligible"
                      : retarget?.eligible === false
                      ? "Blocked"
                      : retarget?.status === "skipped"
                      ? "Skipped"
                      : "Pending"
                  }
                />
              </div>
            </section>

            {finishedUrl && (
              <section className="border border-stone-300 bg-[#fafaf7]/80 p-4">
                <div className="mb-4 flex items-end justify-between">
                  <div><p className="technical-label">Evidence inspector</p><p className="mt-1 text-xs text-stone-600">Object boxes are raw detector output, never relabeled as calibrated confidence.</p></div>
                </div>
                <VideoPlayer
                  videoSrc={finishedUrl}
                  overlays={overlays}
                  showHandPose
                  showBoundingBoxes
                  onTimeUpdate={setCurrentTime}
                  onDurationChange={setDuration}
                  seekTo={seekTo}
                />
                {episode?.phases_json && episode.phases_json.length > 0 && (
                  <div className="mt-4"><PhaseTimeline phases={episode.phases_json} currentTime={currentTime} duration={duration} onSeek={(time) => { setSeekTo(time); setCurrentTime(time); }} /></div>
                )}
              </section>
            )}

            {artifactsReady && (
              <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
                <div className="border border-stone-300 bg-[#fafaf7]/80">
                  <div className="flex items-center justify-between border-b border-stone-300 px-4 py-3">
                    <div>
                      <p className="technical-label">Finished files</p>
                      <p className="mt-1 text-xs text-stone-600">
                        Every artifact preserved so far, including partial runs.
                      </p>
                    </div>
                    <ArrowDownToLine size={15} className="text-stone-500" />
                  </div>
                  <div className="divide-y divide-stone-300">
                    {(results?.artifacts ?? []).map((artifact) => (
                      <ArtifactRow key={`${artifact.kind}-${artifact.name}`} artifact={artifact} />
                    ))}
                  </div>
                </div>

                <div className="border border-stone-300 bg-[#efeee9] p-5">
                  <div className="flex items-center gap-2">
                    <Cpu size={15} />
                    <p className="technical-label">Franka motion verdict</p>
                  </div>
                  <p className="mt-5 text-xl font-medium tracking-[-0.03em] text-stone-950">
                    {retarget?.eligible === true
                      ? "Kinematically executable"
                      : retarget?.status === "skipped"
                      ? "No robot trajectory produced"
                      : "Needs review"}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-stone-600">
                    {retarget?.note ??
                      "The verdict will appear after the retarget and simulation checks finish."}
                  </p>
                  {retarget?.reasons && retarget.reasons.length > 0 && (
                    <ul className="mt-4 space-y-2 border-t border-stone-300 pt-4 text-xs text-red-800">
                      {retarget.reasons.map((reason) => (
                        <li key={reason}>Blocked: {reason}</li>
                      ))}
                    </ul>
                  )}
                  {retarget?.eligible && (
                    <div className="mt-5 flex items-center gap-2 border-t border-stone-300 pt-4 font-mono text-[10px] uppercase tracking-[0.08em] text-emerald-800">
                      <CircleCheck size={13} /> Joint limits and self-collision passed
                    </div>
                  )}
                </div>
              </section>
            )}

            {episode && <EpisodeCertificateCard episode={episode} />}

            {results?.episode_evidence && (
              <section className="border border-stone-300 bg-[#fafaf7]/80 p-5">
                <div className="flex items-center justify-between"><p className="technical-label">Canonical evidence</p><span className={`font-mono text-[9px] uppercase ${results.episode_evidence.deliverable ? "text-emerald-800" : "text-amber-800"}`}>{results.episode_evidence.deliverable ? "Deliverable" : "Blocked"}</span></div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <EvidenceList label="Task paraphrases" values={results.episode_evidence.task_paraphrases} />
                  <EvidenceList label="Certificate mistakes" values={results.episode_evidence.mistakes} />
                  <EvidenceList label="Subtasks / subgoals" values={results.episode_evidence.subtasks.map((item) => `${item.instruction} · frames ${item.start_frame}-${item.end_frame}`)} />
                  <EvidenceList label="Action ontology intervals" values={results.episode_evidence.action_intervals.map((item) => `${item.action_label} · ${item.actor} · ${item.start_time.toFixed(1)}-${item.end_time.toFixed(1)}s`)} />
                </div>
                <dl className="mt-5 grid gap-px bg-stone-300 sm:grid-cols-3"><RecipeRow label="Tier" value={results.episode_evidence.tier?.replaceAll("_", " ") || "Not assigned"} /><RecipeRow label="Consent" value={results.episode_evidence.consent || "Not reported"} /><RecipeRow label="PII" value={results.episode_evidence.pii_status || "Not reported"} /></dl>
              </section>
            )}

            {(results?.artifact_errors.length ?? 0) > 0 && (
              <section className="border border-amber-800/30 bg-amber-50/40 p-4">
                <p className="technical-label text-amber-900">Output warnings</p>
                <ul className="mt-3 space-y-1 font-mono text-[10px] leading-5 text-amber-950">
                  {results?.artifact_errors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </section>
            )}

            <section className="border-t border-stone-300 pt-6">
              <p className="technical-label">What the pipeline attempts</p>
              <div className="mt-4 grid gap-px bg-stone-300 sm:grid-cols-3">
                {[
                  ["01", "See", "Find hands, objects, depth and camera motion in the footage."],
                  ["02", "Validate", "Check provenance, confidence, privacy and robot eligibility before claiming readiness."],
                  ["03", "Package", "Always preserve Canonical; create requested exports only when their gates pass."],
                ].map(([number, title, body]) => (
                  <div key={number} className="bg-[#edf1f1] p-4">
                    <p className="font-mono text-[9px] text-brand-700">{number}</p>
                    <p className="mt-7 text-sm font-medium">{title}</p>
                    <p className="mt-2 text-xs leading-5 text-stone-600">{body}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
            {session && (
              <ConsentToggle
                sessionId={session.id}
                initialStatus={session.consent_status}
                onUpdate={(consentStatus) =>
                  setSession((current) => current ? { ...current, consent_status: consentStatus } : current)
                }
              />
            )}

            <PipelineStatusPanel
              sessionStatus={status?.status ?? "created"}
              overallProgress={status?.overall_progress ?? 0}
              currentStage={status?.current_stage ?? null}
              pipelineRuns={status?.pipeline_runs ?? []}
            />

            <section className="border border-stone-300 bg-[#fafaf7]/80">
              <div className="border-b border-stone-300 px-4 py-3">
                <p className="technical-label">Run recipe</p>
              </div>
              <dl className="divide-y divide-stone-300 px-4">
                <RecipeRow label="Task" value={config?.task || "Not supplied"} />
                <RecipeRow label="Rig" value={(config?.rig || "head_mounted").replaceAll("_", " ")} />
                <RecipeRow label="Robot" value={(config?.embodiment || "franka_panda").replaceAll("_", " ")} />
                <RecipeRow label="Outputs" value={config?.outputs?.join(", ") || "Canonical"} />
                <RecipeRow label="PII" value={config?.redact_pii === false ? "Redaction off" : "Redaction on"} />
                <RecipeRow label="Coverage" value={config?.max_frames ? `${config.max_frames} frame sample` : "Full source"} />
              </dl>
            </section>

            {certificate && (
              <section className="border border-stone-300 bg-[#fafaf7]/80 p-4">
                <p className="technical-label">Quality signals</p>
                <div className="mt-4 space-y-3">
                  <Signal label="Synchronization" hint="Cross-stream timestamp integrity; not measured means no valid signal was available." value={certificate.components?.sync_integrity} />
                  <Signal label="Calibration" hint="Completeness of measured camera/rig calibration." value={certificate.components?.calibration_completeness} />
                  <Signal
                    label="Perception"
                    hint="Unknown means the model emitted raw scores, but no calibration evidence makes them trustworthy as probabilities. The product will not fabricate 100%."
                    value={certificate.components?.perception_confidence}
                    unknownLabel="Unknown (uncalibrated)"
                  />
                  <Signal label="IK convergence" hint="Fraction of robot targets solved by IK; only relevant when retargeting ran." value={certificate.components?.ik_convergence_rate} />
                </div>
              </section>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}

function VideoBay({
  eyebrow,
  title,
  videoUrl,
  active = false,
  progress = 0,
  emptyText,
}: {
  eyebrow: string;
  title: string;
  videoUrl: string | null;
  active?: boolean;
  progress?: number;
  emptyText: string;
}) {
  return (
    <div className="video-bay">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[0.13em] text-stone-500">{eyebrow}</p>
          <p className="mt-1 text-xs text-stone-200">{title}</p>
        </div>
        {active ? <Loader2 size={14} className="animate-spin text-[#35c3ce]" /> : <Film size={14} className="text-stone-600" />}
      </div>
      <div className={`video-stage ${active ? "is-scanning" : ""}`}>
        {videoUrl ? (
          <video src={videoUrl} controls preload="metadata" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full min-h-72 flex-col items-center justify-center px-8 text-center">
            {active ? (
              <>
                <p className="font-mono text-4xl text-stone-100">{progress}%</p>
                <div className="mt-5 h-px w-40 bg-white/10">
                  <div className="h-px bg-[#35c3ce]" style={{ width: `${progress}%` }} />
                </div>
              </>
            ) : (
              <FileCode2 size={22} strokeWidth={1.2} className="text-stone-700" />
            )}
            <p className="mt-5 max-w-xs text-xs leading-5 text-stone-500">{emptyText}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[8px] uppercase tracking-[0.12em] text-stone-500">{label}</p>
      <p className="mt-1 font-mono text-xs text-stone-100">{value}</p>
    </div>
  );
}

function ArtifactRow({ artifact }: { artifact: ResultArtifact }) {
  const label =
    artifact.kind === "finished_video"
      ? "Processed preview"
      : artifact.kind === "contact_sheet"
      ? "Inspection sheet"
      : artifact.kind === "rerun"
      ? "Rerun recording"
      : artifact.format?.replaceAll("_", " ") ?? artifact.kind.replaceAll("_", " ");
  return (
    <a
      href={getArtifactUrl(artifact.url)}
      download
      className="flex items-center gap-3 px-4 py-3 text-xs hover:bg-white"
    >
      <ArrowDownToLine size={13} className="text-stone-500" />
      <span className="flex-1 capitalize text-stone-800">{label}</span>
      <span className="font-mono text-[9px] text-stone-500">{formatBytes(artifact.size_bytes)}</span>
    </a>
  );
}

function RecipeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[78px_1fr] gap-3 py-3 text-xs">
      <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">{label}</dt>
      <dd className="text-right capitalize text-stone-800">{value}</dd>
    </div>
  );
}

function Signal({
  label,
  value,
  hint,
  unknownLabel = "Not measured",
}: {
  label: string;
  value?: number | null;
  hint: string;
  unknownLabel?: string;
}) {
  const width = value == null ? 0 : Math.round(value * 100);
  return (
    <div>
      <div className="flex justify-between font-mono text-[9px] uppercase tracking-[0.06em] text-stone-500">
        <span title={hint}>{label} ⓘ</span>
        <span>{value == null ? unknownLabel : `${width}%`}</span>
      </div>
      <div className="mt-1.5 h-1 bg-stone-200">
        <div className="h-1 bg-[#35aeb8]" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function EvidenceList({ label, values }: { label: string; values: string[] }) {
  return <div className="border-t border-stone-300 pt-3"><p className="font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">{label}</p>{values.length ? <ul className="mt-2 space-y-1 text-xs leading-5 text-stone-700">{values.map((value, index) => <li key={`${value}-${index}`}>{value}</li>)}</ul> : <p className="mt-2 text-xs text-stone-500">Not reported</p>}</div>;
}
