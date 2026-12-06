"""Controlled entry point for the standalone SQL. Default = read-only review.

--execute is reserved for a separately authorized future operation. It never
runs Alembic, edits a revision, invokes a restore or advances to another step.
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.core.config import Settings

PROJECT = 'ijxpesqxcscyrsnibbly'
ROOT = Path(__file__).resolve().parents[2]
SQL_PATH = ROOT/'docs/migrations/family_tables_hardening.sql'


def validate_backup(manifest_path: Path) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if manifest.get('project_reference') != PROJECT or manifest.get('revision') != '0003_user_display_name' or not manifest.get('valid'):
        raise ValueError('Backup manifest mismatch')
    archive = Path(manifest['path']).resolve()
    if archive.is_relative_to(ROOT) or archive.with_suffix('.validation.json') != manifest_path.resolve():
        raise ValueError('Unexpected backup path')
    with archive.open('rb') as stream: digest = hashlib.file_digest(stream,'sha256').hexdigest()
    if digest != manifest['sha256'] or archive.stat().st_size != manifest['size_bytes']:
        raise ValueError('Backup integrity mismatch')
    created = datetime.fromisoformat(manifest['created_at'])
    if created.tzinfo is None or not timedelta(0) <= datetime.now(timezone.utc)-created <= timedelta(hours=24):
        raise ValueError('Create a new backup within 24h')
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--backup-manifest',type=Path,required=True)
    parser.add_argument('--sql-sha256',required=True)
    parser.add_argument('--execute',action='store_true',help='Requires separate explicit authorization; default is read-only')
    args = parser.parse_args()
    engine = None
    try:
        manifest = validate_backup(args.backup_manifest)
        payload = SQL_PATH.read_bytes()
        if hashlib.sha256(payload).hexdigest() != args.sql_sha256:
            raise ValueError('Reviewed SQL changed')
        url = make_url(Settings().sqlalchemy_url())
        if url.username != f'postgres.{PROJECT}' or not (url.host or '').endswith('.pooler.supabase.com'):
            raise ValueError('Target mismatch')
        engine = create_engine(url,hide_parameters=True,connect_args={'connect_timeout':8},pool_size=1,max_overflow=0)
        with engine.connect() as c:
            with c.begin():
                c.execute(text('SET TRANSACTION READ ONLY'))
                c.execute(text("SET LOCAL statement_timeout='15s'"))
                if c.execute(text('SELECT version_num FROM public.alembic_version')).scalar_one() != '0003_user_display_name':
                    raise ValueError('Revision mismatch')
                if c.execute(text("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='reading_profiles' AND column_name IN ('profile_type','avatar_key','preferences','archived_at')")).scalar_one():
                    raise ValueError('0004 schema already present or inconsistent')
                for table,count in manifest['counts'].items():
                    if table not in ('users','stories','chapters','scenes','media_assets','collections','collection_stories','scene_media','reading_profiles','reading_progress','favorites'):
                        raise ValueError('Unexpected table in manifest')
                    if c.execute(text(f'SELECT count(*) FROM public.{table}')).scalar_one() != count:
                        raise ValueError('Counts changed; refresh backup')
                if c.execute(text("SELECT count(*) FROM public.users WHERE role='admin'")).scalar_one() != manifest['admins']:
                    raise ValueError('Administrative count changed')
            if args.execute:
                # Same connection/target; execute the reviewed BEGIN..COMMIT script.
                # No SQLAlchemy percent substitution or interpolation into the SQL.
                c.execution_options(isolation_level='AUTOCOMMIT')
                cursor = c.connection.driver_connection.cursor()
                try: cursor.execute(payload.decode('utf-8'),prepare=False)
                except Exception:
                    cursor.execute('ROLLBACK'); raise
                finally: cursor.close()
                if c.execute(text('SELECT version_num FROM public.alembic_version')).scalar_one() != '0003_user_display_name':
                    raise ValueError('Unexpected ledger state after hardening')
                print('SQL independente aplicado; revisão permanece 0003. Pare e execute a auditoria posterior; nenhuma migration foi iniciada.')
            else:
                print('Pré-verificações READ ONLY aprovadas: alvo, revisão 0003, schema anterior à 0004, backup/hash e contagens. Nenhum SQL de alteração executado.')
        return 0
    except Exception:
        print('Operação interrompida: verifique destino, revisão, backup recente, hash e contagens. Não prossiga. Detalhes de conexão omitidos.'); return 1
    finally:
        if engine is not None: engine.dispose()


if __name__ == '__main__': raise SystemExit(main())
