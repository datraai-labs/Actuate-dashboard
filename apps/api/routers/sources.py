"""Browse and import remote data without persisting customer credentials."""
from __future__ import annotations

import hashlib
import json
import math
import os
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session as DBSession

from auth import API_KEY_HEADER, get_current_workspace
from capability_validation import validate_session_config
from database import get_db
from models import Session as SessionModel
from schemas import (
    HuggingFaceSearch,
    S3Browse,
    SessionOut,
    SourceImportRequest,
    UploadInit,
)
from source_adapters import HFDatasetAdapter, S3Adapter, _assumed_s3_client, sanitize_run_name

router = APIRouter()
STORAGE_ROOT = Path(os.getenv("STORAGE_ROOT", "./local_storage"))
CHUNK_SIZE = 8 * 1024 * 1024
VIDEO_SUFFIXES = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v"}


def _workspace(api_key_value: str | None, db: DBSession):
    return get_current_workspace(api_key_value=api_key_value, db=db)


def _session(
    db: DBSession,
    *,
    session_id: str,
    workspace_id: str,
    name: str,
    source: str,
    source_uri: str,
    video_path: Path,
    config: dict,
) -> SessionModel:
    record = SessionModel(
        id=session_id,
        workspace_id=workspace_id,
        name=sanitize_run_name(name),
        status="created",
        consent_status="pending",
        source=source,
        source_uri=source_uri,
        raw_video_path=str(video_path),
        config_json=config,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.post("/huggingface/search")
def search_huggingface(
    body: HuggingFaceSearch,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    _workspace(api_key_value, db)
    from huggingface_hub import HfApi

    api = HfApi(token=body.token or os.getenv("HF_TOKEN"))
    return {
        "datasets": [
            {
                "id": item.id,
                "downloads": item.downloads,
                "private": item.private,
                "updated_at": item.last_modified,
            }
            for item in api.list_datasets(search=body.query or None, limit=body.limit)
        ]
    }


@router.get("/huggingface/{owner}/{repo}/files")
def list_huggingface_files(
    owner: str,
    repo: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    _workspace(api_key_value, db)
    from huggingface_hub import HfApi

    repo_id = f"{owner}/{repo}"
    files = HfApi(token=os.getenv("HF_TOKEN")).list_repo_files(repo_id, repo_type="dataset")
    return {
        "repo_id": repo_id,
        "detected_format": "lerobot" if "meta/info.json" in files else "raw_video",
        "files": [name for name in files if Path(name).suffix.lower() in VIDEO_SUFFIXES],
    }


@router.post("/s3/list")
def list_s3(
    body: S3Browse,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    _workspace(api_key_value, db)
    client = _assumed_s3_client(
        body.role.role_arn, body.role.external_id, body.role.region
    )
    request = {"Bucket": body.bucket, "Prefix": body.prefix, "MaxKeys": 250}
    if body.continuation_token:
        request["ContinuationToken"] = body.continuation_token
    result = client.list_objects_v2(**request)
    return {
        "objects": [
            {"key": item["Key"], "size_bytes": item["Size"], "updated_at": item["LastModified"]}
            for item in result.get("Contents", [])
            if Path(item["Key"]).suffix.lower() in VIDEO_SUFFIXES
        ],
        "next_token": result.get("NextContinuationToken"),
    }


@router.post("/import", response_model=list[SessionOut])
def import_sources(
    body: SourceImportRequest,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = _workspace(api_key_value, db)
    if body.workspace_id != workspace.id:
        raise HTTPException(403, "Workspace does not match the API key")
    if body.source_type == "s3" and body.s3_role is None:
        raise HTTPException(422, "s3_role is required for S3 import")
    try:
        validate_session_config(body.config.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    adapter = (
        HFDatasetAdapter(token=body.hf_token)
        if body.source_type == "huggingface"
        else S3Adapter(
            role_arn=body.s3_role.role_arn,
            external_id=body.s3_role.external_id,
            region=body.s3_role.region,
        )
    )
    records = []
    for item in body.items:
        session_id = str(uuid.uuid4())
        try:
            normalized = adapter.normalize(item.uri, STORAGE_ROOT / "raw" / session_id)
        except Exception as exc:
            raise HTTPException(422, f"Could not import {item.uri}: {exc}") from exc
        config = body.config.model_dump()
        config["detected_source_format"] = normalized.detected_format
        record = SessionModel(
            id=session_id,
            workspace_id=workspace.id,
            name=sanitize_run_name(item.name),
            status="created",
            consent_status="pending",
            source=body.source_type,
            source_uri=normalized.source_uri,
            raw_video_path=str(normalized.video_path),
            config_json=config,
        )
        db.add(record)
        records.append(record)
    db.commit()
    for record in records:
        db.refresh(record)
    return records


def _upload_root(upload_id: str) -> Path:
    try:
        uuid.UUID(upload_id)
    except ValueError as exc:
        raise HTTPException(404, "Upload not found") from exc
    return STORAGE_ROOT / "upload_parts" / upload_id


def _manifest(upload_id: str) -> tuple[Path, dict]:
    root = _upload_root(upload_id)
    path = root / "manifest.json"
    try:
        return root, json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise HTTPException(404, "Upload not found") from exc


@router.post("/uploads")
def start_upload(
    body: UploadInit,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = _workspace(api_key_value, db)
    if body.workspace_id != workspace.id:
        raise HTTPException(403, "Workspace does not match the API key")
    try:
        validate_session_config(body.config.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    upload_id = str(uuid.uuid4())
    root = _upload_root(upload_id)
    root.mkdir(parents=True, exist_ok=False)
    total_parts = math.ceil(body.size_bytes / CHUNK_SIZE)
    manifest = {
        **body.model_dump(mode="json"),
        "workspace_id": workspace.id,
        "chunk_size": CHUNK_SIZE,
        "total_parts": total_parts,
        "session_id": None,
    }
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return {"upload_id": upload_id, "chunk_size": CHUNK_SIZE, "total_parts": total_parts}


@router.put("/uploads/{upload_id}/parts/{part_number}")
async def put_upload_part(
    upload_id: str,
    part_number: int,
    chunk: UploadFile = File(...),
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = _workspace(api_key_value, db)
    root, manifest = _manifest(upload_id)
    if manifest["workspace_id"] != workspace.id:
        raise HTTPException(403, "Access denied")
    if part_number < 0 or part_number >= manifest["total_parts"]:
        raise HTTPException(422, "Invalid part number")
    data = await chunk.read(CHUNK_SIZE + 1)
    if len(data) > CHUNK_SIZE:
        raise HTTPException(413, "Chunk exceeds the advertised chunk size")
    (root / f"part-{part_number:08d}").write_bytes(data)
    return {"part_number": part_number, "size_bytes": len(data)}


@router.get("/uploads/{upload_id}")
def upload_status(
    upload_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = _workspace(api_key_value, db)
    root, manifest = _manifest(upload_id)
    if manifest["workspace_id"] != workspace.id:
        raise HTTPException(403, "Access denied")
    present = sorted(int(path.name.removeprefix("part-")) for path in root.glob("part-*"))
    return {"upload_id": upload_id, "received_parts": present, **manifest}


@router.post("/uploads/{upload_id}/complete", response_model=SessionOut)
def complete_upload(
    upload_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = _workspace(api_key_value, db)
    root, manifest = _manifest(upload_id)
    if manifest["workspace_id"] != workspace.id:
        raise HTTPException(403, "Access denied")
    if manifest.get("session_id"):
        return db.query(SessionModel).filter(SessionModel.id == manifest["session_id"]).one()
    parts = [root / f"part-{index:08d}" for index in range(manifest["total_parts"])]
    missing = [index for index, path in enumerate(parts) if not path.is_file()]
    if missing:
        raise HTTPException(409, {"message": "Upload is incomplete", "missing_parts": missing})
    session_id = str(uuid.uuid4())
    suffix = Path(manifest["filename"]).suffix.lower()
    if suffix not in VIDEO_SUFFIXES:
        suffix = ".mp4"
    raw_dir = STORAGE_ROOT / "raw" / session_id
    raw_dir.mkdir(parents=True, exist_ok=False)
    assembling = raw_dir / f"raw{suffix}.assembling"
    digest = hashlib.sha256()
    size = 0
    with assembling.open("wb") as output:
        for part in parts:
            with part.open("rb") as stream:
                while data := stream.read(1024 * 1024):
                    output.write(data)
                    digest.update(data)
                    size += len(data)
    if size != manifest["size_bytes"] or (
        manifest.get("sha256") and digest.hexdigest().lower() != manifest["sha256"].lower()
    ):
        mismatch = assembling.with_suffix(assembling.suffix + ".integrity-mismatch")
        assembling.replace(mismatch)
        raise HTTPException(422, "Upload integrity check failed; bytes were preserved for audit")
    video = raw_dir / f"raw{suffix}"
    assembling.replace(video)
    record = _session(
        db,
        session_id=session_id,
        workspace_id=workspace.id,
        name=manifest["name"],
        source="local_upload",
        source_uri=str(video),
        video_path=video,
        config=manifest["config"],
    )
    manifest["session_id"] = record.id
    (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return record
