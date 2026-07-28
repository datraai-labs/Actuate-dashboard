"""
Pydantic request/response schemas.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, Field


# ─── Workspace ────────────────────────────────────────────────────────────────
class WorkspaceCreate(BaseModel):
    name: str
    slug: str


class WorkspaceOut(BaseModel):
    id: str
    name: str
    slug: str
    created_at: datetime

    model_config = {"from_attributes": True}


# ─── API Key ──────────────────────────────────────────────────────────────────
class APIKeyCreate(BaseModel):
    name: str
    expires_at: Optional[datetime] = None


class APIKeyOut(BaseModel):
    id: str
    workspace_id: str
    name: str
    key_prefix: str
    created_at: datetime
    last_used_at: Optional[datetime]
    expires_at: Optional[datetime]

    model_config = {"from_attributes": True}


class APIKeyCreated(APIKeyOut):
    """Returned only once — includes the full plaintext key."""
    plaintext_key: str


# ─── Session ──────────────────────────────────────────────────────────────────
class SessionConfig(BaseModel):
    imu_source: str = Field(default="internal", pattern="^(internal|external|none)$")
    depth_mode: str = Field(default="monocular_estimate", pattern="^(stereo|lidar|monocular_estimate)$")
    task: Optional[str] = None
    rig: Optional[str] = None
    embodiment: Optional[str] = None
    outputs: List[str] = Field(default_factory=list)
    episode_split_threshold: Optional[float] = None
    min_episode_duration: Optional[float] = None
    target_task_label: Optional[str] = None


class SessionCreate(BaseModel):
    name: str
    workspace_id: str
    config: SessionConfig = Field(default_factory=SessionConfig)


class ConsentUpdate(BaseModel):
    consent_status: str = Field(..., pattern="^(pending|granted|revoked)$")


class PipelineRunTrigger(BaseModel):
    config: Optional[SessionConfig] = None


class SessionOut(BaseModel):
    id: str
    workspace_id: str
    name: str
    status: str
    consent_status: str
    created_at: datetime
    raw_video_path: Optional[str]
    raw_imu_path: Optional[str]
    config_json: Optional[dict]

    model_config = {"from_attributes": True}


class SessionStatusOut(BaseModel):
    session_id: str
    status: str
    current_stage: Optional[str]
    overall_progress: int  # 0–100
    pipeline_runs: List["PipelineRunOut"]


# ─── Pipeline Run ─────────────────────────────────────────────────────────────
class PipelineRunOut(BaseModel):
    id: str
    session_id: str
    stage: str
    status: str
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    duration_seconds: Optional[float]
    error_message: Optional[str]
    log_output: Optional[str]

    model_config = {"from_attributes": True}


# ─── Episode ──────────────────────────────────────────────────────────────────
class EpisodeOut(BaseModel):
    id: str
    session_id: str
    episode_id_str: str
    task_label: Optional[str]
    task_confidence: Optional[float]
    eis_score: Optional[float]
    retargeting_eligible: str
    recommended_use: Optional[str]
    language_instruction: Optional[str]
    object_class: Optional[str]
    needs_human_review: bool
    task_classification_disagreement: bool
    confidence_tree_json: Optional[Any]
    phases_json: Optional[Any]

    model_config = {"from_attributes": True}


# ─── Pagination ───────────────────────────────────────────────────────────────
class PaginatedSessions(BaseModel):
    items: List[SessionOut]
    total: int
    page: int
    page_size: int
    has_more: bool


class PaginatedEpisodes(BaseModel):
    items: List[EpisodeOut]
    total: int
    page: int
    page_size: int
    has_more: bool
