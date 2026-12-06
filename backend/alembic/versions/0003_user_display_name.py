"""Add optional guardian name; preserve legacy accounts.

Revision ID: 0003_user_display_name
"""
from alembic import op
import sqlalchemy as sa

revision = '0003_user_display_name'
down_revision = '0002_user_role'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('display_name', sa.String(80), nullable=True))


def downgrade():
    # Destructive to names; requires explicit review before remote execution.
    op.drop_column('users', 'display_name')
