import re
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from unittest.mock import patch
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable
from sqlalchemy import Column, DateTime, ForeignKey, MetaData, String, Table, func
from app.models import Base

def test_initial_migration_is_create_only_on_upgrade():
    path = Path(__file__).parents[1] / 'alembic' / 'versions' / '0001_initial.py'
    spec = spec_from_file_location('initial_migration', path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    statements = []
    with patch.object(migration.op, 'execute', side_effect=statements.append):
        migration.upgrade()
    assert len(statements) >= len(Base.metadata.tables)
    assert all(sql.lstrip().upper().startswith(('CREATE TABLE', 'CREATE INDEX', 'CREATE UNIQUE INDEX')) for sql in statements)
    assert len([sql for sql in statements if sql.lstrip().upper().startswith('CREATE TABLE')]) == 11
    # Compare revision 0001 to its historical profile schema, not the model
    # evolved by 0004. The new migration has its own upgrade/downgrade tests.
    initial = MetaData()
    Table('users', initial, Column('id', postgresql.UUID(as_uuid=True), primary_key=True))
    initial_profile = Table('reading_profiles', initial,
        Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        Column('user_id', postgresql.UUID(as_uuid=True), ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        Column('display_name', String(80), nullable=False),
        Column('created_at', DateTime(timezone=True), server_default=func.now(), nullable=False),
        Column('updated_at', DateTime(timezone=True), server_default=func.now(), nullable=False))
    for table in Base.metadata.sorted_tables:
        if table.name in ('parental_challenges', 'parental_grants'):
            continue  # Created by 0007; covered by test_parental.py.
        if table.name == 'users':
            # The initial migration predates the subsequent role column.
            assert any(sql.startswith('CREATE TABLE users (') for sql in statements)
            continue
        historical = initial_profile if table.name == 'reading_profiles' else table
        sql = str(CreateTable(historical).compile(dialect=postgresql.dialect())).strip()
        if table.name == 'reading_progress':
            # reader_mode and its CHECK were added by 0008.
            sql = re.sub(r'\n\t[^\n]*reader_mode[^\n]*', '', sql)
        assert sql in statements
