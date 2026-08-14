"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  Cloud,
  Database,
  FileVideo,
  Loader2,
  Play,
} from "lucide-react";
import {
  createSession,
  getCapabilities,
  importRemoteSources,
  listHuggingFaceFiles,
  listS3Objects,
  listWorkspaces,
  ProductCapabilities,
  searchHuggingFace,
  S3Object,
  uploadSessionResumable,
} from "@/lib/api";

const PIPELINE_STAGES = [
  "Ingest + IMU", "Perception", "Canonical", "Actions", "Franka retarget",
  "Certify", "Language", "Package", "Visual proof",
];

export default function NewRunPage() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const imuRef = useRef<HTMLInputElement>(null);
  const [sourceMode, setSourceMode] = useState<"local" | "huggingface" | "s3">("local");
  const [videoFiles, setVideoFiles] = useState<File[]>([]);
  const [imuFile, setImuFile] = useState<File | null>(null);
  const [hfQuery, setHfQuery] = useState("");
  const [hfDatasets, setHfDatasets] = useState<string[]>([]);
  const [hfRepo, setHfRepo] = useState("");
  const [hfFiles, setHfFiles] = useState<string[]>([]);
  const [hfSelected, setHfSelected] = useState<string[]>([]);
  const [s3Bucket, setS3Bucket] = useState("");
  const [s3Prefix, setS3Prefix] = useState("");
  const [s3RoleArn, setS3RoleArn] = useState("");
  const [s3ExternalId, setS3ExternalId] = useState("");
  const [s3Region, setS3Region] = useState("us-east-1");
  const [s3Objects, setS3Objects] = useState<S3Object[]>([]);
  const [s3Selected, setS3Selected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [task, setTask] = useState("");
  const [rig, setRig] = useState("head_mounted");
  const [embodiment, setEmbodiment] = useState("franka_panda");
  const [outputs, setOutputs] = useState(["canonical", "lerobot_v3"]);
  const [advanced, setAdvanced] = useState(false);
  const [redactPii, setRedactPii] = useState(true);
  const [maxFrames, setMaxFrames] = useState("");
  const [capabilities, setCapabilities] = useState<ProductCapabilities | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getCapabilities()
      .then((value) => {
        setCapabilities(value);
        const firstRig = value.rigs.find((item) => item.enabled);
        const firstEmbodiment = value.embodiments.find((item) => item.enabled);
        if (firstRig) setRig(firstRig.id);
        if (firstEmbodiment) setEmbodiment(firstEmbodiment.id);
        setOutputs((current) => current.filter((id) =>
          id === "canonical" || value.exports.some((item) => item.id === id && item.enabled)
        ));
      })
      .catch((caught) => setError((caught as Error).message));
    listWorkspaces().then(([workspace]) => {
      if (workspace?.mode === "lab") setAdvanced(true);
      if (workspace?.mode === "company") setRedactPii(true);
    }).catch(() => undefined);
  }, []);

  function toggleOutput(value: string) {
    setOutputs((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value]
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!task.trim() || outputs.length === 0) {
      setError("Task and at least one output are required.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [workspace] = await listWorkspaces();
      if (!workspace) throw new Error("No workspace is available for this account.");

      const config = {
        task: task.trim(), rig, embodiment, outputs, redact_pii: redactPii,
        max_frames: maxFrames ? Number(maxFrames) : null,
      };
      let sessions;
      if (sourceMode === "local") {
        if (videoFiles.length === 0) throw new Error("Select at least one video.");
        sessions = [];
        for (const [index, file] of videoFiles.entries()) {
          const runName = videoFiles.length === 1 && name.trim()
            ? name.trim()
            : `${name.trim() || file.name.replace(/\.[^.]+$/, "")} ${videoFiles.length > 1 ? index + 1 : ""}`.trim();
          if (videoFiles.length === 1 && imuFile) {
            const form = new FormData();
            form.append("workspace_id", workspace.id);
            form.append("name", runName);
            form.append("task", config.task);
            form.append("rig", config.rig);
            form.append("embodiment", config.embodiment);
            form.append("outputs", outputs.join(","));
            form.append("redact_pii", String(redactPii));
            if (maxFrames) form.append("max_frames", maxFrames);
            form.append("video_file", file);
            form.append("imu_file", imuFile);
            sessions.push(await createSession(form));
          } else {
            sessions.push(await uploadSessionResumable(file, workspace.id, runName, config));
          }
        }
      } else if (sourceMode === "huggingface") {
        if (!hfRepo || hfSelected.length === 0) throw new Error("Choose a dataset and one or more episode videos.");
        sessions = await importRemoteSources({
          workspace_id: workspace.id,
          source_type: "huggingface",
          items: hfSelected.map((file) => ({
            name: name.trim() || file.split("/").at(-1)?.replace(/\.[^.]+$/, "") || "HF episode",
            uri: `hf://${hfRepo}/${file}`,
          })),
          config,
        });
      } else {
        if (!s3Bucket || !s3RoleArn || s3Selected.length === 0) throw new Error("Provide the customer role and select one or more S3 videos.");
        const role = { role_arn: s3RoleArn, external_id: s3ExternalId || null, region: s3Region };
        sessions = await importRemoteSources({
          workspace_id: workspace.id,
          source_type: "s3",
          items: s3Selected.map((key) => ({
            name: name.trim() || key.split("/").at(-1)?.replace(/\.[^.]+$/, "") || "S3 episode",
            uri: `s3://${s3Bucket}/${key}`,
          })),
          config,
          s3_role: role,
        });
      }
      if (!sessions[0]) throw new Error("No sessions were created.");
      router.push(`/runs/${sessions[0].id}`);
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
        <h1 className="page-title">Upload footage. Inspect what was actually produced.</h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">
          Create a reviewable draft first. You will explicitly grant consent on the next
          screen before processing starts; outputs remain gated by data quality and privacy.
        </p>
      </header>

      <form onSubmit={handleSubmit} className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-8">
          <section>
            <p className="technical-label mb-3">01 / Add footage</p>
            <div className="mb-3 grid grid-cols-3 border-l border-t border-stone-300">
              {(["local", "huggingface", "s3"] as const).map((mode) => (
                <button key={mode} type="button" onClick={() => setSourceMode(mode)} className={`border-b border-r border-stone-300 p-3 font-mono text-[10px] uppercase ${sourceMode === mode ? "bg-stone-900 text-white" : "bg-[#fafaf7] text-stone-600"}`}>
                  {mode === "huggingface" ? "Hugging Face" : mode}
                </button>
              ))}
            </div>
            {sourceMode === "local" && (
              <div className="grid gap-3 md:grid-cols-[1.4fr_1fr]">
                <MultiFileDrop
                  files={videoFiles}
                  inputRef={fileRef}
                  onFiles={(files) => {
                    setVideoFiles(files);
                    if (files.length === 1 && !name.trim()) setName(files[0].name.replace(/\.[^.]+$/, ""));
                  }}
                />
                <FileDrop label="IMU sidecar (single video only)" file={imuFile} accept=".json,.csv" inputRef={imuRef} onFile={setImuFile} />
                <p className="md:col-span-2 font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">Chunked, resumable upload · every selected video becomes its own queued run</p>
              </div>
            )}
            {sourceMode === "huggingface" && (
              <div className="border border-stone-300 bg-[#fafaf7] p-4">
                <div className="flex gap-2">
                  <input className="input" value={hfQuery} onChange={(event) => setHfQuery(event.target.value)} placeholder="Search public datasets" />
                  <button type="button" className="btn btn-secondary" onClick={async () => setHfDatasets((await searchHuggingFace(hfQuery)).datasets.map((item) => item.id))}><Database size={12} /> Browse</button>
                </div>
                {hfDatasets.length > 0 && <select className="input select mt-3" value={hfRepo} onChange={async (event) => { const repo = event.target.value; setHfRepo(repo); setHfSelected([]); setHfFiles(repo ? (await listHuggingFaceFiles(repo)).files : []); }}><option value="">Choose a dataset</option>{hfDatasets.map((repo) => <option key={repo}>{repo}</option>)}</select>}
                <SelectableFiles files={hfFiles} selected={hfSelected} onChange={setHfSelected} />
                <p className="mt-3 text-[10px] leading-4 text-stone-500">Only selected video objects are normalized. LeRobot repositories are detected; native re-certification is not claimed yet.</p>
              </div>
            )}
            {sourceMode === "s3" && (
              <div className="space-y-3 border border-stone-300 bg-[#fafaf7] p-4">
                <div className="grid gap-3 md:grid-cols-2"><input className="input" value={s3Bucket} onChange={(e) => setS3Bucket(e.target.value)} placeholder="Customer bucket" /><input className="input" value={s3Prefix} onChange={(e) => setS3Prefix(e.target.value)} placeholder="Prefix (optional)" /><input className="input md:col-span-2" value={s3RoleArn} onChange={(e) => setS3RoleArn(e.target.value)} placeholder="arn:aws:iam::123456789012:role/ActuateReadOnly" /><input className="input" value={s3ExternalId} onChange={(e) => setS3ExternalId(e.target.value)} placeholder="External ID (optional)" /><input className="input" value={s3Region} onChange={(e) => setS3Region(e.target.value)} placeholder="Region" /></div>
                <button type="button" className="btn btn-secondary" onClick={async () => setS3Objects((await listS3Objects({ bucket: s3Bucket, prefix: s3Prefix, role: { role_arn: s3RoleArn, external_id: s3ExternalId || null, region: s3Region } })).objects)}><Cloud size={12} /> List customer objects</button>
                <SelectableFiles files={s3Objects.map((item) => item.key)} selected={s3Selected} onChange={setS3Selected} />
                <p className="text-[10px] leading-4 text-stone-500">Actuate assumes the customer role for this request, streams selected objects, and never stores STS credentials.</p>
              </div>
            )}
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
                  {(capabilities?.rigs.filter((item) => item.enabled) ?? [
                    { id: "head_mounted", description: "Egocentric head-mounted RGB" },
                  ]).map((item) => (
                    <option key={item.id} value={item.id}>{item.id.replaceAll("_", " ")}</option>
                  ))}
                </select>
                <p className="mt-2 text-[10px] leading-4 text-stone-500">
                  {capabilities?.rigs.find((item) => item.id === rig)?.status ??
                    "Only the real-data-validated rig is selectable."}
                </p>
              </Field>
              <Field label="Embodiment">
                <select className="input select" value={embodiment} onChange={(event) => setEmbodiment(event.target.value)}>
                  {(capabilities?.embodiments.filter((item) => item.enabled) ?? [
                    { id: "franka_panda" },
                  ]).map((item) => (
                    <option key={item.id} value={item.id}>{item.id.replaceAll("_", " ")}</option>
                  ))}
                </select>
                <p className="mt-2 text-[10px] leading-4 text-stone-500">
                  Kinematics are available; a trajectory is emitted only when a trained estimator
                  exists and physics validation passes.
                </p>
              </Field>
            </div>
          </section>

          <section>
            <p className="technical-label mb-3">03 / Outputs</p>
            <div className="grid grid-cols-1 border-l border-t border-stone-300 sm:grid-cols-3">
              {(capabilities?.exports ?? [
                { id: "lerobot_v3", enabled: true, status: "Quality-gated export." },
                { id: "rlds", enabled: false, status: "Requires an isolated TensorFlow worker." },
                { id: "canonical", enabled: true, status: "Native canonical artifact." },
              ]).map((item) => (
                <label key={item.id} className={`border-b border-r border-stone-300 bg-[#fafaf7]/70 p-4 text-sm ${item.enabled ? "cursor-pointer" : "cursor-not-allowed opacity-55"}`}>
                  <span className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={outputs.includes(item.id)}
                    onChange={() => toggleOutput(item.id)}
                    disabled={!item.enabled || item.id === "canonical"}
                    className="accent-[#087f7b]"
                  />
                  {item.id.replaceAll("_", " ")}
                  </span>
                  <span className="mt-2 block text-[9px] leading-4 text-stone-500">{item.status}</span>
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
                <Field label="Frame coverage">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={maxFrames}
                    onChange={(event) => setMaxFrames(event.target.value.replace(/\D/g, ""))}
                    placeholder="Full video (default)"
                  />
                  <p className="mt-2 text-[10px] leading-4 text-stone-500">
                    Leave blank for the full source. Any sample limit is shown prominently in results.
                  </p>
                </Field>
                <label className="flex items-start gap-3 border border-stone-300 bg-white p-4 text-xs leading-5 text-stone-700">
                  <input type="checkbox" className="mt-1 accent-[#087f7b]" checked={redactPii} onChange={(event) => setRedactPii(event.target.checked)} />
                  <span><strong className="block text-stone-900">Run face redaction</strong>
                  Required for an exportable privacy status. The report states detector scope and recall limits; turning it off leaves PII pending.</span>
                </label>
              </div>
            )}
          </section>

          {error && <div className="border border-red-900/20 bg-red-50/30 p-3 font-mono text-xs text-red-800">{error}</div>}

          <button type="submit" className="btn btn-primary w-full justify-center py-3" disabled={loading}>
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
            {loading ? "Uploading draft…" : "Upload and review consent"}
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

function MultiFileDrop({ files, inputRef, onFiles }: { files: File[]; inputRef: React.RefObject<HTMLInputElement | null>; onFiles: (files: File[]) => void }) {
  return (
    <button type="button" onClick={() => inputRef.current?.click()} onDrop={(event) => { event.preventDefault(); onFiles(Array.from(event.dataTransfer.files)); }} onDragOver={(event) => event.preventDefault()} className="min-h-32 border border-dashed border-stone-400 bg-[#fafaf7]/70 p-4 text-left hover:border-stone-700">
      <input ref={inputRef} type="file" accept="video/*" multiple className="hidden" onChange={(event) => onFiles(Array.from(event.target.files ?? []))} />
      <FileVideo size={17} strokeWidth={1.25} className="text-stone-500" />
      <p className="mt-5 text-xs font-medium text-stone-900">{files.length ? `${files.length} video${files.length === 1 ? "" : "s"} selected` : "Videos or episode batch"}</p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.08em] text-stone-500">Drop or browse · multi-file</p>
    </button>
  );
}

function SelectableFiles({ files, selected, onChange }: { files: string[]; selected: string[]; onChange: (files: string[]) => void }) {
  if (!files.length) return null;
  return <div className="mt-3 max-h-52 overflow-auto border border-stone-300 bg-white">{files.slice(0, 250).map((file) => <label key={file} className="flex items-start gap-2 border-b border-stone-200 p-2 text-[10px]"><input type="checkbox" checked={selected.includes(file)} onChange={() => onChange(selected.includes(file) ? selected.filter((item) => item !== file) : [...selected, file])} /><span className="break-all">{file}</span></label>)}</div>;
}
