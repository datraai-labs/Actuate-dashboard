/**
 * Actuate App — API client
 * Typed wrappers around all backend endpoints.
 */

// Default to the same-origin rewrite in next.config.ts so proxied HTTPS deployments do not
// point at the browser's localhost or trigger mixed-content failures.
const API_URL = process.env.NEXT_PUBLIC_API_URL || "/api";
const DEFAULT_API_KEY =
  process.env.NEXT_PUBLIC_API_KEY ?? process.env.NEXT_PUBLIC_DEV_API_KEY ?? "";

function authHeaders(apiKey?: string): Record<string, string> {
  const key = apiKey ?? DEFAULT_API_KEY;
  if (!key) {
    throw new Error(
      "No browser API key is configured. Set NEXT_PUBLIC_API_KEY for this local client " +
        "or connect the customer sign-in adapter."
    );
  }
  return { "X-API-Key": key };
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  apiKey?: string
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(apiKey),
      ...options.headers,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.detail ?? err.error ?? `HTTP ${res.status}`);
  }

  return res.json() as Promise<T>;
}

// ─── Sessions ────────────────────────────────────────────────────────────────
export async function listSessions(params: Record<string, string | number | boolean> = {}) {
  const qs = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => [k, String(v)])
  ).toString();
  return apiFetch<{
    items: Session[];
    total: number;
    page: number;
    page_size: number;
    has_more: boolean;
  }>(`/sessions${qs ? `?${qs}` : ""}`);
}

export async function getSession(id: string) {
  return apiFetch<Session>(`/sessions/${id}`);
}

export async function getSessionStatus(id: string) {
  return apiFetch<SessionStatus>(`/sessions/${id}/status`);
}

export async function getSessionResults(id: string) {
  return apiFetch<SessionResults>(`/sessions/${id}/results`);
}

export function getArtifactUrl(path: string) {
  if (!/^https?:\/\//.test(API_URL)) return path;
  return new URL(path, API_URL).toString();
}

export async function triggerPipelineRun(
  id: string,
  config?: Partial<SessionConfig>
) {
  return apiFetch<{ message: string; session_id: string }>(`/sessions/${id}/run`, {
    method: "POST",
    body: JSON.stringify({ config: config ?? null }),
  });
}

export async function listEpisodes(
  sessionId: string,
  params: Record<string, string | number> = {}
) {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  ).toString();
  return apiFetch<{
    items: Episode[];
    total: number;
    page: number;
    page_size: number;
    has_more: boolean;
  }>(`/sessions/${sessionId}/episodes${qs ? `?${qs}` : ""}`);
}

export async function updateConsent(
  id: string,
  consent_status: "pending" | "granted" | "revoked",
  subject_labels: string[] = []
) {
  return apiFetch<Session>(`/sessions/${id}/consent`, {
    method: "PATCH",
    body: JSON.stringify({ consent_status, subject_labels }),
  });
}

export async function listConsentSubjects(id: string) {
  return apiFetch<Array<{ subject_label: string; status: string; updated_at: string }>>(
    `/sessions/${id}/consent-subjects`
  );
}

