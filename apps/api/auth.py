"""
API key authentication.

Uses workspace-scoped API keys in the X-API-Key header.
Keys are stored as bcrypt hashes; only the prefix is stored in plaintext for display.
"""
import os
import secrets
import hashlib
import hmac
from datetime import datetime, timezone

import bcrypt

from fastapi import HTTPException, Security, status
from fastapi.security import APIKeyHeader
from sqlalchemy.orm import Session as DBSession

from models import APIKey, Workspace

API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)
_DEV_AUTH_ENABLED = os.getenv("ENABLE_DEV_AUTH", "false").lower() == "true"
_DEV_BYPASS_KEY = os.getenv("DEV_API_KEY")


def generate_api_key() -> tuple[str, str, str]:
    """
    Generate a new API key.
    Returns (plaintext_key, key_prefix, key_hash).
    """
    raw = secrets.token_urlsafe(32)
    plaintext = f"act_{raw}"
    prefix = plaintext[:12]  # "act_" + 8 chars
    key_hash = hash_key(plaintext)
    return plaintext, prefix, key_hash


def hash_key(plaintext: str) -> str:
    return bcrypt.hashpw(plaintext.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def _legacy_sha256(plaintext: str) -> str:
    """Read-only compatibility for keys issued before bcrypt was enforced."""
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


def _matches(row: APIKey, plaintext: str) -> bool:
    encoded = row.key_hash.encode("ascii", errors="ignore")
    if row.key_hash.startswith(("$2a$", "$2b$", "$2y$")):
        return bcrypt.checkpw(plaintext.encode("utf-8"), encoded)
    # One-time migration path for existing unsalted SHA-256 rows. Successful use upgrades
    # the row immediately; newly issued keys never use this format.
    return len(row.key_hash) == 64 and hmac.compare_digest(
        row.key_hash, _legacy_sha256(plaintext)
    )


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

    # Development access is opt-in twice: the server flag and an explicit secret. There is
    # no known default credential and production cannot accidentally inherit one.
    if _DEV_AUTH_ENABLED and _DEV_BYPASS_KEY and hmac.compare_digest(
        api_key_value, _DEV_BYPASS_KEY
    ):
        workspace = db.query(Workspace).first()
        if not workspace:
            # Auto-create a default workspace on first run
            workspace = Workspace(name="Default Workspace", slug="default")
            db.add(workspace)
            db.commit()
            db.refresh(workspace)
        return workspace

    prefix = api_key_value[:12]
    candidates = db.query(APIKey).filter(APIKey.key_prefix == prefix).all()
    api_key_row = next((row for row in candidates if _matches(row, api_key_value)), None)

    if not api_key_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
        )

    now = datetime.now(timezone.utc)
    expires = api_key_row.expires_at
    if expires is not None:
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires <= now:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="API key expired",
            )

    if not api_key_row.key_hash.startswith(("$2a$", "$2b$", "$2y$")):
        api_key_row.key_hash = hash_key(api_key_value)
    api_key_row.last_used_at = now
    db.commit()

    return db.query(Workspace).filter(Workspace.id == api_key_row.workspace_id).first()
