from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from auth import generate_api_key, get_current_workspace
from database import Base
from models import APIKey, PipelineRun, Session, Workspace
from routers.sessions import _recover_stale_session
from routers import sessions as sessions_router
from schemas import ConsentUpdate
from worker.pipeline_runner import _canonical_video


@pytest.fixture()
def db():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    try:
        yield session
    finally:
        session.close()


def _workspace(db):
    workspace = Workspace(name="Research", slug="research")
    db.add(workspace)
    db.commit()
    return workspace


def test_new_api_keys_use_bcrypt_and_authenticate_by_prefix(db):
    workspace = _workspace(db)
    plaintext, prefix, digest = generate_api_key()
    assert digest.startswith("$2") and digest != hashlib.sha256(plaintext.encode()).hexdigest()
    row = APIKey(
        workspace_id=workspace.id, name="test", key_hash=digest, key_prefix=prefix
    )
    db.add(row)
    db.commit()

    assert get_current_workspace(api_key_value=plaintext, db=db).id == workspace.id


def test_legacy_sha_key_is_upgraded_after_one_successful_use(db):
    workspace = _workspace(db)
    plaintext = "act_legacy-high-entropy-secret"
    legacy = hashlib.sha256(plaintext.encode()).hexdigest()
    row = APIKey(
        workspace_id=workspace.id,
        name="legacy",
        key_hash=legacy,
        key_prefix=plaintext[:12],
    )
    db.add(row)
    db.commit()

    get_current_workspace(api_key_value=plaintext, db=db)
    db.refresh(row)
    assert row.key_hash.startswith("$2")


def test_expired_key_is_rejected(db):
    workspace = _workspace(db)
    plaintext, prefix, digest = generate_api_key()
    db.add(APIKey(
        workspace_id=workspace.id,
        name="expired",
        key_hash=digest,
        key_prefix=prefix,
        expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
    ))
    db.commit()
    with pytest.raises(HTTPException, match="401"):
        get_current_workspace(api_key_value=plaintext, db=db)


def test_known_historical_dev_key_is_not_a_default_bypass(db):
    _workspace(db)
    with pytest.raises(HTTPException, match="401"):
        get_current_workspace(api_key_value="dev_actuate_key_000", db=db)


def test_stale_heartbeat_becomes_retryable_failure(db, monkeypatch):
    monkeypatch.setenv("ACTUATE_STALE_RUN_SECONDS", "10")
    workspace = _workspace(db)
    session = Session(
        workspace_id=workspace.id,
        name="stale",
        status="running",
        source="local_upload",
        heartbeat_at=datetime.now(timezone.utc) - timedelta(minutes=2),
    )
    db.add(session)
    db.flush()
    stage = PipelineRun(session_id=session.id, stage="perceive", status="running")
    db.add(stage)
    db.commit()

    _recover_stale_session(db, session)

    assert session.status == "failed"
    assert "can be retried" in session.last_error
    assert stage.status == "failed"


def test_consent_is_per_subject_append_only_and_revocation_dominates(db, monkeypatch):
    workspace = _workspace(db)
    session = Session(workspace_id=workspace.id, name="consent", source="local_upload")
    db.add(session)
    db.commit()
    monkeypatch.setattr(sessions_router, "get_current_workspace", lambda **_: workspace)

    granted = sessions_router.update_consent(
        session.id,
        ConsentUpdate(consent_status="granted", subject_labels=["operator-01", "observer-02"]),
        api_key_value="key",
        db=db,
    )
    assert granted.consent_status == "granted"
    records = sessions_router.list_consent_subjects(session.id, "key", db)
    assert {record.subject_label for record in records} == {"operator-01", "observer-02"}

    revoked = sessions_router.update_consent(
        session.id,
        ConsentUpdate(consent_status="revoked", subject_labels=["observer-02"]),
        api_key_value="key",
        db=db,
    )
    assert revoked.consent_status == "revoked"
    # History is append-only: two grants plus a later revocation remain auditable.
    from models import ConsentEvent
    assert db.query(ConsentEvent).filter(ConsentEvent.session_id == session.id).count() == 3


def test_passed_pii_can_only_export_the_canonical_redacted_stream(tmp_path):
    raw = tmp_path / "raw.mp4"
    redacted = tmp_path / "redacted_compressed.mp4"
    raw.write_bytes(b"raw")
    redacted.write_bytes(b"safe")
    canonical = {
        "pii_status": "passed",
        "frames": [{"images": {"head": {"uri": redacted.resolve().as_uri()}}}],
    }
    assert _canonical_video(canonical, raw) == redacted
    canonical["frames"][0]["images"]["head"]["uri"] = raw.resolve().as_uri()
    with pytest.raises(RuntimeError, match="not the redacted file"):
        _canonical_video(canonical, raw)
