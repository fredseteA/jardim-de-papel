"""Add family-profile metadata, preserving IDs, owners and reading data.

Existing profiles default to child (least privilege), never to adult/admin.
Downgrade loses type/avatar/preferences/archive metadata; no profiles or
reading records are deleted. It requires an explicit backup and review.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0004_reading_profiles_foundation'
down_revision = '0003_user_display_name'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('reading_profiles', sa.Column('profile_type', sa.String(10), server_default='child', nullable=False))
    op.add_column('reading_profiles', sa.Column('avatar_key', sa.String(32), server_default='book', nullable=False))
    op.add_column('reading_profiles', sa.Column('preferences', postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False))
    op.add_column('reading_profiles', sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint('ck_reading_profiles_type', 'reading_profiles', "profile_type IN ('adult', 'child')")
    op.create_check_constraint('ck_reading_profiles_avatar', 'reading_profiles', "avatar_key IN ('book','rabbit','fox','owl','deer','bird','flower')")
    op.create_check_constraint('ck_reading_profiles_preferences_object', 'reading_profiles', "jsonb_typeof(preferences) = 'object'")
    op.create_index('uq_reading_profiles_active_adult', 'reading_profiles', ['user_id'], unique=True,
                    postgresql_where=sa.text("profile_type = 'adult' AND archived_at IS NULL"))
    op.create_index('ix_reading_profiles_owner_archived', 'reading_profiles', ['user_id', 'archived_at'])


def downgrade():
    # Explicitly destructive to profile metadata; requires backup/review.
    # Reading profiles and all progress/favorite relationships remain intact.
    op.drop_index('ix_reading_profiles_owner_archived', table_name='reading_profiles')
    op.drop_index('uq_reading_profiles_active_adult', table_name='reading_profiles')
    for constraint in ('ck_reading_profiles_preferences_object', 'ck_reading_profiles_avatar', 'ck_reading_profiles_type'):
        op.drop_constraint(constraint, 'reading_profiles', type_='check')
    for column in ('archived_at', 'preferences', 'avatar_key', 'profile_type'):
        op.drop_column('reading_profiles', column)
