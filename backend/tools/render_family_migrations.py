"""Offline SQL artifacts only: no connection, local placeholder configuration."""
import io
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from alembic import command
from alembic.config import Config
from app.core.config import get_settings


def main():
    previous = os.environ.get('DATABASE_URL')
    os.environ['DATABASE_URL'] = 'postgresql+psycopg://offline@localhost/test_offline'
    get_settings.cache_clear()
    try:
        for parent,revision in [('0003_user_display_name','0004_reading_profiles_foundation'),('0004_reading_profiles_foundation','0005_family_tables_hardening'),('0005_family_tables_hardening','0006_editorial_tables_hardening'),('0006_editorial_tables_hardening','0007_parental_grants'),('0007_parental_grants','0008_reading_progress_mode')]:
            output = io.StringIO()
            config = Config(str(ROOT/'alembic.ini'),output_buffer=output)
            config.set_main_option('script_location',str(ROOT/'alembic'))
            command.upgrade(config,f'{parent}:{revision}',sql=True)
            (ROOT.parent/'docs/migrations'/f'{revision}.sql').write_text(output.getvalue(),encoding='utf-8')
        print('SQLs 0004 a 0008 gerados offline, sem conexão ao banco.')
    finally:
        if previous is None: os.environ.pop('DATABASE_URL',None)
        else: os.environ['DATABASE_URL'] = previous
        get_settings.cache_clear()


if __name__ == '__main__': main()
