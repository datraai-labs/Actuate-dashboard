"""
Workspaces router.
Settings, API key management, member listing.
"""
import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session as DBSession

from database import get_db
from models import Workspace, APIKey, User
from schemas import (
    WorkspaceOut, WorkspaceModeUpdate, APIKeyCreate, APIKeyOut, APIKeyCreated,
)
from auth import get_current_workspace, API_KEY_HEADER, generate_api_key

router = APIRouter()


@router.patch("/{workspace_id}/mode", response_model=WorkspaceOut)
def update_workspace_mode(
    workspace_id: str,
    body: WorkspaceModeUpdate,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    if workspace.id != workspace_id:
        raise HTTPException(403, "Access denied")
    workspace.mode = body.mode
    db.commit()
    db.refresh(workspace)
    return workspace


# ─── GET /workspaces/:id/settings ────────────────────────────────────────────
@router.get("/{workspace_id}/settings")
def get_workspace_settings(
    workspace_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    if workspace.id != workspace_id:
        raise HTTPException(403, "Access denied")

    api_keys = db.query(APIKey).filter(APIKey.workspace_id == workspace_id).all()
    members = db.query(User).filter(User.workspace_id == workspace_id).all()

    return {
        "workspace": WorkspaceOut.model_validate(workspace),
        "api_keys": [APIKeyOut.model_validate(k) for k in api_keys],
        "members": [{"id": m.id, "email": m.email} for m in members],
    }


# ─── POST /workspaces/:id/api-keys ───────────────────────────────────────────
@router.post("/{workspace_id}/api-keys", response_model=APIKeyCreated, status_code=status.HTTP_201_CREATED)
def create_api_key(
    workspace_id: str,
    body: APIKeyCreate,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    if workspace.id != workspace_id:
        raise HTTPException(403, "Access denied")

    plaintext, prefix, key_hash = generate_api_key()

    key = APIKey(
        workspace_id=workspace_id,
        name=body.name,
        key_hash=key_hash,
        key_prefix=prefix,
        expires_at=body.expires_at,
    )
    db.add(key)
    db.commit()
    db.refresh(key)

    return APIKeyCreated(
        id=key.id,
        workspace_id=key.workspace_id,
        name=key.name,
        key_prefix=key.key_prefix,
        created_at=key.created_at,
        last_used_at=key.last_used_at,
        expires_at=key.expires_at,
        plaintext_key=plaintext,
    )


# ─── DELETE /workspaces/:id/api-keys/:key_id ─────────────────────────────────
@router.delete("/{workspace_id}/api-keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_api_key(
    workspace_id: str,
    key_id: str,
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    if workspace.id != workspace_id:
        raise HTTPException(403, "Access denied")

    key = db.query(APIKey).filter(APIKey.id == key_id, APIKey.workspace_id == workspace_id).first()
    if not key:
        raise HTTPException(404, "API key not found")

    db.delete(key)
    db.commit()


# ─── GET /workspaces (list — useful for workspace switcher) ───────────────────
@router.get("", response_model=List[WorkspaceOut])
def list_workspaces(
    api_key_value: str | None = Depends(API_KEY_HEADER),
    db: DBSession = Depends(get_db),
):
    workspace = get_current_workspace(api_key_value=api_key_value, db=db)
    return [workspace]
