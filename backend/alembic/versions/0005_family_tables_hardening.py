"""Deny browser access to private family tables and the Alembic version ledger.

No remote application is authorized in Block 2.3.1. The same frozen SQL may
protect the existing 0003 schema before 0004, without changing Alembic history.
Block 2.3.2 reviews this still-unapplied revision and adds ledger protection.
"""
from pathlib import Path
from alembic import op
import sqlalchemy as sa

revision = '0005_family_tables_hardening'
down_revision = '0004_reading_profiles_foundation'
branch_labels = None
depends_on = None


def upgrade():
    sql = Path(__file__).with_name('sql').joinpath('family_tables_hardening.sql').read_text(encoding='utf-8')
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute("SET LOCAL statement_timeout='30s'")
    op.execute(sa.text(sql))


def downgrade():
    raise RuntimeError('Security hardening is not automatically reversible. Review grants and backup before a separate authorized rollback.')
