// ─── Pipeline Stage Names ─────────────────────────────────────────────────────
// These mirror the exact stage names used in Actuate's pipeline.log output
export type PipelineStage =
  | "01_ingest"
  | "02_preprocess"
  | "03_depth_estimation"
  | "04_hand_pose"
  | "05_object_detection"
  | "06_phase_segmentation"
  | "07_episode_extraction"
  | "08_task_labeling"
  | "09_quality_certificate";

export type PipelineStageStatus = "pending" | "running" | "completed" | "failed" | "skipped";

// ─── Pipeline Run ─────────────────────────────────────────────────────────────
export interface PipelineRun {
  id: string;
  sessionId: string;
  stage: PipelineStage;
  status: PipelineStageStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationSeconds: number | null;
  errorMessage: string | null;
  logOutput: string | null;
}

// ─── Session ──────────────────────────────────────────────────────────────────
export type SessionStatus =
  | "created"
  | "uploading"
  | "queued"
  | "running"
  | "completed"
  | "failed";

export type ConsentStatus = "pending" | "granted" | "revoked";

export type IMUSource = "internal" | "external" | "none";
export type DepthMode = "stereo" | "lidar" | "monocular_estimate";

export interface SessionConfig {
  imuSource: IMUSource;
  depthMode: DepthMode;
  episodeSplitThreshold?: number;
  minEpisodeDuration?: number;
  targetTaskLabel?: string;
}

export interface Session {
  id: string;
  workspaceId: string;
  name: string;
  status: SessionStatus;
  consentStatus: ConsentStatus;
  createdAt: string;
  rawVideoPath: string | null;
  rawImuPath: string | null;
  config: SessionConfig;
  // Derived / aggregated
  episodeCount?: number;
  avgEisScore?: number | null;
  currentStage?: PipelineStage | null;
  overallProgress?: number; // 0–100
}

// ─── Episode ──────────────────────────────────────────────────────────────────
export type RetargetingEligibility = "eligible" | "ineligible" | "needs_review";
export type RecommendedUse =
  | "imitation_learning"
  | "reward_modeling"
  | "demonstration"
  | "discard";

export interface ConfidenceTreeNode {
  label: string;
  confidence: number;
  children?: ConfidenceTreeNode[];
}

export interface Episode {
  id: string;
  sessionId: string;
  episodeIdStr: string;    // e.g. "ep_003"
  taskLabel: string | null;
  taskConfidence: number | null;
  eisScore: number | null; // 0.0–1.0
  retargetingEligible: RetargetingEligibility;
  recommendedUse: RecommendedUse | null;
  languageInstruction: string | null;
  objectClass: string | null;
  needsHumanReview: boolean;
  taskClassificationDisagreement: boolean;
  confidenceTree: ConfidenceTreeNode | null;
  // Phase timeline
  phases?: PhaseSegment[];
}

export interface PhaseSegment {
  phase: "reach" | "grasp" | "manipulate" | "release" | "idle";
  startTime: number;  // seconds
  endTime: number;
  primitives?: string[];
}

// ─── Overlay Data (from /episodes/:id/overlays) ────────────────────────────
export interface HandKeypoint {
  x: number;  // normalized 0–1
  y: number;
  z?: number;
  visibility?: number;
}

export interface HandPoseFrame {
  timestamp: number;  // seconds
  left?: HandKeypoint[];   // 21 keypoints
  right?: HandKeypoint[];
}

export interface ObjectTrack {
  id: string;
  className: string;
  confidence: number;
  frames: Array<{
    timestamp: number;
    bbox: [number, number, number, number]; // [x, y, w, h] normalized
  }>;
}

export interface DepthFrame {
  timestamp: number;
  // Depth data is sent as a base64-encoded float32 array for canvas rendering
  dataBase64: string;
  width: number;
  height: number;
  minDepth: number;
  maxDepth: number;
}

export interface EpisodeOverlays {
  handPose: HandPoseFrame[];
  objectTracks: ObjectTrack[];
  depthFrames: DepthFrame[];
}

// ─── Workspace ────────────────────────────────────────────────────────────────
export interface Workspace {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface WorkspaceMember {
  id: string;
  email: string;
  role: "owner" | "admin" | "member";
  joinedAt: string;
}

export interface APIKey {
  id: string;
  workspaceId: string;
  name: string;
  keyPrefix: string;   // e.g. "act_..." — full key only shown on creation
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

// ─── API Response Wrappers ────────────────────────────────────────────────────
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface APIError {
  error: string;
  detail?: string;
  code?: string;
}

// ─── Session Filter / Query Params ────────────────────────────────────────────
export interface SessionFilters {
  status?: SessionStatus;
  consentStatus?: ConsentStatus;
  taskLabel?: string;
  eisMin?: number;
  eisMax?: number;
  needsReview?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}
