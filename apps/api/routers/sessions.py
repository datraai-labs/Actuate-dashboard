"""
Sessions router.
Handles upload, listing, status polling, pipeline triggering, and consent.
"""
import json
import os
import threading
import uuid
from pathlib import Path
from typing import Optional
import aiofiles

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import func

from database import get_db
from models import Session as SessionModel, PipelineRun, Episode
from schemas import (
    SessionOut, SessionCreate, SessionConfig, ConsentUpdate,
    PipelineRunTrigger, SessionStatusOut, PipelineRunOut,
    PaginatedSessions, PaginatedEpisodes, EpisodeOut,
)
from auth import get_current_workspace, API_KEY_HEADER
from fastapi.security import APIKeyHeader

STORAGE_ROOT = os.getenv("STORAGE_ROOT", "./local_storage")
PIPELINE_STAGES = [
    "ingest", "perceive", "canonical", "label_actions", "retarget",
    "certify", "language", "package", "viz",
]

router = APIRouter()


def _get_db_and_workspace(
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    return db, workspace


# ─── POST /sessions ───────────────────────────────────────────────────────────
@router.post("", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
async def create_session(
    name: str = Form(...),
    workspace_id: str = Form(...),
    imu_source: str = Form(default="internal"),
    depth_mode: str = Form(default="monocular_estimate"),
    task: Optional[str] = Form(default=None),
    rig: Optional[str] = Form(default=None),
    embodiment: Optional[str] = Form(default=None),
    outputs: Optional[str] = Form(default=None),
    video_file: Optional[UploadFile] = File(default=None),
    imu_file: Optional[UploadFile] = File(default=None),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session_id = str(uuid.uuid4())

    # Save uploaded files
    raw_dir = os.path.join(STORAGE_ROOT, "raw", session_id)
    os.makedirs(raw_dir, exist_ok=True)

    raw_video_path = None
    raw_imu_path = None

    if video_file:
        suffix = Path(video_file.filename or "raw.mp4").suffix.lower()
        if suffix not in {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}:
            suffix = ".mp4"
        video_path = os.path.join(raw_dir, f"raw{suffix}")
        async with aiofiles.open(video_path, "wb") as f:
            while chunk := await video_file.read(1024 * 1024):
                await f.write(chunk)
        raw_video_path = video_path

    if imu_file:
        ext = os.path.splitext(imu_file.filename or "imu.csv")[1] or ".csv"
        filename = "imu.json" if ext.lower() == ".json" else "imu.csv"
        imu_path = os.path.join(raw_dir, filename)
        async with aiofiles.open(imu_path, "wb") as f:
            while chunk := await imu_file.read(1024 * 1024):
                await f.write(chunk)
        raw_imu_path = imu_path

    config = {
        "imu_source": imu_source,
        "depth_mode": depth_mode,
        "task": task,
        "rig": rig,
        "embodiment": embodiment,
        "outputs": [
            value for value in (outputs or "").split(",") if value
        ],
    }

    session = SessionModel(
        id=session_id,
        workspace_id=workspace.id,
        name=name,
        status="created",
        consent_status="pending",
        raw_video_path=raw_video_path,
        raw_imu_path=raw_imu_path,
        config_json=config,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


# ─── GET /sessions ─────────────────────────────────────────────────────────────
@router.get("", response_model=PaginatedSessions)
def list_sessions(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    consent_status: Optional[str] = Query(default=None),
    task_label: Optional[str] = Query(default=None),
    eis_min: Optional[float] = Query(default=None),
    eis_max: Optional[float] = Query(default=None),
    needs_review: Optional[bool] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    query = db.query(SessionModel).filter(SessionModel.workspace_id == workspace.id)

    if status_filter:
        query = query.filter(SessionModel.status == status_filter)
    if consent_status:
        query = query.filter(SessionModel.consent_status == consent_status)
    if search:
        query = query.filter(SessionModel.name.contains(search))

    total = query.count()
    sessions = query.order_by(SessionModel.created_at.desc()) \
                    .offset((page - 1) * page_size) \
                    .limit(page_size) \
                    .all()

    return PaginatedSessions(
        items=sessions,
        total=total,
        page=page,
        page_size=page_size,
        has_more=(page * page_size) < total,
    )


# ─── GET /sessions/:id ────────────────────────────────────────────────────────
@router.get("/{session_id}", response_model=SessionOut)
def get_session(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)
    return session


# ─── GET /sessions/:id/status ─────────────────────────────────────────────────
@router.get("/{session_id}/status", response_model=SessionStatusOut)
def get_session_status(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)

    rows = (
        db.query(PipelineRun)
        .filter(PipelineRun.session_id == session_id)
        .all()
    )
    by_stage = {row.stage: row for row in rows}
    runs = [by_stage[name] for name in PIPELINE_STAGES if name in by_stage]
    finished = sum(1 for row in runs if row.status in ("completed", "skipped"))
    overall_progress = int((finished / len(PIPELINE_STAGES)) * 100)
    current = next((row.stage for row in runs if row.status == "running"), None)
    if current is None and session.status == "running":
        current = next((row.stage for row in runs if row.status == "pending"), None)
    return SessionStatusOut(
        session_id=session_id,
        status=session.status,
        current_stage=current,
        overall_progress=100 if session.status == "completed" else overall_progress,
        pipeline_runs=runs,
    )


# ─── POST /sessions/:id/run ───────────────────────────────────────────────────
@router.post("/{session_id}/run", status_code=status.HTTP_202_ACCEPTED)
async def trigger_pipeline_run(
    session_id: str,
    body: PipelineRunTrigger = PipelineRunTrigger(),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)

    # 1. Enforce local consent status check
    if session.consent_status != "granted":
        raise HTTPException(
            status_code=400,
            detail=f"Pipeline run rejected: consent status is '{session.consent_status}' (must be 'granted')"
        )

    # Update config if provided in request
    if body.config:
        session.config_json = body.config.model_dump()
        db.commit()

    # Clear local PipelineRun and Episode tables for a fresh re-run
    db.query(PipelineRun).filter(PipelineRun.session_id == session_id).delete()
    db.query(Episode).filter(Episode.session_id == session_id).delete()
    db.commit()

    session.status = "queued"
    db.commit()

    worker_mode = os.getenv("ACTUATE_WORKER_MODE", "thread").lower()
    if worker_mode == "rq":
        try:
            from worker.queue import enqueue_pipeline_job

            enqueue_pipeline_job(session_id)
        except Exception as exc:
            session.status = "failed"
            db.commit()
            raise HTTPException(503, detail=f"Could not enqueue Actuate job: {exc}") from exc
    else:
        from worker.pipeline_runner import run_pipeline_job

        threading.Thread(
            target=run_pipeline_job,
            args=(session_id,),
            name=f"actuate-{session_id[:8]}",
            daemon=True,
        ).start()

    return {
        "message": "Actuate Core job queued",
        "session_id": session_id,
        "worker_mode": worker_mode,
    }


# ─── GET /sessions/:id/episodes ───────────────────────────────────────────────
@router.get("/{session_id}/episodes", response_model=PaginatedEpisodes)
def list_episodes(
    session_id: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)

    query = db.query(Episode).filter(Episode.session_id == session_id)
    total = query.count()
    episodes = query.offset((page - 1) * page_size).limit(page_size).all()

    return PaginatedEpisodes(
        items=episodes,
        total=total,
        page=page,
        page_size=page_size,
        has_more=(page * page_size) < total,
    )


# ─── PATCH /sessions/:id/consent ─────────────────────────────────────────────
@router.patch("/{session_id}/consent", response_model=SessionOut)
def update_consent(
    session_id: str,
    body: ConsentUpdate,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)
    
    # Update local database
    session.consent_status = body.consent_status
    db.commit()
    db.refresh(session)
    
    return session


# ─── GET /sessions/:id/results ───────────────────────────────────────────────
@router.get("/{session_id}/results")
def get_session_results(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)

    return _local_result_payload(session_id)


# ─── GET /sessions/:id/video ─────────────────────────────────────────────────
@router.get("/{session_id}/video")
def get_session_video(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)
    
    result = _local_result_payload(session_id, include_internal=True)
    preview = result.get("finished_video_path")
    raw = _get_session_or_404(db, session_id, workspace.id).raw_video_path
    selected = Path(preview) if preview else (Path(raw) if raw else None)
    if selected is None or not selected.exists():
        raise HTTPException(404, detail="No source or finished video is available")
    return FileResponse(selected)


# ─── GET /sessions/:id/overlays ──────────────────────────────────────────────
@router.get("/{session_id}/overlays")
def get_session_overlays(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)

    return {"handPose": [], "objectTracks": [], "depthFrames": []}


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return default


def _public_artifact(path: Path, kind: str, **metadata) -> dict:
    storage = Path(STORAGE_ROOT).resolve()
    resolved = path.resolve()
    try:
        relative = resolved.relative_to(storage)
    except ValueError as exc:
        raise HTTPException(500, detail="Result artifact escaped storage root") from exc
    return {
        "name": path.name,
        "kind": kind,
        "url": f"/storage/{relative.as_posix()}",
        "size_bytes": path.stat().st_size,
        **metadata,
    }


def _local_result_payload(session_id: str, *, include_internal: bool = False) -> dict:
    processed_root = (Path(STORAGE_ROOT) / "processed" / session_id).resolve()
    raw_root = (Path(STORAGE_ROOT) / "raw" / session_id).resolve()
    source_video = next(
        (
            path
            for path in sorted(raw_root.glob("raw.*"))
            if path.suffix.lower() in {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}
        ),
        None,
    )
    source_artifact = (
        _public_artifact(source_video, "source_video") if source_video else None
    )
    pointer_path = processed_root / "job_result.json"
    if not pointer_path.exists():
        return {
            "session_id": session_id,
            "ready": False,
            "artifacts": [],
            "artifact_errors": [],
            "source_video_url": (
                f"{source_artifact['url']}?v={source_artifact['size_bytes']}"
                if source_artifact else None
            ),
        }

    job = _read_json(pointer_path, {})
    relative_run = Path(job.get("run_dir", ""))
    run_dir = (processed_root / relative_run).resolve()
    try:
        run_dir.relative_to(processed_root)
    except ValueError as exc:
        raise HTTPException(500, detail="Invalid result directory") from exc

    manifest = _read_json(run_dir / "run_manifest.json", {})
    checkpoint = _read_json(run_dir / "checkpoint.json", {})
    canonical = _read_json(run_dir / "canonical.json", {})

    artifacts: list[dict] = []
    for filename, kind in (
        ("preview.mp4", "finished_video"),
        ("contact-sheet.png", "contact_sheet"),
        ("canonical.json", "canonical"),
        ("run_manifest.json", "manifest"),
        ("pipeline.rrd", "rerun"),
    ):
        path = run_dir / filename
        if path.is_file():
            artifacts.append(_public_artifact(path, kind))

    for record in job.get("exports", []):
        export_path = Path(STORAGE_ROOT).resolve() / record.get("path", "")
        if export_path.is_file():
            artifacts.append(
                _public_artifact(
                    export_path,
                    "export",
                    format=record.get("format"),
                    frames=record.get("frames"),
                )
            )

    preview = next(
        (artifact for artifact in artifacts if artifact["kind"] == "finished_video"),
        None,
    )
    sim = checkpoint.get("_sim") or {}
    retarget = checkpoint.get("retarget") or {}
    payload = {
        "session_id": session_id,
        "ready": bool(canonical),
        "summary": job.get("summary") or {},
        "certificate": job.get("certificate") or {},
        "retargeting": {
            "status": retarget.get("status", "not_run"),
            "note": retarget.get("note"),
            "eligible": sim.get("eligible"),
            "ik_convergence": sim.get("ik"),
            "joint_limit_violations": sim.get("joint_limit_violations"),
            "collision_frames": sim.get("collision_frames"),
            "temporal_discontinuities": sim.get("temporal_discontinuities"),
            "reasons": sim.get("reasons") or [],
            "embodiments": sorted((canonical.get("action_robot") or {}).keys()),
        },
        "manifest": manifest,
        "artifacts": artifacts,
        "artifact_errors": job.get("artifact_errors") or [],
        "source_video_url": (
            f"{source_artifact['url']}?v={source_artifact['size_bytes']}"
            if source_artifact else None
        ),
        "finished_video_url": (
            f"{preview['url']}?v={preview['size_bytes']}" if preview else None
        ),
    }
    if include_internal and preview:
        payload["finished_video_path"] = str(run_dir / "preview.mp4")
    return payload


def _get_session_or_404(db: DBSession, session_id: str, workspace_id: str) -> SessionModel:
    session = db.query(SessionModel).filter(
        SessionModel.id == session_id,
        SessionModel.workspace_id == workspace_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return session
