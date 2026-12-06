"""Read-only snapshot backup of the explicitly authorized development project.

Custom archive + SHA256 + TOC + full archive decompression + aggregate counts.
No restore, schema writes or credentials in command arguments/logs.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.core.config import Settings

PROJECT = 'ijxpesqxcscyrsnibbly'
TABLES = ('users','stories','chapters','scenes','media_assets','collections','collection_stories','scene_media','reading_profiles','reading_progress','favorites')


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--bin', required=True, type=Path)
    parser.add_argument('--directory', required=True, type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    destination = args.directory.resolve()
    if destination.is_relative_to(root):
        print('Backup precisa ficar fora do repositório.'); return 1
    settings = Settings()
    url = make_url(settings.sqlalchemy_url())
    if url.username != f'postgres.{PROJECT}' or not (url.host or '').endswith('.pooler.supabase.com'):
        print('Destino divergente; backup interrompido sem conexão.'); return 1
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
    environment = {**os.environ, 'PGHOST':url.host, 'PGPORT':str(url.port or 5432),
        'PGUSER':url.username, 'PGPASSWORD':url.password or '', 'PGDATABASE':url.database or 'postgres',
        'PGSSLMODE':url.query.get('sslmode','require'), 'PGCONNECT_TIMEOUT':'10',
        'PGOPTIONS':'-c default_transaction_read_only=on'}
    if environment['PGSSLMODE'] not in ('require','verify-ca','verify-full'):
        print('TLS obrigatório.'); return 1
    destination.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(ZoneInfo('America/Sao_Paulo')).strftime('%Y-%m-%d_%H-%M-%S_BRT')
    archive = destination / f'jardim-de-papel-dev_{PROJECT}_{timestamp}.dump'
    if archive.exists():
        print('Arquivo de destino já existe; nenhum arquivo substituído.'); return 1
    report = {'project_reference':PROJECT,'created_at':datetime.now(ZoneInfo('America/Sao_Paulo')).isoformat(),
        'format':'custom','path':str(archive),'valid':False,'storage_files_included':False,
        'limitations':['Logical database archive, not cluster roles/tablespaces or Supabase project configuration.',
                       'Storage object metadata is not a backup of object bytes.',
                       'Managed extensions, roles and permissions require a compatible isolated destination.']}
    engine = create_engine(url, hide_parameters=True, connect_args={'connect_timeout':10}, pool_size=1, max_overflow=0)
    try:
        versions = {}
        for tool in ('pg_dump','pg_restore'):
            output = subprocess.run([str(args.bin / (tool+'.exe')),'--version'], capture_output=True, text=True, creationflags=flags, timeout=10)
            if output.returncode: raise RuntimeError('Client unavailable')
            versions[tool] = output.stdout.strip()
        with engine.connect().execution_options(isolation_level='REPEATABLE READ') as connection:
            with connection.begin():
                connection.execute(text('SET TRANSACTION READ ONLY'))
                connection.execute(text("SET LOCAL statement_timeout='30s'"))
                connection.execute(text("SET LOCAL TIME ZONE 'UTC'"))
                report['server_version'] = connection.execute(text("SELECT current_setting('server_version')")).scalar_one()
                major = int(report['server_version'].split('.')[0])
                if any(int(re.search(r'(\d+)\.',v).group(1)) != major for v in versions.values()):
                    raise RuntimeError('Client/server major mismatch')
                report['tools'] = versions
                report['revision'] = connection.execute(text('SELECT version_num FROM public.alembic_version')).scalar_one()
                if report['revision'] != '0003_user_display_name': raise RuntimeError('Unexpected revision')
                report['counts'] = {table:connection.execute(text(f'SELECT count(*) FROM public.{table}')).scalar_one() for table in TABLES}
                # Frozen original-column fingerprints allow later additive DDL
                # without mistaking new defaults for changes to stored content.
                report['table_columns'] = {table:list(connection.execute(text("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:table ORDER BY ordinal_position"),{'table':table}).scalars()) for table in TABLES}
                report['content_fingerprints'] = {table:connection.execute(text(f"SELECT md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' ORDER BY row_to_json(t)::text),'')) FROM (SELECT * FROM public.{table}) t")).scalar_one() for table in TABLES}
                report['constraints'] = [dict(row) for row in connection.execute(text("SELECT c.relname table_name,x.conname,pg_get_constraintdef(x.oid) definition,x.convalidated FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY 1,2")).mappings()]
                report['indexes'] = [dict(row) for row in connection.execute(text("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2")).mappings()]
                report['auth_users'] = connection.execute(text('SELECT count(*) FROM auth.users')).scalar_one()
                report['admins'] = connection.execute(text("SELECT count(*) FROM public.users WHERE role='admin'")).scalar_one()
                report['extensions'] = [dict(row) for row in connection.execute(text('SELECT extname,extversion FROM pg_extension ORDER BY extname')).mappings()]
                snapshot = connection.execute(text('SELECT pg_export_snapshot()')).scalar_one()
                # Snapshot kept alive until pg_dump finishes; counts describe the same point in time.
                process = subprocess.run([str(args.bin / 'pg_dump.exe'),'--no-password','--format=custom',
                    '--lock-wait-timeout=10s','--snapshot='+snapshot,'--file='+str(archive)], env=environment,
                    stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=flags, timeout=600)
                report['pg_dump_exit_code'] = process.returncode
                report['pg_dump_stderr_empty'] = not bool(process.stderr.strip())
                if process.returncode or process.stderr.strip(): raise RuntimeError('Dump failed or warnings need review')
        # Clear credentials before running purely local archive validation commands.
        result = subprocess.run([str(args.bin / 'pg_restore.exe'),'--list',str(archive)], capture_output=True, creationflags=flags, timeout=30)
        if result.returncode: raise RuntimeError('Invalid archive TOC')
        toc = result.stdout.decode('utf-8', errors='replace')
        archive.with_suffix('.toc.txt').write_text(toc, encoding='utf-8')
        for table in (*TABLES,'alembic_version'):
            if not re.search(r' TABLE public '+re.escape(table)+r' ',toc) or not re.search(r' TABLE DATA public '+re.escape(table)+r' ',toc):
                raise RuntimeError('Required table or data missing')
        # Listing alone does not exercise compressed data blocks. Decode all entries to NUL;
        # no database destination is specified, so pg_restore cannot connect or restore.
        decode = subprocess.run([str(args.bin / 'pg_restore.exe'),'--file='+os.devnull,str(archive)],
            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=flags, timeout=120)
        if decode.returncode or decode.stderr.strip(): raise RuntimeError('Archive decompression failed')
        with archive.open('rb') as stream:
            digest = hashlib.file_digest(stream,'sha256').hexdigest()
        report.update(valid=True,size_bytes=archive.stat().st_size,sha256=digest,toc_entries=len([line for line in toc.splitlines() if line and not line.startswith(';')]),
            all_application_tables_and_data=True,full_archive_decoded=True,
            schema_sections={'constraints':bool(re.search(r' CONSTRAINT public ',toc)), 'fk_constraints':bool(re.search(r' FK CONSTRAINT public ',toc)),
                'indexes':bool(re.search(r' INDEX public ',toc)), 'acls':bool(re.search(r' ACL ',toc))})
        if report['size_bytes'] < 1024 or not all(report['schema_sections'].values()): raise RuntimeError('Incomplete archive')
        archive.with_suffix('.sha256').write_text(digest+'  '+archive.name+'\n',encoding='ascii')
        archive.with_suffix('.validation.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
        print(json.dumps({key:report[key] for key in ('path','size_bytes','sha256','revision','counts','admins','valid')},ensure_ascii=False))
        return 0
    except Exception:
        report['valid'] = False
        archive.with_suffix('.validation.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
        print('Backup não validado. Interrompa a implantação; nenhum erro com credenciais foi registrado.'); return 1
    finally:
        environment.pop('PGPASSWORD', None)
        engine.dispose()


if __name__ == '__main__':
    raise SystemExit(main())
