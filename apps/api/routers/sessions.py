"""
Sessions router.
Handles upload, listing, status polling, pipeline triggering, and consent.
"""
import os
import uuid
from typing import Optional
import aiofiles
import httpx

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status, Query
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
    "01_ingest", "02_preprocess", "03_depth_estimation",
    "04_hand_pose", "05_object_detection", "06_phase_segmentation",
    "07_episode_extraction", "08_task_labeling", "09_quality_certificate",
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
        video_path = os.path.join(raw_dir, "raw.mp4")
        async with aiofiles.open(video_path, "wb") as f:
            content = await video_file.read()
            await f.write(content)
        raw_video_path = video_path

    if imu_file:
        ext = os.path.splitext(imu_file.filename or "imu.csv")[1] or ".csv"
        filename = "imu.json" if ext.lower() == ".json" else "imu.csv"
        imu_path = os.path.join(raw_dir, filename)
        async with aiofiles.open(imu_path, "wb") as f:
            content = await imu_file.read()
            await f.write(content)
        raw_imu_path = imu_path

    config = {
        "imu_source": imu_source,
        "depth_mode": depth_mode,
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
async def get_session_status(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    session = _get_session_or_404(db, session_id, workspace.id)

    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/status"

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(url)
            if res.status_code == 404:
                # If pipeline wrapper doesn't know about it, return local status
                runs = (
                    db.query(PipelineRun)
                    .filter(PipelineRun.session_id == session_id)
                    .order_by(PipelineRun.stage)
                    .all()
                )
                completed = sum(1 for r in runs if r.status == "completed")
                overall_progress = int((completed / len(PIPELINE_STAGES)) * 100) if PIPELINE_STAGES else 0
                return SessionStatusOut(
                    session_id=session_id,
                    status=session.status,
                    current_stage=None,
                    overall_progress=overall_progress,
                    pipeline_runs=runs,
                )
            elif res.status_code >= 400:
                raise HTTPException(res.status_code, detail=res.text)

            pipeline_data = res.json()
            pipeline_status = pipeline_data.get("status", "failed")
            
            # Sync local session status
            session.status = pipeline_status
            db.commit()

            # Sync PipelineRun records in local DB
            pipeline_runs_list = pipeline_data.get("pipeline_runs", [])
            for run_data in pipeline_runs_list:
                stage = run_data["stage"]
                # Convert string timestamps to datetime if present
                from datetime import datetime, timezone
                started_at = None
                if run_data.get("started_at"):
                    started_at = datetime.fromisoformat(run_data["started_at"].replace("Z", "+00:00"))
                completed_at = None
                if run_data.get("completed_at"):
                    completed_at = datetime.fromisoformat(run_data["completed_at"].replace("Z", "+00:00"))

                # Check if exists in DB
                local_run = (
                    db.query(PipelineRun)
                    .filter(PipelineRun.session_id == session_id, PipelineRun.stage == stage)
                    .first()
                )
                if local_run:
                    local_run.status = run_data["status"]
                    local_run.started_at = started_at
                    local_run.completed_at = completed_at
                    local_run.duration_seconds = run_data.get("duration_seconds")
                    local_run.error_message = run_data.get("error_message")
                    local_run.log_output = run_data.get("log_output")
                else:
                    local_run = PipelineRun(
                        session_id=session_id,
                        stage=stage,
                        status=run_data["status"],
                        started_at=started_at,
                        completed_at=completed_at,
                        duration_seconds=run_data.get("duration_seconds"),
                        error_message=run_data.get("error_message"),
                        log_output=run_data.get("log_output"),
                    )
                    db.add(local_run)
            db.commit()

            # If the run just completed, ingest episodes automatically
            if pipeline_status == "completed":
                # Check if episodes are already ingested
                ep_count = db.query(Episode).filter(Episode.session_id == session_id).count()
                if ep_count == 0:
                    await _sync_episodes_from_results(session_id, db)

            # Retrieve updated local run list to return conforming to schema
            runs = (
                db.query(PipelineRun)
                .filter(PipelineRun.session_id == session_id)
                .order_by(PipelineRun.stage)
                .all()
            )
            completed_stages = sum(1 for r in runs if r.status in ("completed", "skipped"))
            overall_progress = int((completed_stages / len(PIPELINE_STAGES)) * 100) if PIPELINE_STAGES else 0

            return SessionStatusOut(
                session_id=session_id,
                status=session.status,
                current_stage=pipeline_data.get("current_stage"),
                overall_progress=overall_progress,
                pipeline_runs=runs,
            )
    except httpx.RequestError as e:
        # Fall back to local database if proxy service is down
        runs = (
            db.query(PipelineRun)
            .filter(PipelineRun.session_id == session_id)
            .order_by(PipelineRun.stage)
            .all()
        )
        completed = sum(1 for r in runs if r.status == "completed")
        overall_progress = int((completed / len(PIPELINE_STAGES)) * 100) if PIPELINE_STAGES else 0
        return SessionStatusOut(
            session_id=session_id,
            status=session.status,
            current_stage=None,
            overall_progress=overall_progress,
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

    # Call the real pipeline wrapper service
    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/run"

    # Resolve absolute path to raw storage for the staged_path parameter
    staged_path = os.path.abspath(os.path.join(STORAGE_ROOT, "raw", session_id))

    payload = {
        "imu_source": session.config_json.get("imu_source", "head_mounted") if session.config_json else "head_mounted",
        "depth_mode": session.config_json.get("depth_mode", "stereo") if session.config_json else "stereo",
        "staged_path": staged_path,
        "resume": True,
    }

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            # Sync consent status to the pipeline service first
            await client.patch(
                f"{pipeline_service_url}/sessions/{session_id}/consent",
                json={"status": "granted"}
            )
            # Now trigger the run
            res = await client.post(url, json=payload)
            if res.status_code >= 400:
                raise HTTPException(res.status_code, detail=res.text)
            
            # Update local session status
            session.status = "queued"
            db.commit()
            
            return {"message": "Pipeline run initiated via proxy", "session_id": session_id}
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Failed to connect to pipeline wrapper service: {e}")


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
async def update_consent(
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
    
    # Forward to pipeline wrapper service PATCH endpoint
    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/consent"
    
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.patch(url, json={"status": body.consent_status})
            if res.status_code >= 400:
                print(f"Warning: pipeline consent update returned {res.status_code}: {res.text}")
    except httpx.RequestError as e:
        print(f"Warning: failed to forward consent status to pipeline wrapper: {e}")
        
    return session


# ─── GET /sessions/:id/results ───────────────────────────────────────────────
@router.get("/{session_id}/results")
async def get_session_results(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)

    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/results"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(url)
            if res.status_code >= 400:
                raise HTTPException(res.status_code, detail=res.text)
            return res.json()
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Failed to connect to pipeline results service: {e}")


# ─── GET /sessions/:id/video ─────────────────────────────────────────────────
@router.get("/{session_id}/video")
def get_session_video(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)
    
    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    from fastapi.responses import RedirectResponse
    return RedirectResponse(url=f"{pipeline_service_url}/sessions/{session_id}/video")


# ─── GET /sessions/:id/overlays ──────────────────────────────────────────────
@router.get("/{session_id}/overlays")
async def get_session_overlays(
    session_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    _get_session_or_404(db, session_id, workspace.id)

    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/overlays"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(url)
            if res.status_code >= 400:
                raise HTTPException(res.status_code, detail=res.text)
            return res.json()
    except httpx.RequestError as e:
        raise HTTPException(status_code=502, detail=f"Failed to connect to pipeline overlays service: {e}")


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _get_session_or_404(db: DBSession, session_id: str, workspace_id: str) -> SessionModel:
    session = db.query(SessionModel).filter(
        SessionModel.id == session_id,
        SessionModel.workspace_id == workspace_id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


async def _sync_episodes_from_results(session_id: str, db: DBSession):
    """
    Fetches completed session results from the pipeline wrapper service results endpoint
    and ingests them into the local Episode database table.
    """
    pipeline_service_url = os.getenv("PIPELINE_SERVICE_URL", "http://localhost:8001")
    url = f"{pipeline_service_url}/sessions/{session_id}/results"

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            res = await client.get(url)
            if res.status_code != 200:
                print(f"[sync_episodes] Results endpoint returned {res.status_code}")
                return
            
            results = res.json()
            
            # Extract parsed JSON structures
            quality_cert = results.get("quality_certificate") or {}
            lang_ground = results.get("language_grounding") or {}
            task_lbl = results.get("task_label") or {}
            episodes_list = results.get("episodes") or []
            phases_data = results.get("phases") or {}

            # Parse retargeting_eligible
            retargeting_val = quality_cert.get("retargeting_eligible")
            if retargeting_val is True:
                retargeting_eligible = "eligible"
            elif retargeting_val is False:
                retargeting_eligible = "ineligible"
            else:
                retargeting_eligible = "needs_review"

            # Parse quality certificate episodes mapping by ID
            cert_eps = {e["episode_id"]: e for e in quality_cert.get("episodes", [])}
            # Parse language instructions mapping by ID
            lang_eps = {e["episode_id"]: e for e in lang_ground.get("episodes", [])}
            # Parse task labels mapping by ID
            task_eps = {e["episode_id"]: e for e in task_lbl.get("episodes", [])}
            # Parse phase segments
            phases_list = phases_data.get("segments", [])

            # Clear old episodes
            db.query(Episode).filter(Episode.session_id == session_id).delete()
            db.commit()

            for ep in episodes_list:
                episode_id = ep["episode_id"]
                start_frame = ep.get("start_frame", 0)
                end_frame = ep.get("end_frame", 0)

                # Filter phases list for segments overlapping this episode's frame range
                ep_phases = [
                    segment for segment in phases_list
                    if segment.get("start_frame", 0) <= end_frame and segment.get("end_frame", 0) >= start_frame
                ]

                # Extract component entries
                ep_cert = cert_eps.get(episode_id, {})
                ep_lang = lang_eps.get(episode_id, {})
                ep_task = task_eps.get(episode_id, {})

                # Join recommended uses
                rec_use_list = ep_cert.get("recommended_use", [])
                rec_use_str = ", ".join(rec_use_list) if rec_use_list else None

                episode = Episode(
                    session_id=session_id,
                    episode_id_str=episode_id,
                    task_label=ep_task.get("task_label"),
                    task_confidence=ep_task.get("task_confidence"),
                    eis_score=ep_cert.get("EIS"),
                    retargeting_eligible=retargeting_eligible,
                    recommended_use=rec_use_str,
                    language_instruction=ep_lang.get("language_instruction"),
                    object_class=ep_task.get("object_class"),
                    needs_human_review=ep_task.get("needs_human_review", False),
                    task_classification_disagreement=ep_task.get("task_classification_disagreement", False),
                    confidence_tree_json=ep_task.get("confidence_tree"),
                    phases_json=ep_phases,
                )
                db.add(episode)
            
            db.commit()
            print(f"[sync_episodes] Ingested {len(episodes_list)} episodes for session {session_id}")
    except Exception as e:
        print(f"[sync_episodes] Error syncing episodes: {e}")
