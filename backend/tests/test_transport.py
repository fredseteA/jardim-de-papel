from types import SimpleNamespace
from fastapi.testclient import TestClient
from app.main import app
from app.api.v1 import transport


def settings(enabled=False,insecure=False):
    return SimpleNamespace(transport_diagnostics_enabled=enabled,transport_diagnostics_insecure_local=insecure,cors_origins=['http://127.0.0.1:5173'])


def test_public_health_is_fixed_and_never_echoes_input():
    with TestClient(app) as client:
        response=client.get('/api/v1/transport/health?secret=do-not-echo',headers={'Authorization':'Bearer do-not-echo','Cookie':'private=do-not-echo'})
        assert response.status_code==200
        assert response.json()=={'service':'jardim-de-papel-api','status':'ok'}
        assert 'do-not-echo' not in response.text
        assert response.headers['cache-control']=='private, no-store'
        assert 'set-cookie' not in response.headers


def test_cookie_probes_disabled_by_default(monkeypatch):
    monkeypatch.setattr(transport,'get_settings',lambda:settings())
    with TestClient(app) as client:
        for method in ('post','delete'):
            response=getattr(client,method)('/api/v1/transport/cookies',headers={'Origin':'http://127.0.0.1:5173'})
            assert response.status_code==404 and 'set-cookie' not in response.headers
            assert response.headers['cache-control']=='private, no-store'


def test_disposable_multiple_cookies_secure_and_expired(monkeypatch):
    monkeypatch.setattr(transport,'get_settings',lambda:settings(True))
    with TestClient(app) as client:
        headers={'Origin':'http://127.0.0.1:5173'}
        response=client.post('/api/v1/transport/cookies',headers=headers)
        cookies=response.headers.get_list('set-cookie')
        assert len(cookies)==2
        assert all('HttpOnly' in cookie and 'Secure' in cookie and 'SameSite=lax' in cookie and 'Path=/' in cookie and 'Max-Age=60' in cookie and 'Domain=' not in cookie for cookie in cookies)
        assert client.post('/api/v1/transport/cookies',headers={'Origin':'https://evil.test'}).status_code==403
        assert client.post('/api/v1/transport/cookies').status_code==403
        response=client.delete('/api/v1/transport/cookies',headers=headers)
        assert len(response.headers.get_list('set-cookie'))==2
        assert all('Max-Age=0' in cookie for cookie in response.headers.get_list('set-cookie'))


def test_insecure_exception_is_only_for_explicit_local_probe(monkeypatch):
    monkeypatch.setattr(transport,'get_settings',lambda:settings(True,True))
    with TestClient(app,base_url='http://127.0.0.1') as client:
        response=client.post('/api/v1/transport/cookies',headers={'Origin':'http://127.0.0.1:5173'})
        assert all('Secure' not in cookie for cookie in response.headers.get_list('set-cookie'))
    with TestClient(app,base_url='https://production.test') as client:
        response=client.post('/api/v1/transport/cookies',headers={'Origin':'http://127.0.0.1:5173'})
        assert all('Secure' in cookie for cookie in response.headers.get_list('set-cookie'))


def test_existing_guards_and_cors_unchanged():
    with TestClient(app) as client:
        assert client.get('/api/v1/admin/me').status_code==401
        assert client.get('/api/v1/account/me').status_code==401
        assert client.get('/health').status_code==200
        response=client.options('/api/v1/account/me',headers={'Origin':'http://127.0.0.1:5173','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'Authorization,Content-Type'})
        assert response.status_code==200
        assert response.headers.get('access-control-allow-credentials') is None
        assert client.options('/api/v1/account/me',headers={'Origin':'https://evil.test','Access-Control-Request-Method':'POST'}).status_code==400
