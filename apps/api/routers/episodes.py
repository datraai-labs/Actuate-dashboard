"""
Episodes router.
Episode detail, video streaming, and overlay data.
"""
import os
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session as DBSession

from database import get_db
from models import Episode, Session as SessionModel
from schemas import EpisodeOut
from auth import get_current_workspace, API_KEY_HEADER

STORAGE_ROOT = os.getenv("STORAGE_ROOT", "./local_storage")

router = APIRouter()


# ─── GET /episodes/:id ────────────────────────────────────────────────────────
@router.get("/{episode_id}", response_model=EpisodeOut)
def get_episode(
    episode_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    episode = _get_episode_or_404(db, episode_id, workspace.id)
    return episode


# ─── GET /episodes/:id/video ─────────────────────────────────────────────────
@router.get("/{episode_id}/video")
def stream_episode_video(
    episode_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    episode = _get_episode_or_404(db, episode_id, workspace.id)

    processed_dir = os.path.join(STORAGE_ROOT, "processed", episode.session_id, episode.episode_id_str)
    video_path = os.path.join(processed_dir, "redacted_compressed.mp4")

    if not os.path.exists(video_path):
        # Fall back to raw video for the session if no processed video yet
        session = db.query(SessionModel).filter(SessionModel.id == episode.session_id).first()
        if session and session.raw_video_path and os.path.exists(session.raw_video_path):
            video_path = session.raw_video_path
        else:
            raise HTTPException(404, "Video file not found")

    return FileResponse(
        video_path,
        media_type="video/mp4",
        headers={"Accept-Ranges": "bytes"},
    )


# ─── GET /episodes/:id/overlays ──────────────────────────────────────────────
@router.get("/{episode_id}/overlays")
def get_episode_overlays(
    episode_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    episode = _get_episode_or_404(db, episode_id, workspace.id)

    processed_dir = Path(STORAGE_ROOT) / "processed" / episode.session_id / episode.episode_id_str

    result: dict = {
        "handPose": [],
        "objectTracks": [],
        "depthFrames": [],
    }

    # Load hand_pose.json
    hand_pose_path = processed_dir / "hand_pose.json"
    if hand_pose_path.exists():
        result["handPose"] = json.loads(hand_pose_path.read_text())

    # Load object_tracks.json
    obj_tracks_path = processed_dir / "object_tracks.json"
    if obj_tracks_path.exists():
        result["objectTracks"] = json.loads(obj_tracks_path.read_text())

    # Depth frames are large — return metadata only; frames served separately if needed
    depth_path = processed_dir / "depth_data.json"
    if depth_path.exists():
        result["depthFrames"] = json.loads(depth_path.read_text())

    return result


# ─── Helpers ──────────────────────────────────────────────────────────────────
def _get_episode_or_404(db: DBSession, episode_id: str, workspace_id: str) -> Episode:
    episode = (
        db.query(Episode)
        .join(SessionModel, Episode.session_id == SessionModel.id)
        .filter(Episode.id == episode_id, SessionModel.workspace_id == workspace_id)
        .first()
    )
    if not episode:
        raise HTTPException(status_code=404, detail="Episode not found")
    return episode
