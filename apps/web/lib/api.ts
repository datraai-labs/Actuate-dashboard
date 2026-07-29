/**
 * Actuate App — API client
 * Typed wrappers around all backend endpoints.
 */

// Default to a same-origin path that next.config.ts rewrites to the API. Keeping the
// browser on one origin is what makes this work behind an HTTPS proxy. Set
// NEXT_PUBLIC_API_URL only when the API is directly reachable from the browser.
const API_URL = process.env.NEXT_PUBLIC_API_URL || "/api";
const DEFAULT_API_KEY =
  process.env.NEXT_PUBLIC_DEV_API_KEY ??
  (process.env.NODE_ENV === "development" ? "dev_actuate_key_000" : "");

function authHeaders(apiKey?: string): Record<string, string> {
  const key = apiKey ?? DEFAULT_API_KEY;
  if (!key) {
    throw new Error(
      "Customer authentication is not connected. Configure the server-side auth adapter."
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
  // API_URL may be a same-origin path ("/api"), which `new URL` rejects as a base.
  // Storage paths are already root-relative, so they resolve against the page origin
  // and reach the API through the /storage rewrite.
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
  consent_status: "pending" | "granted" | "revoked"
) {
  return apiFetch<Session>(`/sessions/${id}/consent`, {
    method: "PATCH",
    body: JSON.stringify({ consent_status }),
  });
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

export async function getOverview() {
  return apiFetch<Overview>("/overview");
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
  raw_video_path: string | null;
  raw_imu_path: string | null;
  config_json: SessionConfig | null;
}

export interface SessionConfig {
  imu_source: string;
  depth_mode: string;
  task?: string;
  rig?: string;
  embodiment?: string;
  outputs?: string[];
  episode_split_threshold?: number;
  min_episode_duration?: number;
  target_task_label?: string;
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
  confidence: number;
  frames: Array<{ timestamp: number; bbox: [number, number, number, number] }>;
}

export interface EpisodeOverlays {
  handPose: HandPoseFrame[];
  objectTracks: ObjectTrack[];
  depthFrames: unknown[];
}

export interface WorkspaceSettings {
  workspace: { id: string; name: string; slug: string; created_at: string };
  api_keys: APIKey[];
  members: { id: string; email: string }[];
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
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
