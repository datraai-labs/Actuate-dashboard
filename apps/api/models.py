"""
SQLAlchemy ORM models.
Schema mirrors the spec exactly; compatible with SQLite (dev) and Postgres (prod).
"""
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    String, Text, Float, Integer, Boolean,
    DateTime, ForeignKey, JSON, Enum as SAEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _uuid() -> str:
    return str(uuid.uuid4())


# ─── Workspace ────────────────────────────────────────────────────────────────
class Workspace(Base):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="individual")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    users: Mapped[list["User"]] = relationship("User", back_populates="workspace")
    sessions: Mapped[list["Session"]] = relationship("Session", back_populates="workspace")
    api_keys: Mapped[list["APIKey"]] = relationship("APIKey", back_populates="workspace")


# ─── User ─────────────────────────────────────────────────────────────────────
class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    workspace_id: Mapped[str] = mapped_column(String(36), ForeignKey("workspaces.id"), nullable=False)

    workspace: Mapped["Workspace"] = relationship("Workspace", back_populates="users")


# ─── API Key ──────────────────────────────────────────────────────────────────
class APIKey(Base):
    __tablename__ = "api_keys"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(String(36), ForeignKey("workspaces.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    key_hash: Mapped[str] = mapped_column(String(255), nullable=False)  # bcrypt hash
    key_prefix: Mapped[str] = mapped_column(String(10), nullable=False)  # "act_xxxx"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    workspace: Mapped["Workspace"] = relationship("Workspace", back_populates="api_keys")


# ─── Session ──────────────────────────────────────────────────────────────────
class Session(Base):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    workspace_id: Mapped[str] = mapped_column(String(36), ForeignKey("workspaces.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[str] = mapped_column(
        SAEnum("created", "uploading", "queued", "running", "completed", "failed",
               name="session_status"),
        default="created",
        nullable=False,
    )
    consent_status: Mapped[str] = mapped_column(
        SAEnum("pending", "granted", "revoked", name="consent_status"),
        default="pending",
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    source: Mapped[str] = mapped_column(String(50), nullable=False, default="local_upload")
    source_uri: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_video_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    raw_imu_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    config_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    workspace: Mapped["Workspace"] = relationship("Workspace", back_populates="sessions")
    episodes: Mapped[list["Episode"]] = relationship("Episode", back_populates="session", cascade="all, delete-orphan")
    pipeline_runs: Mapped[list["PipelineRun"]] = relationship("PipelineRun", back_populates="session", cascade="all, delete-orphan")


class ConsentEvent(Base):
    """Append-only per-subject consent history; session status is a derived summary."""
    __tablename__ = "consent_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("sessions.id"), nullable=False, index=True
    )
    subject_label: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


# ─── Episode ──────────────────────────────────────────────────────────────────
class Episode(Base):
    __tablename__ = "episodes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id"), nullable=False)
    episode_id_str: Mapped[str] = mapped_column(String(50), nullable=False)  # "ep_001"
    task_label: Mapped[str | None] = mapped_column(String(500), nullable=True)
    task_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    eis_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    retargeting_eligible: Mapped[str] = mapped_column(
        SAEnum("eligible", "ineligible", "needs_review", name="retargeting_eligible"),
        default="needs_review",
        nullable=False,
    )
    recommended_use: Mapped[str | None] = mapped_column(String(100), nullable=True)
    language_instruction: Mapped[str | None] = mapped_column(Text, nullable=True)
    object_class: Mapped[str | None] = mapped_column(String(255), nullable=True)
    needs_human_review: Mapped[bool] = mapped_column(Boolean, default=False)
    task_classification_disagreement: Mapped[bool] = mapped_column(Boolean, default=False)
    confidence_tree_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    phases_json: Mapped[list | None] = mapped_column(JSON, nullable=True)  # PhaseSegment[]

    session: Mapped["Session"] = relationship("Session", back_populates="episodes")


# ─── Pipeline Run ─────────────────────────────────────────────────────────────
class PipelineRun(Base):
    __tablename__ = "pipeline_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(String(36), ForeignKey("sessions.id"), nullable=False)
    stage: Mapped[str] = mapped_column(String(50), nullable=False)  # e.g. "01_ingest"
    status: Mapped[str] = mapped_column(
        SAEnum("pending", "running", "completed", "failed", "skipped", name="stage_status"),
        default="pending",
        nullable=False,
    )
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    log_output: Mapped[str | None] = mapped_column(Text, nullable=True)

    session: Mapped["Session"] = relationship("Session", back_populates="pipeline_runs")
