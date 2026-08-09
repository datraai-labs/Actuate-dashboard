"""
Sessions router.
Handles upload, listing, status polling, pipeline triggering, and consent.
"""
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import aiofiles

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session as DBSession
from sqlalchemy import func

from database import get_db
from models import Session as SessionModel, PipelineRun, Episode, ConsentEvent
from schemas import (
    SessionOut, SessionCreate, SessionConfig, ConsentUpdate,
    ConsentSubjectOut,
    PipelineRunTrigger, SessionStatusOut, PipelineRunOut,
    PaginatedSessions, PaginatedEpisodes, EpisodeOut,
)
from auth import get_current_workspace, API_KEY_HEADER
from fastapi.security import APIKeyHeader
from capability_validation import validate_session_config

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
    task: Optional[str] = Form(default=None),
    rig: Optional[str] = Form(default=None),
    embodiment: Optional[str] = Form(default=None),
    outputs: Optional[str] = Form(default=None),
    redact_pii: bool = Form(default=True),
    max_frames: Optional[int] = Form(default=None),
    video_file: Optional[UploadFile] = File(default=None),
    imu_file: Optional[UploadFile] = File(default=None),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    if workspace_id != workspace.id:
        raise HTTPException(status_code=403, detail="Workspace does not match the API key")
    if max_frames is not None and max_frames < 2:
        raise HTTPException(status_code=422, detail="max_frames must be at least 2")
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
        "task": task,
        "rig": rig,
        "embodiment": embodiment,
        "outputs": [
            value for value in (outputs or "").split(",") if value
        ],
        "redact_pii": redact_pii,
        "max_frames": max_frames,
    }
    try:
        validate_session_config(config)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    session = SessionModel(
        id=session_id,
        workspace_id=workspace.id,
        name=name,
        status="created",
        consent_status="pending",
        source="local_upload",
        source_uri=raw_video_path,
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

    _recover_stale_session(db, session)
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
    _recover_stale_session(db, session)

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

    # Enforce the append-only, per-subject record rather than trusting the denormalized pill.
    subject_decisions = _latest_subject_decisions(db, session_id)
    consent_cleared = bool(subject_decisions) and all(
        decision.status == "granted" for decision in subject_decisions
    )
    if session.consent_status != "granted" or not consent_cleared:
        if not consent_cleared and session.consent_status == "granted":
            session.consent_status = "pending"
            db.commit()
        raise HTTPException(
            status_code=400,
            detail=(
                "Pipeline run rejected: every recorded subject needs an explicit, current "
                "grant in the consent event log"
            ),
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
def _latest_subject_decisions(db: DBSession, session_id: str) -> list[ConsentEvent]:
    events = (
        db.query(ConsentEvent)
        .filter(ConsentEvent.session_id == session_id)
        .order_by(ConsentEvent.created_at.asc(), ConsentEvent.id.asc())
        .all()
    )
    latest: dict[str, ConsentEvent] = {}
    for event in events:
        latest[event.subject_label] = event
    return list(latest.values())


@router.get("/{session_id}/consent-subjects", response_model=list[ConsentSubjectOut])
def list_consent_subjects(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)
    return [
        ConsentSubjectOut(
            subject_label=event.subject_label,
            status=event.status,
            updated_at=event.created_at,
        )
        for event in _latest_subject_decisions(db, session_id)
    ]


@router.patch("/{session_id}/consent", response_model=SessionOut)
def update_consent(
    session_id: str,
    body: ConsentUpdate,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)
    
    labels = [label.strip()[:255] for label in body.subject_labels if label.strip()]
    if body.consent_status == "granted" and not labels:
        raise HTTPException(422, "At least one pseudonymous subject label is required")
    if body.consent_status == "revoked" and not labels:
        labels = [event.subject_label for event in _latest_subject_decisions(db, session_id)]
        labels = labels or ["all_recorded_subjects"]
    for label in dict.fromkeys(labels):
        db.add(ConsentEvent(
            session_id=session_id,
            subject_label=label,
            status=body.consent_status,
        ))
    db.flush()
    latest = _latest_subject_decisions(db, session_id)
    statuses = {event.status for event in latest}
    session.consent_status = (
        "revoked" if "revoked" in statuses
        else "granted" if latest and statuses == {"granted"}
        else "pending"
    )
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

    processed_root = (Path(STORAGE_ROOT) / "processed" / session_id).resolve()
    job = _read_json(processed_root / "job_result.json", {})
    run_dir = (
        (processed_root / job["run_dir"]).resolve()
        if job.get("run_dir") else None
    )
    if run_dir is None:
        return {"handPose": [], "objectTracks": [], "depthFrames": []}
    manifest = _read_json(run_dir / "run_manifest.json", {})
    metadata = (manifest.get("source") or {}).get("metadata") or {}
    resolution = metadata.get("resolution") or [1, 1]
    width, height = (resolution + [1, 1])[:2] if isinstance(resolution, list) else (1, 1)
    width, height = max(float(width), 1.0), max(float(height), 1.0)
    fps = float(metadata.get("fps_nominal") or metadata.get("fps") or 30.0)
    objects = _read_json(run_dir / "artifacts" / "perception" / "objects.json", {})
    labels = objects.get("tracks") or {}
    tracks: dict[str, dict] = {}
    for frame_index, detections in (objects.get("frames") or {}).items():
        for detection in detections or []:
            track_id = str(detection.get("track_id"))
            x1, y1, x2, y2 = detection.get("bbox_xyxy_px") or (0, 0, 0, 0)
            record = tracks.setdefault(track_id, {
                "id": track_id,
                "className": detection.get("label") or labels.get(track_id) or "object",
                "score": detection.get("score"),
                "calibrated": False,
                "frames": [],
            })
            record["frames"].append({
                "timestamp": int(frame_index) / fps,
                "bbox": [x1 / width, y1 / height, (x2 - x1) / width, (y2 - y1) / height],
            })
    return {"handPose": [], "objectTracks": list(tracks.values()), "depthFrames": []}


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _recover_stale_session(db: DBSession, session: SessionModel) -> None:
    """Turn a dead worker heartbeat into a retryable failure."""
    if session.status != "running" or session.heartbeat_at is None:
        return
    heartbeat = session.heartbeat_at
    if heartbeat.tzinfo is None:
        heartbeat = heartbeat.replace(tzinfo=timezone.utc)
    stale_after = int(os.getenv("ACTUATE_STALE_RUN_SECONDS", "120"))
    if (datetime.now(timezone.utc) - heartbeat).total_seconds() <= stale_after:
        return
    message = (
        f"Worker heartbeat stopped more than {stale_after}s ago. Partial artifacts were "
        "preserved; this run can be retried."
    )
    session.status = "failed"
    session.last_error = message
    for row in db.query(PipelineRun).filter(
        PipelineRun.session_id == session.id,
        PipelineRun.status == "running",
    ).all():
        row.status = "failed"
        row.completed_at = datetime.now(timezone.utc)
        row.error_message = message
    db.commit()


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
    job = _read_json(pointer_path, {}) if pointer_path.exists() else {}
    run_dir = None
    if job.get("run_dir"):
        run_dir = (processed_root / Path(job["run_dir"])).resolve()
    else:
        # Recover artifacts produced before a native abort or by an older worker that never
        # reached its final pointer write.
        candidates = sorted(
            processed_root.glob("attempts/**/canonical.json"),
            key=lambda path: path.stat().st_mtime,
        )
        if candidates:
            run_dir = candidates[-1].parent.resolve()
            job = {
                "summary": {"status": "recovered_partial"},
                "certificate": {},
                "exports": [],
                "artifact_errors": [
                    "Worker finalization did not complete; canonical artifacts were recovered."
                ],
            }
    if run_dir is None:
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
        ("checkpoint.json", "checkpoint"),
        ("review_route.json", "review_route"),
        ("pipeline.rrd", "rerun"),
    ):
        path = run_dir / filename
        if path.is_file():
            artifacts.append(_public_artifact(path, kind))

    for path in sorted((run_dir / "artifacts").glob("**/*")):
        if path.is_file():
            artifacts.append(_public_artifact(path, "pipeline_artifact"))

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
    sampled = (manifest.get("result") or {}).get("sampled_source_frames") or []
    source_meta = (manifest.get("source") or {}).get("metadata") or {}
    source_frames = source_meta.get("frame_count")
    processed_frames = len(canonical.get("frames") or sampled)
    summary = dict(job.get("summary") or {})
    summary.setdefault("num_frames", processed_frames)
    summary["source_frames"] = source_frames
    summary["coverage"] = (
        processed_frames / source_frames
        if isinstance(source_frames, int) and source_frames > 0
        else None
    )
    summary["sampled"] = bool(
        isinstance(source_frames, int) and source_frames > processed_frames
    )
    payload = {
        "session_id": session_id,
        "ready": bool(canonical),
        "summary": summary,
        "certificate": job.get("certificate") or {},
        "episode_evidence": {
            "task": canonical.get("task"),
            "task_paraphrases": canonical.get("task_paraphrases") or [],
            "subtasks": canonical.get("subtasks") or [],
            "action_intervals": canonical.get("action_intervals") or [],
            "mistakes": (canonical.get("episode_meta") or {}).get("mistakes") or [],
            "tier": canonical.get("tier"),
            "consent": canonical.get("consent"),
            "pii_status": canonical.get("pii_status"),
            "deliverable": bool(
                canonical.get("consent") == "granted"
                and canonical.get("pii_status") == "passed"
            ),
            "derivation_notes": canonical.get("derivation_notes") or {},
        },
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
