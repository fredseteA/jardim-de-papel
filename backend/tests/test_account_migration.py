from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from unittest.mock import patch
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateColumn


def test_name_migration_only_adds_nullable_name():
    path = Path(__file__).parents[1] / 'alembic/versions/0003_user_display_name.py'
    spec = spec_from_file_location('account_name', path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == '0002_user_role'
    with patch.object(migration.op, 'add_column') as add, patch.object(migration.op, 'drop_column') as drop, patch.object(migration.op, 'execute') as execute:
        migration.upgrade()
    add.assert_called_once()
    table, column = add.call_args.args
    assert table == 'users' and column.name == 'display_name' and column.nullable
    assert str(CreateColumn(column).compile(dialect=postgresql.dialect())) == 'display_name VARCHAR(80)'
    drop.assert_not_called()
    execute.assert_not_called()
