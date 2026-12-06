from functools import lru_cache
from urllib.parse import urlparse
from pydantic import Field, SecretStr, model_validator
from sqlalchemy.engine import make_url
from pydantic_settings import BaseSettings, SettingsConfigDict

LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

class Settings(BaseSettings):
    # hide_input: erros de validação não podem imprimir credenciais.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)
    # Somente o valor exato "local" ativa as regras de desenvolvimento.
    app_env: str | None = None
    database_url: SecretStr | None = None
    supabase_url: str | None = None
    supabase_jwt_audience: str = "authenticated"
    supabase_jwt_secret: SecretStr | None = None
    supabase_service_role_key: SecretStr | None = None
    supabase_storage_bucket: str = "editorial-media"
    media_signed_url_seconds: int = Field(default=900, ge=60, le=3600)
    reading_profiles_enabled: bool = False
    transport_diagnostics_enabled: bool = False
    transport_diagnostics_insecure_local: bool = False
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    @model_validator(mode="after")
    def local_never_reaches_remote(self):
        """Vale para a API, o Alembic e as ferramentas que usam Settings."""
        if self.app_env != "local":
            return self
        if self.database_url:
            url = make_url(self.sqlalchemy_url())
            # host/hostaddr/service na query substituem o host da URL no driver.
            if url.host not in LOCAL_HOSTS or {"host", "hostaddr", "service"} & set(url.query):
                raise ValueError("APP_ENV=local aceita somente banco de dados local")
        if self.supabase_url and urlparse(self.supabase_url).hostname not in LOCAL_HOSTS:
            raise ValueError("APP_ENV=local aceita somente Supabase local")
        return self

    def sqlalchemy_url(self) -> str:
        if not self.database_url:
            raise ValueError("DATABASE_URL não configurada")
        url = self.database_url.get_secret_value()
        if url.startswith("postgresql://"):
            url = "postgresql+psycopg://" + url[len("postgresql://"):]
        elif url.startswith("postgres://"):
            url = "postgresql+psycopg://" + url[len("postgres://"):]
        if not url.startswith("postgresql+psycopg://"):
            raise ValueError("DATABASE_URL deve usar PostgreSQL e Psycopg 3")
        try:
            parsed = make_url(url)
        except Exception:
            raise ValueError("DATABASE_URL inválida") from None
        if parsed.host and parsed.host.endswith(".supabase.com"):
            sslmode = parsed.query.get("sslmode")
            if sslmode in ("disable", "allow", "prefer"):
                raise ValueError("A conexão Supabase exige TLS")
            if not sslmode:
                parsed = parsed.update_query_dict({"sslmode": "require"})
        return parsed.render_as_string(hide_password=False)

@lru_cache
def get_settings() -> Settings:
    return Settings()
