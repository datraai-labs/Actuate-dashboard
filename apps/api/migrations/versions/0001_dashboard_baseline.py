"""Establish the committed dashboard schema and reconcile drifted local databases."""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

revision = "0001_dashboard_baseline"
down_revision = None
branch_labels = None
depends_on = None


def _columns(table: str) -> set[str]:
    inspector = sa.inspect(op.get_bind())
    if table not in inspector.get_table_names():
        return set()
    return {column["name"] for column in inspector.get_columns(table)}


def upgrade() -> None:
    # Existing developer databases predate Alembic, so first adopt their tables without
    # deleting data, then add every column absent from either historical schema variant.
    from database import Base
    import models  # noqa: F401

    Base.metadata.create_all(bind=op.get_bind())
    cols = _columns("sessions")
    additions = [
        ("source", sa.Column("source", sa.String(50), nullable=False, server_default="local_upload")),
        ("source_uri", sa.Column("source_uri", sa.Text(), nullable=True)),
        ("heartbeat_at", sa.Column("heartbeat_at", sa.DateTime(timezone=True), nullable=True)),
        ("last_error", sa.Column("last_error", sa.Text(), nullable=True)),
        ("attempt_count", sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0")),
    ]
    with op.batch_alter_table("sessions") as batch:
        for name, column in additions:
            if name not in cols:
                batch.add_column(column)


def downgrade() -> None:
    # Baseline adoption is intentionally non-destructive.
    pass
