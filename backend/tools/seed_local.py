"""Dados de teste do ambiente local. Pode ser repetido: só cria o que falta.

Contas e conteúdo são fictícios ou demonstrativos. Recusa qualquer ambiente
que não seja APP_ENV=local; Settings também recusa endereços remotos.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.core.database import get_engine
from app.models import Story, User
from app.modules.accounts.service import bootstrap_account
from app.modules.stories.import_schema import StoryImport
from app.modules.stories.import_service import import_story
from app.scripts.import_chapeuzinho import import_content, load_inventory

# Valem somente no Supabase local.
PASSWORD = 'JardimLocal2026'
ACCOUNTS = (('admin@jardim.test', 'Admin Local', 'admin'), ('responsavel@jardim.test', 'Responsável Local', 'reader'))
DRAFT = ROOT.parent / 'docs/examples/story-import-v1.json'


def auth_subject(client: httpx.Client, email: str, name: str) -> str:
    response = client.get('/admin/users', params={'per_page': 1000})
    response.raise_for_status()
    for user in response.json()['users']:
        if user.get('email') == email:
            return user['id']
    response = client.post('/admin/users', json={'email': email, 'password': PASSWORD, 'email_confirm': True, 'user_metadata': {'full_name': name}})
    response.raise_for_status()
    return response.json()['id']


def has_story(session: Session, slug: str) -> bool:
    return session.scalar(select(Story.id).where(Story.slug == slug)) is not None


def main() -> None:
    settings = get_settings()
    if settings.app_env != 'local' or not settings.supabase_url or not settings.supabase_service_role_key:
        raise SystemExit('Os dados de teste exigem APP_ENV=local e o Supabase local configurado.')
    inventory = load_inventory()
    with Session(get_engine()) as session, session.begin():
        if not has_story(session, inventory.story.slug):
            import_content(session, inventory)
    document = StoryImport.model_validate(json.loads(DRAFT.read_text(encoding='utf-8')))
    with Session(get_engine()) as session:
        if not has_story(session, document.story.slug):
            import_story(session, document)
    key = settings.supabase_service_role_key.get_secret_value()
    with httpx.Client(base_url=f"{settings.supabase_url.rstrip('/')}/auth/v1", headers={'Authorization': f'Bearer {key}', 'apikey': key}, timeout=15) as client:
        for email, name, role in ACCOUNTS:
            subject = auth_subject(client, email, name)
            with Session(get_engine()) as session:
                bootstrap_account(session, subject, name)
                session.scalars(select(User).where(User.auth_provider_subject == subject)).one().role = role
                session.commit()
    print('Dados de teste prontos:', ', '.join(email for email, _, _ in ACCOUNTS))


if __name__ == '__main__':
    main()
