"""Add a presentation-mode preference without forking pipeline behavior."""
from alembic import op
import sqlalchemy as sa

revision = "0002_workspace_mode"
down_revision = "0001_dashboard_baseline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("workspaces")}
    if "mode" not in columns:
        with op.batch_alter_table("workspaces") as batch:
            batch.add_column(sa.Column(
                "mode", sa.String(20), nullable=False, server_default="individual"
            ))


def downgrade() -> None:
    pass
