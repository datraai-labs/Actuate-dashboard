from __future__ import annotations

import io

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.datastructures import UploadFile

from database import Base
from models import Workspace
from routers import sources
from schemas import SessionConfig, UploadInit
from source_adapters import HFDatasetAdapter, S3Adapter


@pytest.fixture()
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    try:
        yield session
    finally:
        session.close()


def test_remote_uri_parsers_are_explicit():
    assert HFDatasetAdapter.parse("hf://owner/repo/videos/episode.mp4") == (
        "owner/repo", "videos/episode.mp4"
    )
    assert S3Adapter.parse("s3://customer-bucket/prefix/episode.mp4") == (
        "customer-bucket", "prefix/episode.mp4"
    )


@pytest.mark.asyncio
async def test_chunked_upload_resumes_and_creates_pending_session(tmp_path, db, monkeypatch):
    workspace = Workspace(name="Research", slug="research")
    db.add(workspace)
    db.commit()
    monkeypatch.setattr(sources, "STORAGE_ROOT", tmp_path)
    monkeypatch.setattr(sources, "CHUNK_SIZE", 4)
    monkeypatch.setattr(sources, "_workspace", lambda *_: workspace)
    monkeypatch.setattr(sources, "validate_session_config", lambda *_: None)

    started = sources.start_upload(
        UploadInit(
            workspace_id=workspace.id,
            name="Batch clip",
            filename="clip.mp4",
            size_bytes=10,
            config=SessionConfig(task="move cup", rig="head_mounted", outputs=["canonical"]),
        ),
        api_key_value="key",
        db=db,
    )
    upload_id = started["upload_id"]
    # Upload out of order, query status, then resume with the missing middle part.
    await sources.put_upload_part(
        upload_id, 0, UploadFile(file=io.BytesIO(b"abcd"), filename="part"), "key", db
    )
    await sources.put_upload_part(
        upload_id, 2, UploadFile(file=io.BytesIO(b"ij"), filename="part"), "key", db
    )
    state = sources.upload_status(upload_id, "key", db)
    assert state["received_parts"] == [0, 2]
    await sources.put_upload_part(
        upload_id, 1, UploadFile(file=io.BytesIO(b"efgh"), filename="part"), "key", db
    )

    session = sources.complete_upload(upload_id, "key", db)
    assert session.status == "created" and session.consent_status == "pending"
    assert session.source == "local_upload"
    assert (tmp_path / "raw" / session.id / "raw.mp4").read_bytes() == b"abcdefghij"
    # Completion is idempotent; a network retry cannot create a duplicate session.
    assert sources.complete_upload(upload_id, "key", db).id == session.id
