"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { createSession, triggerPipelineRun } from "@/lib/api";
import { Upload, Play, ChevronLeft, Loader2, FileVideo, FileText } from "lucide-react";
import Link from "next/link";

const DEFAULT_WORKSPACE_ID = "default"; // replaced by real workspace lookup later

export default function NewSessionPage() {
  const router = useRouter();
  const videoRef = useRef<HTMLInputElement>(null);
  const imuRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [imuSource, setImuSource] = useState("internal");
  const [depthMode, setDepthMode] = useState("monocular_estimate");
  const [autoRun, setAutoRun] = useState(true);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [imuFile, setImuFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Session name is required"); return; }

    setLoading(true);
    setError(null);

    try {
      const fd = new FormData();
      fd.append("name", name.trim());
      fd.append("workspace_id", DEFAULT_WORKSPACE_ID);
      fd.append("imu_source", imuSource);
      fd.append("depth_mode", depthMode);
      if (videoFile) fd.append("video_file", videoFile);
      if (imuFile) fd.append("imu_file", imuFile);

      const session = await createSession(fd);

      if (autoRun) {
        await triggerPipelineRun(session.id, { imu_source: imuSource, depth_mode: depthMode });
      }

      router.push(`/sessions/${session.id}`);
    } catch (e: unknown) {
      setError((e as Error).message);
      setLoading(false);
    }
  }

  return (
    <div className="p-8 max-w-2xl mx-auto space-y-6">
      {/* Back */}
      <Link
        href="/sessions"
        className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] mb-6 w-fit text-gray-500 hover:text-black transition-colors"
      >
        <ChevronLeft size={12} /> Back to Sessions
      </Link>

      <h1 className="text-3xl font-medium tracking-[0.05em] text-gray-900 uppercase mb-1">New Session</h1>
      <p className="serif-editorial text-sm mb-8 text-gray-600">
        Configure pipeline parameters and upload session raw data.
      </p>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Session Name */}
        <div>
          <label className="block text-[10px] font-medium uppercase tracking-[0.1em] mb-2 text-gray-500">
            SESSION NAME *
          </label>
          <input
            id="new-session-name"
            className="input text-xs"
            placeholder="e.g. pick_place_trial_07"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        {/* File Uploads */}
        <div className="space-y-3">
          <label className="block text-[10px] font-medium uppercase tracking-[0.1em] mb-1 text-gray-500">
            UPLOAD FILES
          </label>

          <DropZone
            label="Video File"
            accept="video/*"
            file={videoFile}
            onFile={setVideoFile}
            inputRef={videoRef}
            icon={<FileVideo size={18} />}
            id="upload-video"
          />
          <DropZone
            label="IMU Data (optional)"
            accept=".csv,.imu,.json"
            file={imuFile}
            onFile={setImuFile}
            inputRef={imuRef}
            icon={<FileText size={18} />}
            id="upload-imu"
          />
        </div>

        {/* Pipeline Config */}
        <div
          className="card px-5 py-4 space-y-4"
        >
          <p className="text-xs font-medium uppercase tracking-[0.05em] text-gray-900 font-semibold">Pipeline Configuration</p>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[9px] font-medium uppercase tracking-[0.08em] mb-2 text-gray-500">
                IMU SOURCE
              </label>
              <select
                id="config-imu-source"
                className="input select text-xs"
                value={imuSource}
                onChange={(e) => setImuSource(e.target.value)}
              >
                <option value="internal">Internal</option>
                <option value="external">External</option>
                <option value="none">None</option>
              </select>
            </div>
            <div>
              <label className="block text-[9px] font-medium uppercase tracking-[0.08em] mb-2 text-gray-500">
                DEPTH MODE
              </label>
              <select
                id="config-depth-mode"
                className="input select text-xs"
                value={depthMode}
                onChange={(e) => setDepthMode(e.target.value)}
              >
                <option value="monocular_estimate">Monocular Estimate</option>
                <option value="stereo">Stereo</option>
                <option value="lidar">LiDAR</option>
              </select>
            </div>
          </div>

          {/* Consent notice */}
          <div
            className="flex items-start gap-2 px-3.5 py-3 border text-xs font-mono"
            style={{ background: "transparent", borderColor: "rgba(0,0,0,0.08)", color: "#666666" }}
          >
            Consent will be set to pending by default. You can grant or revoke it from the session review screen.
          </div>
        </div>

        {/* Auto-run toggle */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.05em] text-gray-900 font-semibold">Run pipeline immediately</p>
            <p className="text-[11px] font-mono mt-1 text-gray-500">
              Queues the pipeline job after upload completes
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoRun}
            id="auto-run-toggle"
            className={`relative w-9 h-5 border transition-colors ${autoRun ? "bg-black border-black" : "border-gray-300"}`}
            style={{ background: "transparent", borderRadius: "1px" }}
            onClick={() => setAutoRun((v) => !v)}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-3 h-3 transition-transform ${autoRun ? "translate-x-4 bg-white" : "bg-gray-400"}`}
              style={{ borderRadius: "0px" }}
            />
          </button>
        </div>

        {error && (
          <div
            className="px-4 py-3 text-xs font-mono uppercase tracking-[0.02em] border"
            style={{ background: "transparent", color: "#ef4444", borderColor: "rgba(239,68,68,0.2)" }}
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary w-full justify-center py-3"
          disabled={loading}
          id="new-session-submit"
        >
          {loading ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Upload size={13} />
          )}
          {loading ? "Uploading…" : autoRun ? "Upload & Run Pipeline" : "Upload Session"}
        </button>
      </form>
    </div>
  );
}

function DropZone({
  label, accept, file, onFile, inputRef, icon, id,
}: {
  label: string;
  accept: string;
  file: File | null;
  onFile: (f: File) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  icon: React.ReactNode;
  id: string;
}) {
  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  }

  return (
    <div
      className="border border-dashed p-5 cursor-pointer transition-all"
      style={{
        borderColor: file ? "#ffffff" : "var(--color-surface-border)",
        background: file ? "rgba(255,255,255,0.01)" : "transparent",
        borderRadius: "2px",
      }}
      onClick={() => inputRef.current?.click()}
      onDrop={handleDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />
      <div className="flex items-center gap-3">
        <div style={{ color: file ? "#ffffff" : "#666666" }}>
          {icon}
        </div>
        <div>
          <p className="text-xs font-mono" style={{ color: file ? "#ffffff" : "#888888" }}>
            {file ? file.name : `Drop ${label} here or click to browse`}
          </p>
          {file && (
            <p className="text-[10px] font-mono mt-1 text-gray-500">
              {(file.size / 1024 / 1024).toFixed(1)} MB
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
