"""
Pydantic request/response schemas.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any, List, Literal, Optional
from pydantic import BaseModel, Field


# ─── Workspace ────────────────────────────────────────────────────────────────
class WorkspaceCreate(BaseModel):
    name: str
    slug: str
    mode: Literal["lab", "company", "individual"] = "individual"


class WorkspaceOut(BaseModel):
    id: str
    name: str
    slug: str
    mode: str
    created_at: datetime

    model_config = {"from_attributes": True}


class WorkspaceModeUpdate(BaseModel):
    mode: Literal["lab", "company", "individual"]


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
    task: Optional[str] = None
    rig: Optional[str] = None
    embodiment: Optional[str] = None
    outputs: List[str] = Field(default_factory=list)
    redact_pii: bool = True
    max_frames: Optional[int] = Field(default=None, ge=2)
    model_config = {"extra": "forbid"}


class UploadInit(BaseModel):
    workspace_id: str
    name: str
    filename: str
    size_bytes: int = Field(gt=0)
    sha256: Optional[str] = Field(default=None, pattern="^[a-fA-F0-9]{64}$")
    config: SessionConfig = Field(default_factory=SessionConfig)


class SourceImportItem(BaseModel):
    name: str
    uri: str


class S3Role(BaseModel):
    role_arn: str = Field(pattern="^arn:aws:iam::[0-9]{12}:role/.+")
    external_id: Optional[str] = None
    region: str = "us-east-1"


class SourceImportRequest(BaseModel):
    workspace_id: str
    source_type: Literal["huggingface", "s3"]
    items: List[SourceImportItem] = Field(min_length=1, max_length=100)
    config: SessionConfig = Field(default_factory=SessionConfig)
    hf_token: Optional[str] = None
    s3_role: Optional[S3Role] = None


class HuggingFaceSearch(BaseModel):
    query: str = ""
    limit: int = Field(default=20, ge=1, le=50)
    token: Optional[str] = None


class S3Browse(BaseModel):
    bucket: str
    prefix: str = ""
    role: S3Role
    continuation_token: Optional[str] = None


class SessionCreate(BaseModel):
    name: str
    workspace_id: str
    config: SessionConfig = Field(default_factory=SessionConfig)


class ConsentUpdate(BaseModel):
    consent_status: str = Field(..., pattern="^(pending|granted|revoked)$")
    subject_labels: List[str] = Field(default_factory=list, max_length=100)


class ConsentSubjectOut(BaseModel):
    subject_label: str
    status: str
    updated_at: datetime


class PipelineRunTrigger(BaseModel):
    config: Optional[SessionConfig] = None


class SessionOut(BaseModel):
    id: str
    workspace_id: str
    name: str
    status: str
    consent_status: str
    created_at: datetime
    source: str
    source_uri: Optional[str]
    raw_video_path: Optional[str]
    raw_imu_path: Optional[str]
    config_json: Optional[dict]
    heartbeat_at: Optional[datetime]
    last_error: Optional[str]
    attempt_count: int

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