export async function createSession(formData: FormData) {
  const res = await fetch(`${API_URL}/sessions`, {
    method: "POST",
    headers: authHeaders(),
    body: formData, // multipart — do NOT set Content-Type manually
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.detail ?? err.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<Session>;
}

export async function uploadSessionResumable(
  file: File,
  workspaceId: string,
  name: string,
  config: SessionConfig
) {
  const resumeKey = `actuate-upload:${workspaceId}:${file.name}:${file.size}:${file.lastModified}`;
  let uploadId = typeof window !== "undefined" ? window.localStorage.getItem(resumeKey) : null;
  let chunkSize = 8 * 1024 * 1024;
  let received = new Set<number>();

  if (uploadId) {
    try {
      const state = await apiFetch<{
        chunk_size?: number;
        received_parts: number[];
      }>(`/sources/uploads/${uploadId}`);
      chunkSize = state.chunk_size ?? chunkSize;
      received = new Set(state.received_parts);
    } catch {
      uploadId = null;
      window.localStorage.removeItem(resumeKey);
    }
  }
  if (!uploadId) {
    const started = await apiFetch<{
      upload_id: string;
      chunk_size: number;
      total_parts: number;
    }>("/sources/uploads", {
      method: "POST",
      body: JSON.stringify({
        workspace_id: workspaceId,
        name,
        filename: file.name,
        size_bytes: file.size,
        config,
      }),
    });
    uploadId = started.upload_id;
    chunkSize = started.chunk_size;
    window.localStorage.setItem(resumeKey, uploadId);
  }

  const totalParts = Math.ceil(file.size / chunkSize);
  for (let part = 0; part < totalParts; part += 1) {
    if (received.has(part)) continue;
    const form = new FormData();
    form.append("chunk", file.slice(part * chunkSize, Math.min(file.size, (part + 1) * chunkSize)));
    let response: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await fetch(`${API_URL}/sources/uploads/${uploadId}/parts/${part}`, {
        method: "PUT",
        headers: authHeaders(),
        body: form,
      });
      if (response.ok) break;
    }
    if (!response?.ok) throw new Error(`Upload failed at part ${part + 1} of ${totalParts}`);
  }
  const session = await apiFetch<Session>(`/sources/uploads/${uploadId}/complete`, {
    method: "POST",
  });
  window.localStorage.removeItem(resumeKey);
  return session;
}

export async function searchHuggingFace(query: string) {
  return apiFetch<{ datasets: HFDataset[] }>("/sources/huggingface/search", {
    method: "POST",
    body: JSON.stringify({ query, limit: 20 }),
  });
}

export async function listHuggingFaceFiles(repoId: string) {
  const [owner, repo] = repoId.split("/");
  return apiFetch<{ repo_id: string; detected_format: string; files: string[] }>(
    `/sources/huggingface/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/files`
  );
}

export async function listS3Objects(request: S3BrowseRequest) {
  return apiFetch<{ objects: S3Object[]; next_token?: string | null }>("/sources/s3/list", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export async function importRemoteSources(request: SourceImportRequest) {
  return apiFetch<Session[]>("/sources/import", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

// ─── Episodes ─────────────────────────────────────────────────────────────────
export async function getEpisode(id: string) {
  return apiFetch<Episode>(`/episodes/${id}`);
}

export async function getEpisodeOverlays(sessionId: string) {
  return apiFetch<EpisodeOverlays>(`/sessions/${sessionId}/overlays`);
}

export function getEpisodeVideoUrl(sessionId: string) {
  return `${API_URL}/sessions/${sessionId}/video`;
}

// ─── Workspaces ───────────────────────────────────────────────────────────────
export async function getWorkspaceSettings(workspaceId: string) {
  return apiFetch<WorkspaceSettings>(`/workspaces/${workspaceId}/settings`);
}

export async function listWorkspaces() {
  return apiFetch<Workspace[]>("/workspaces");
}

export async function updateWorkspaceMode(
  workspaceId: string,
  mode: "lab" | "company" | "individual"
) {
  return apiFetch<Workspace>(`/workspaces/${workspaceId}/mode`, {
    method: "PATCH",
    body: JSON.stringify({ mode }),
  });
}

export async function getOverview() {
  return apiFetch<Overview>("/overview");
}

export async function getCapabilities() {
  return apiFetch<ProductCapabilities>("/capabilities");
}

export async function createAPIKey(
  workspaceId: string,
  name: string,
  expiresAt?: string
) {
  return apiFetch<APIKeyCreated>(`/workspaces/${workspaceId}/api-keys`, {
    method: "POST",
    body: JSON.stringify({ name, expires_at: expiresAt ?? null }),
  });
}

export async function deleteAPIKey(workspaceId: string, keyId: string) {
  const res = await fetch(
    `${API_URL}/workspaces/${workspaceId}/api-keys/${keyId}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    }
  );
  if (!res.ok && res.status !== 204) {
    throw new Error(`HTTP ${res.status}`);
  }
}

// ─── Types (mirrored from shared-types for self-contained Next.js bundle) ────
export interface Session {
  id: string;
  workspace_id: string;
  name: string;
  status: string;
  consent_status: string;
  created_at: string;
  source: string;
  source_uri: string | null;
  raw_video_path: string | null;
  raw_imu_path: string | null;
  config_json: SessionConfig | null;
  heartbeat_at: string | null;
  last_error: string | null;
  attempt_count: number;
}

export interface SessionConfig {
  task?: string;
  rig?: string;
  embodiment?: string;
  outputs?: string[];
  redact_pii?: boolean;
  max_frames?: number | null;
  detected_source_format?: string;
}

export interface HFDataset {
  id: string;
  downloads?: number | null;
  private?: boolean | null;
  updated_at?: string | null;
}

export interface S3Role {
  role_arn: string;
  external_id?: string | null;
  region: string;
}

export interface S3BrowseRequest {
  bucket: string;
  prefix: string;
  role: S3Role;
  continuation_token?: string | null;
}

export interface S3Object {
  key: string;
  size_bytes: number;
  updated_at?: string;
}

export interface SourceImportRequest {
  workspace_id: string;
  source_type: "huggingface" | "s3";
  items: Array<{ name: string; uri: string }>;
  config: SessionConfig;
  hf_token?: string | null;
  s3_role?: S3Role | null;
}

export interface SessionStatus {
  session_id: string;
  status: string;
  current_stage: string | null;
  overall_progress: number;
  pipeline_runs: PipelineRun[];
}

export interface PipelineRun {
  id: string;
  session_id: string;
  stage: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  duration_seconds: number | null;
  error_message: string | null;
  log_output: string | null;
}

export interface ResultArtifact {
  name: string;
  kind:
    | "source_video"
    | "finished_video"
    | "contact_sheet"
    | "canonical"
    | "manifest"
    | "checkpoint"
    | "review_route"
    | "pipeline_artifact"
    | "rerun"
    | "export";
  url: string;
  size_bytes: number;
  format?: string;
  frames?: number;
}

export interface SessionResults {
  session_id: string;
  ready: boolean;
  source_video_url?: string | null;
  finished_video_url?: string | null;
  summary?: {
    status?: string;
    quality?: number | null;
    num_frames?: number;
    source_frames?: number | null;
    coverage?: number | null;
    sampled?: boolean;
    duration_seconds?: number | null;
    rig?: string;
    embodiment?: string;
    task?: string | null;
    stages?: Record<string, string>;
  };
  certificate?: {
    quality?: number | null;
    speed?: number | null;
    mistakes?: string[];
    components?: {
      sync_integrity?: number | null;
      calibration_completeness?: number | null;
      perception_confidence?: number | null;
      contact_consistency?: number | null;
      ik_convergence_rate?: number | null;
    };
    consent?: string;
    deliverable?: boolean;
  };
  episode_evidence?: {
    task?: string | null;
    task_paraphrases: string[];
    subtasks: Array<{ instruction: string; start_frame: number; end_frame: number; confidence?: number | null }>;
    action_intervals: Array<{ action_label: string; actor: string; start_frame: number; end_frame: number; start_time: number; end_time: number; confidence: number }>;
    mistakes: string[];
    tier?: string | null;
    consent?: string | null;
    pii_status?: string | null;
    deliverable: boolean;
    derivation_notes: Record<string, string>;
  };
  retargeting?: {
    status: string;
    note: string | null;
    eligible: boolean | null;
    ik_convergence: number | null;
    joint_limit_violations: number | null;
    collision_frames: number | null;
    temporal_discontinuities: number | null;
    reasons: string[];
    embodiments: string[];
  };
  artifacts: ResultArtifact[];
  artifact_errors: string[];
  manifest?: {
    result?: {
      sampled_source_frames?: number[];
      quality?: number | null;
      robot_actions?: string[];
    };
    not_produced?: Record<string, string | null>;
  };
}

export interface ProductCapabilities {
  rigs: Array<{
    id: string;
    description: string;
    cameras: string[];
    measured_channels: string[];
    depth_model: string;
    enabled: boolean;
    status: string;
  }>;
  embodiments: Array<{
    id: string;
    description: string;
    kinematic_model: boolean;
    real_data_validated: boolean;
    enabled: boolean;
  }>;
  exports: Array<{ id: string; enabled: boolean; status: string }>;
}

export interface Episode {
  id: string;
  session_id: string;
  episode_id_str: string;
  task_label: string | null;
  task_confidence: number | null;
  eis_score: number | null;
  retargeting_eligible: string;
  recommended_use: string | null;
  language_instruction: string | null;
  object_class: string | null;
  needs_human_review: boolean;
  task_classification_disagreement: boolean;
  confidence_tree_json: ConfidenceTreeNode | null;
  phases_json: PhaseSegment[] | null;
}

export interface ConfidenceTreeNode {
  label: string;
  confidence: number;
  children?: ConfidenceTreeNode[];
}

export interface PhaseSegment {
  phase: string;
  startTime: number;
  endTime: number;
  primitives?: string[];
}

export interface HandKeypoint {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface HandPoseFrame {
  timestamp: number;
  left?: HandKeypoint[];
  right?: HandKeypoint[];
}

export interface ObjectTrack {
  id: string;
  className: string;
  score: number | null;
  calibrated: boolean;
  frames: Array<{ timestamp: number; bbox: [number, number, number, number] }>;
}

export interface EpisodeOverlays {
  handPose: HandPoseFrame[];
  objectTracks: ObjectTrack[];
  depthFrames: unknown[];
}

export interface WorkspaceSettings {
  workspace: Workspace;
  api_keys: APIKey[];
  members: { id: string; email: string }[];
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  mode: "lab" | "company" | "individual";
  created_at: string;
}

export interface Overview {
  datasets_uploaded: number;
  processing_runs: number;
  processing_seconds: number;
  total_frames: number | null;
  successful_jobs: number;
  failed_jobs: number;
  storage_bytes: number;
  api_requests: number | null;
  recent_runs: Array<{
    id: string;
    name: string;
    status: string;
    created_at: string;
    config: SessionConfig | null;
  }>;
}

export interface APIKey {
  id: string;
  workspace_id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

export interface APIKeyCreated extends APIKey {
  plaintext_key: string;
}
