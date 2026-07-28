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
  getSessionResults,
  getSessionStatus,
  triggerPipelineRun,
  ResultArtifact,
  Session,
  SessionResults,
  SessionStatus,
} from "@/lib/api";
import { PipelineStatusPanel } from "@/components/PipelineStatusPanel";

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
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  const refresh = useCallback(async () => {
    const [nextSession, nextStatus, nextResults] = await Promise.all([
      getSession(id),
      getSessionStatus(id),
      getSessionResults(id),
    ]);
    setSession(nextSession);
    setStatus(nextStatus);
    setResults(nextResults);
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
  const sourceUrl = results?.source_video_url
    ? getArtifactUrl(results.source_video_url)
    : null;
  const finishedUrl = results?.finished_video_url
    ? getArtifactUrl(results.finished_video_url)
    : null;
  const config = session?.config_json;
  const retarget = results?.retargeting;
  const certificate = results?.certificate;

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
              {complete ? "Your robot-ready output is finished." : "Footage in. Motion data out."}
            </h1>
          </div>
          <div className="max-w-sm border-l-2 border-brand-500 pl-4 text-xs leading-5 text-stone-600">
            Actuate reads the video, reconstructs hands, depth and objects, then maps
            the observed wrist motion into Franka joint targets and packages the data.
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
                <Readout label="Frames" value={String(results?.summary?.num_frames ?? "—")} />
                <Readout label="Quality" value={certificate?.quality == null ? "—" : `${certificate.quality} / 5`} />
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

            {complete && (
              <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
                <div className="border border-stone-300 bg-[#fafaf7]/80">
                  <div className="flex items-center justify-between border-b border-stone-300 px-4 py-3">
                    <div>
                      <p className="technical-label">Finished files</p>
                      <p className="mt-1 text-xs text-stone-600">
                        Preview, robot data and machine-readable records.
                      </p>
                    </div>
                    <ArrowDownToLine size={15} className="text-stone-500" />
                  </div>
                  <div className="divide-y divide-stone-300">
                    {results.artifacts.map((artifact) => (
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
                    {retarget?.eligible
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
              <p className="technical-label">In simple words</p>
              <div className="mt-4 grid gap-px bg-stone-300 sm:grid-cols-3">
                {[
                  ["01", "See", "Find hands, objects, depth and camera motion in the footage."],
                  ["02", "Translate", "Turn the human wrist path into Franka Panda joint motion."],
                  ["03", "Package", "Give you a visual proof plus Canonical, LeRobot or RLDS files."],
                ].map(([number, title, body]) => (
                  <div key={number} className="bg-[#f3f2ee] p-4">
                    <p className="font-mono text-[9px] text-brand-700">{number}</p>
                    <p className="mt-7 text-sm font-medium">{title}</p>
                    <p className="mt-2 text-xs leading-5 text-stone-600">{body}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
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
              </dl>
            </section>

            {certificate && (
              <section className="border border-stone-300 bg-[#fafaf7]/80 p-4">
                <p className="technical-label">Quality signals</p>
                <div className="mt-4 space-y-3">
                  <Signal label="Synchronization" value={certificate.components?.sync_integrity} />
                  <Signal label="Calibration" value={certificate.components?.calibration_completeness} />
                  <Signal label="Perception" value={certificate.components?.perception_confidence} />
                  <Signal label="IK convergence" value={certificate.components?.ik_convergence_rate} />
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

function Signal({ label, value }: { label: string; value?: number | null }) {
  const width = value == null ? 0 : Math.round(value * 100);
  return (
    <div>
      <div className="flex justify-between font-mono text-[9px] uppercase tracking-[0.06em] text-stone-500">
        <span>{label}</span>
        <span>{value == null ? "N/A" : `${width}%`}</span>
      </div>
      <div className="mt-1.5 h-1 bg-stone-200">
        <div className="h-1 bg-[#35aeb8]" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
