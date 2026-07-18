/**
 * Actuate App — API client
 * Typed wrappers around all backend endpoints.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const DEFAULT_API_KEY = process.env.NEXT_PUBLIC_DEV_API_KEY ?? "dev_actuate_key_000";

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  apiKey?: string
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey ?? DEFAULT_API_KEY,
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
    headers: { "X-API-Key": DEFAULT_API_KEY },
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
      headers: { "X-API-Key": DEFAULT_API_KEY },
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
