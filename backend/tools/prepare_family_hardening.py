"""Print reviewable SQL only. Does not load settings or connect to a database."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def render_sql() -> str:
    payload = (ROOT / 'alembic/versions/sql/family_tables_hardening.sql').read_text(encoding='utf-8')
    return "-- Review and explicit target/backup approval required. Compatible with revision 0003 or 0004.\nBEGIN;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='30s';\n" + payload + '\nCOMMIT;\n'


if __name__ == '__main__':
    print(render_sql(), end='')
