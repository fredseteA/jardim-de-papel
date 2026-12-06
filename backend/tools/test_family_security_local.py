"""Disposable Windows PostgreSQL cluster, SCRAM authentication, loopback only.

No .env changes. No remote database. Requires installed PostgreSQL 17+ binaries.
Temporary files stay in the ignored virtual environment; server always stops.
"""
import argparse
import os
import secrets
import socket
import subprocess
import sys
from pathlib import Path
from uuid import uuid4
import psycopg
from sqlalchemy.engine import URL

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--bin', required=True, type=Path)
    parser.add_argument('tests', nargs='*', help='Optional pytest file/node selectors')
    args = parser.parse_args()
    for name in ('postgres.exe', 'initdb.exe', 'pg_ctl.exe'):
        if not (args.bin / name).is_file():
            print('Binários PostgreSQL incompletos.'); return 1
    folder = Path(sys.prefix).resolve() / ('family-security-pg-'+uuid4().hex)
    if not folder.is_relative_to(ROOT / '.venv312'):
        print('Execute no ambiente virtual .venv312 do backend.'); return 1
    folder.mkdir()
    data, password_file = folder / 'data', folder / 'bootstrap-password'
    password = secrets.token_urlsafe(32)
    password_file.write_text(password, encoding='ascii')
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0)); port = probe.getsockname()[1]
    flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0

    def run(command, **kwargs):
        # Windows postgres children can retain inherited pipe handles. A file
        # avoids waiting forever for EOF after pg_ctl has already exited.
        log = folder / ('command-'+uuid4().hex+'.log')
        with log.open('w', encoding='utf-8') as stream:
            result = subprocess.run(command, cwd=ROOT, stdout=stream, stderr=subprocess.STDOUT, creationflags=flags, **kwargs)
        output = log.read_text(encoding='utf-8', errors='replace').replace(password, '[redacted]')
        if output: print(output, flush=True)
        return result.returncode

    started = False
    try:
        if run([str(args.bin / 'initdb.exe'), '-D', str(data), '-U', 'postgres', '--pwfile='+str(password_file),
                '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', '--encoding=UTF8', '--locale=C'], timeout=60):
            return 1
        password_file.unlink()
        if run([str(args.bin / 'pg_ctl.exe'), '-D', str(data), '-l', str(folder / 'postgres.log'),
                '-o', f'-h 127.0.0.1 -p {port}', '-w', 'start'], timeout=60):
            return 1
        started = True
        with psycopg.connect(host='127.0.0.1', port=port, user='postgres', password=password, dbname='postgres', autocommit=True) as connection:
            connection.execute('CREATE DATABASE test_family_security')
        url = URL.create('postgresql+psycopg', username='postgres', password=password, host='127.0.0.1', port=port, database='test_family_security').render_as_string(hide_password=False)
        environment = {**os.environ, 'DATABASE_URL':url, 'TEST_DATABASE_URL':url, 'PGTOOLS_BIN':str(args.bin.resolve())}
        return run([sys.executable, '-m', 'pytest', *args.tests, '-q', '--basetemp='+str(folder / 'pytest')], env=environment, timeout=180)
    except Exception:
        print('Falha no teste PostgreSQL local; nenhum detalhe de conexão foi registrado.'); return 1
    finally:
        if password_file.exists(): password_file.unlink()
        if started or (data / 'postmaster.pid').exists():
            result = run([str(args.bin / 'pg_ctl.exe'), '-D', str(data), '-m', 'fast', '-w', 'stop'], timeout=30)
            if result: print('ATENÇÃO: confirme a parada do cluster local em '+str(data))


if __name__ == '__main__':
    raise SystemExit(main())
