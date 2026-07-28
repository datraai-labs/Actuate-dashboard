"""Workspace overview backed only by persisted API state."""
import os
from pathlib import Path

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from auth import API_KEY_HEADER, get_current_workspace
from database import get_db
from models import PipelineRun, Session as SessionModel

router = APIRouter()
STORAGE_ROOT = Path(os.getenv("STORAGE_ROOT", "./local_storage"))


def _file_size(path_value: str | None) -> int:
    if not path_value:
        return 0
    try:
        path = Path(path_value)
        return path.stat().st_size if path.is_file() else 0
    except OSError:
        return 0


def _directory_size(path: Path) -> int:
    if not path.exists():
        return 0
    total = 0
    for item in path.rglob("*"):
        if item.is_file():
            try:
                total += item.stat().st_size
            except OSError:
                continue
    return total


@router.get("")
def get_overview(
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    """Return observable workspace metrics; unsupported metrics remain null."""
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    sessions = (
        db.query(SessionModel)
        .filter(SessionModel.workspace_id == workspace.id)
        .order_by(SessionModel.created_at.desc())
        .all()
    )
    session_ids = [session.id for session in sessions]

    duration_seconds = 0.0
    if session_ids:
        duration_seconds = (
            db.query(func.coalesce(func.sum(PipelineRun.duration_seconds), 0.0))
            .filter(PipelineRun.session_id.in_(session_ids))
            .scalar()
            or 0.0
        )

    storage_bytes = sum(
        _file_size(session.raw_video_path) + _file_size(session.raw_imu_path)
        for session in sessions
    )
    storage_bytes += sum(
        _directory_size(STORAGE_ROOT / "processed" / session.id)
        for session in sessions
    )

    return {
        "datasets_uploaded": sum(
            1 for session in sessions
            if session.raw_video_path or session.raw_imu_path
        ),
        "processing_runs": sum(
            1 for session in sessions if session.status != "created"
        ),
        "processing_seconds": duration_seconds,
        "total_frames": None,
        "successful_jobs": sum(
            1 for session in sessions if session.status == "completed"
        ),
        "failed_jobs": sum(
            1 for session in sessions if session.status == "failed"
        ),
        "storage_bytes": storage_bytes,
        "api_requests": None,
        "recent_runs": [
            {
                "id": session.id,
                "name": session.name,
                "status": session.status,
                "created_at": session.created_at,
                "config": session.config_json,
            }
            for session in sessions[:8]
        ],
    }
