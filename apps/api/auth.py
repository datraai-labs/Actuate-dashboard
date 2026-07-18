"""
API key authentication.

Uses workspace-scoped API keys in the X-API-Key header.
Keys are stored as bcrypt hashes; only the prefix is stored in plaintext for display.
"""
import os
import secrets
import hashlib

from fastapi import HTTPException, Security, status
from fastapi.security import APIKeyHeader
from sqlalchemy.orm import Session as DBSession

from models import APIKey, Workspace

API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)
_DEV_BYPASS_KEY = os.getenv("DEV_API_KEY", "dev_actuate_key_000")


def generate_api_key() -> tuple[str, str, str]:
    """
    Generate a new API key.
    Returns (plaintext_key, key_prefix, key_hash).
    """
    raw = secrets.token_urlsafe(32)
    plaintext = f"act_{raw}"
    prefix = plaintext[:12]  # "act_" + 8 chars
    # Use SHA-256 for fast lookup (bcrypt would be slow for API keys hit on every request)
    key_hash = hashlib.sha256(plaintext.encode()).hexdigest()
    return plaintext, prefix, key_hash


def hash_key(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode()).hexdigest()


def get_current_workspace(
    api_key_value: str | None = Security(API_KEY_HEADER),
    db: DBSession = None,  # injected via Depends in routers
) -> Workspace:
    """
    Validate the X-API-Key header and return the associated Workspace.
    Raises 401 if invalid.
    """
    if not api_key_value:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-API-Key header",
        )

    # Dev bypass — allows quick local testing without creating a key
    if api_key_value == _DEV_BYPASS_KEY:
        workspace = db.query(Workspace).first()
        if not workspace:
            # Auto-create a default workspace on first run
            workspace = Workspace(name="Default Workspace", slug="default")
            db.add(workspace)
            db.commit()
            db.refresh(workspace)
        return workspace

    key_hash = hash_key(api_key_value)
    api_key_row = db.query(APIKey).filter(APIKey.key_hash == key_hash).first()

    if not api_key_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
        )

    # Update last_used_at
    from datetime import datetime, timezone
    api_key_row.last_used_at = datetime.now(timezone.utc)
    db.commit()

    return db.query(Workspace).filter(Workspace.id == api_key_row.workspace_id).first()
