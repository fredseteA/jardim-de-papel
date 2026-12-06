"""Deny browser access to editorial tables and close the public default ACL.

The app never uses the Supabase Data API: published content is served by the
FastAPI backend, which owns the tables. See docs/editorial-tables-hardening.md.
"""
from pathlib import Path
from alembic import op
import sqlalchemy as sa

revision = '0006_editorial_tables_hardening'
down_revision = '0005_family_tables_hardening'
branch_labels = None
depends_on = None


def upgrade():
    sql = Path(__file__).with_name('sql').joinpath('editorial_tables_hardening.sql').read_text(encoding='utf-8')
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute("SET LOCAL statement_timeout='30s'")
    op.execute(sa.text(sql))


def downgrade():
    raise RuntimeError('Security hardening is not automatically reversible. Review grants and backup before a separate authorized rollback.')
