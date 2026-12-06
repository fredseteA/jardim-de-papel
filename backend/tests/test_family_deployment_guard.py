import hashlib
import json
from datetime import datetime, timedelta, timezone
import pytest
from tools import reviewed_family_hardening as guard


@pytest.fixture
def backup(tmp_path,monkeypatch):
    monkeypatch.setattr(guard,'ROOT',tmp_path/'repository')
    archive = tmp_path/'backup.dump'
    archive.write_bytes(b'local synthetic test archive')
    manifest = {'path':str(archive),'valid':True,'project_reference':guard.PROJECT,'revision':'0003_user_display_name',
        'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'size_bytes':archive.stat().st_size,
        'created_at':datetime.now(timezone.utc).isoformat()}
    path = archive.with_suffix('.validation.json')
    path.write_text(json.dumps(manifest),encoding='utf-8')
    return archive,path,manifest


def test_accepts_recent_matching_backup(backup):
    _,path,manifest = backup
    assert guard.validate_backup(path) == manifest


def test_rejects_tampered_backup(backup):
    archive,path,_ = backup
    archive.write_bytes(b'tampered')
    with pytest.raises(ValueError): guard.validate_backup(path)


def test_rejects_old_backup(backup):
    _,path,manifest = backup
    manifest['created_at'] = (datetime.now(timezone.utc)-timedelta(days=2)).isoformat()
    path.write_text(json.dumps(manifest),encoding='utf-8')
    with pytest.raises(ValueError): guard.validate_backup(path)


def test_rejects_backup_of_another_project(backup):
    _,path,manifest = backup
    manifest['project_reference'] = 'another-project'
    path.write_text(json.dumps(manifest),encoding='utf-8')
    with pytest.raises(ValueError): guard.validate_backup(path)
