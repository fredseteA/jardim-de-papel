"""Reader mode in per-profile progress (LEI-14). No data changes.

reading_progress is already closed to the Data API since 0005; adding a column
keeps its grants and RLS. Existing rows (if any) default to 'immersive'.
"""
from alembic import op
import sqlalchemy as sa

revision = '0008_reading_progress_mode'
down_revision = '0007_parental_grants'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute("SET LOCAL statement_timeout='30s'")
    op.add_column('reading_progress', sa.Column('reader_mode', sa.String(20), server_default='immersive', nullable=False))
    op.create_check_constraint('ck_progress_reader_mode', 'reading_progress', "reader_mode IN ('immersive','traditional')")


def downgrade():
    # Loses only the saved reader mode; positions and completion are preserved.
    op.drop_constraint('ck_progress_reader_mode', 'reading_progress', type_='check')
    op.drop_column('reading_progress', 'reader_mode')
