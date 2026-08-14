"""Add append-only, per-subject consent decisions."""
from alembic import op
import sqlalchemy as sa

revision = "0003_subject_consent_events"
down_revision = "0002_workspace_mode"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "consent_events" not in inspector.get_table_names():
        op.create_table(
            "consent_events",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("session_id", sa.String(36), sa.ForeignKey("sessions.id"), nullable=False),
            sa.Column("subject_label", sa.String(255), nullable=False),
            sa.Column("status", sa.String(20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("ix_consent_events_session_id", "consent_events", ["session_id"])


def downgrade() -> None:
    pass
