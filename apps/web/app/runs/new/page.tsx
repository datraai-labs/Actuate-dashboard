"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  FileVideo,
  Loader2,
  Play,
} from "lucide-react";
import {
  createSession,
  listWorkspaces,
  triggerPipelineRun,
  updateConsent,
} from "@/lib/api";

const PIPELINE_STAGES = [
  "Ingest + IMU", "Perception", "Canonical", "Actions", "Franka retarget",
  "Certify", "Language", "Package", "Visual proof",
];

export default function NewRunPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const imuRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [imuFile, setImuFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [task, setTask] = useState("");
  const [rig, setRig] = useState("head_mounted");
  const [embodiment, setEmbodiment] = useState("franka_panda");
  const [outputs, setOutputs] = useState(["canonical", "lerobot_v3"]);
  const [advanced, setAdvanced] = useState(false);
  const [depthMode, setDepthMode] = useState("monocular_estimate");
  const [imuSource, setImuSource] = useState("internal");
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleOutput(value: string) {
    setOutputs((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value]
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !task.trim() || !videoFile || outputs.length === 0 || !consent) {
      setError("Name, task, video, output, and processing authorization are required.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [workspace] = await listWorkspaces();
      if (!workspace) throw new Error("No workspace is available for this account.");

      const form = new FormData();
      form.append("workspace_id", workspace.id);
      form.append("name", name.trim());
      form.append("task", task.trim());
      form.append("rig", rig);
      form.append("embodiment", embodiment);
      form.append("outputs", outputs.join(","));
      form.append("depth_mode", depthMode);
      form.append("imu_source", imuSource);
      form.append("video_file", videoFile);
      if (imuFile) form.append("imu_file", imuFile);

      const session = await createSession(form);
      await updateConsent(session.id, "granted");
      await triggerPipelineRun(session.id, {
        task: task.trim(),
        rig,
        embodiment,
        outputs,
        depth_mode: depthMode,
        imu_source: imuSource,
      });
      router.push(`/runs/${session.id}`);
    } catch (caught) {
      setError((caught as Error).message);
      setLoading(false);
    }
  }

  return (
    <div className="page-shell">
      <Link href="/runs" className="mb-7 flex w-fit items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-stone-500 hover:text-black">
        <ChevronLeft size={12} /> Processing runs
      </Link>

      <header className="mb-9 border-b border-stone-300 pb-7">
        <p className="page-kicker">New footage run</p>
        <h1 className="page-title">Drop footage. Get robot-ready output.</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">
          Upload one egocentric video, say what the person is doing, and Actuate
          will return a processed preview plus Canonical, LeRobot or RLDS files.
        </p>
      </header>

      <form onSubmit={handleSubmit} className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-8">
          <section>
            <p className="technical-label mb-3">01 / Add footage</p>
            <div className="grid gap-3 md:grid-cols-[1.4fr_1fr]">
              <FileDrop
                label="Egocentric video"
                file={videoFile}
                required
                accept="video/*"
                inputRef={fileRef}
                onFile={(file) => {
                  setVideoFile(file);
                  if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, ""));
                }}
              />
              <FileDrop
                label="IMU sidecar"
                file={imuFile}
                accept=".json,.csv"
                inputRef={imuRef}
                onFile={setImuFile}
              />
            </div>
            <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">
              Video required · IMU JSON/CSV optional
            </p>
          </section>

          <section className="space-y-5">
            <p className="technical-label">02 / Run definition</p>
            <div className="grid gap-5 md:grid-cols-2">
              <Field label="Run name">
                <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="factory_worker_001" />
              </Field>
              <Field label="Task description">
                <input className="input" value={task} onChange={(event) => setTask(event.target.value)} placeholder="Insert battery into device" />
              </Field>
              <Field label="Capture rig">
                <select className="input select" value={rig} onChange={(event) => setRig(event.target.value)}>
                  <option value="head_mounted">Head mounted</option>
                  <option value="stereo">Stereo</option>
                  <option value="umi">UMI</option>
                  <option value="teleoperation">Teleoperation</option>
                </select>
              </Field>
              <Field label="Embodiment">
                <select className="input select" value={embodiment} onChange={(event) => setEmbodiment(event.target.value)}>
                  <option value="franka_panda">Franka Panda</option>
                  <option value="ur5e">UR5e</option>
                  <option value="generic_6dof">Generic 6-DoF</option>
                </select>
              </Field>
            </div>
          </section>

          <section>
            <p className="technical-label mb-3">03 / Outputs</p>
            <div className="grid grid-cols-1 border-l border-t border-stone-300 sm:grid-cols-3">
              {[
                ["lerobot_v3", "LeRobot v3"],
                ["rlds", "RLDS"],
                ["canonical", "Canonical"],
              ].map(([value, label]) => (
                <label key={value} className="flex cursor-pointer items-center gap-3 border-b border-r border-stone-300 bg-[#fafaf7]/70 p-4 text-sm">
                  <input
                    type="checkbox"
                    checked={outputs.includes(value)}
                    onChange={() => toggleOutput(value)}
                    className="accent-[#c2613e]"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>

          <section className="border border-stone-300 bg-[#fafaf7]/70">
            <button type="button" onClick={() => setAdvanced((value) => !value)} className="flex w-full items-center justify-between p-4 text-left">
              <span className="technical-label">Advanced configuration</span>
              <ChevronDown size={14} className={`transition-transform ${advanced ? "rotate-180" : ""}`} />
            </button>
            {advanced && (
              <div className="grid gap-5 border-t border-stone-300 p-4 md:grid-cols-2">
                <Field label="Depth mode">
                  <select className="input select" value={depthMode} onChange={(event) => setDepthMode(event.target.value)}>
                    <option value="monocular_estimate">Monocular estimate</option>
                    <option value="stereo">Stereo</option>
                    <option value="lidar">LiDAR</option>
                  </select>
                </Field>
                <Field label="IMU source">
                  <select className="input select" value={imuSource} onChange={(event) => setImuSource(event.target.value)}>
                    <option value="internal">Internal</option>
                    <option value="external">External</option>
                    <option value="none">None</option>
                  </select>
                </Field>
              </div>
            )}
          </section>

          <label className="flex items-start gap-3 border-t border-stone-300 pt-5 text-xs leading-5 text-stone-600">
            <input type="checkbox" className="mt-1 accent-[#c2613e]" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            I have authority to process this source and authorize Actuate to run the configured pipeline.
          </label>

          {error && <div className="border border-red-900/20 bg-red-50/30 p-3 font-mono text-xs text-red-800">{error}</div>}

          <button type="submit" className="btn btn-primary w-full justify-center py-3" disabled={loading}>
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            {loading ? "Uploading and queueing…" : "Process my footage"}
          </button>
        </div>

        <aside className="xl:sticky xl:top-8 xl:self-start">
          <div className="border border-stone-300 bg-[#efeee9] p-4">
            <div className="flex items-center justify-between border-b border-stone-300 pb-3">
              <p className="technical-label">Execution route</p>
              <span className="font-mono text-[9px] text-brand-700">9 STAGES</span>
            </div>
            <div className="signal-rail mt-4">
              {PIPELINE_STAGES.map((stage, index) => (
                <div key={stage} className="relative flex items-center gap-3 py-2">
                  <span className="z-10 flex h-10 w-10 items-center justify-center border border-stone-300 bg-[#fafaf7] font-mono text-[9px] text-stone-500">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-stone-700">{stage}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label>
      <span className="technical-label mb-2 block">{label}</span>
      {children}
    </label>
  );
}

function FileDrop({
  label,
  file,
  required,
  accept,
  inputRef,
  onFile,
}: {
  label: string;
  file: File | null;
  required?: boolean;
  accept: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFile: (file: File) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      onDrop={(event) => {
        event.preventDefault();
        const dropped = event.dataTransfer.files[0];
        if (dropped) onFile(dropped);
      }}
      onDragOver={(event) => event.preventDefault()}
      className="min-h-32 border border-dashed border-stone-400 bg-[#fafaf7]/70 p-4 text-left hover:border-stone-700"
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          const selected = event.target.files?.[0];
          if (selected) onFile(selected);
        }}
      />
      <FileVideo size={17} strokeWidth={1.25} className="text-stone-500" />
      <p className="mt-5 text-xs font-medium text-stone-900">{file?.name ?? label}</p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">
        {file ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : required ? "Required · drop or browse" : "Optional · drop or browse"}
      </p>
    </button>
  );
}
