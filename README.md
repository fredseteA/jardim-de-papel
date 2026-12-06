# Jardim de Papel V3

Aplicativo de histórias infantis: frontend React em `frontend/`, API FastAPI em `backend/` e documentação em `docs/`.

- **Desenvolver:** [docs/local-development.md](docs/local-development.md). Tudo roda na sua máquina, inclusive banco e login.
- **Publicar:** [docs/production-release.md](docs/production-release.md). Produção sai somente da `main`.
- **API:** [backend/README.md](backend/README.md).
- **Integração frontend/backend:** [docs/frontend-backend-integration.md](docs/frontend-backend-integration.md).
- **Instalação como PWA:** [docs/pwa-installation.md](docs/pwa-installation.md).

Verificações do frontend, em `frontend/`: `npm run typecheck`, `npm run lint`, `npm test` e `npm run build`. Do backend, em `backend/`: `.venv312\Scripts\python -m pytest`.

Na Vercel, o **Root Directory** é `frontend`. O arquivo `frontend/vercel.json` define as rotas.
