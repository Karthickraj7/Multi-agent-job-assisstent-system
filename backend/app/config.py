from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BASE_DIR / ".env"), str(BASE_DIR / "backend" / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "JobPilot AI"
    environment: str = "development"
    demo_mode: bool = True
    secret_key: str = "dev-only-change-me-in-production-please-32-chars"
    database_url: str = f"sqlite:///{(BASE_DIR / 'data' / 'jobpilot.db').as_posix()}"
    frontend_origin: str = "http://localhost:5173"
    access_token_minutes: int = 60
    refresh_token_days: int = 14
    upload_dir: str = str(BASE_DIR / "data" / "uploads")
    max_upload_mb: int = 10
    cookie_secure: bool = False

    gemini_api_key: str = ""
    # Groq Cloud uses the OpenAI-compatible API. GROK_API_KEY is accepted as a
    # legacy alias because earlier releases shipped that variable name.
    groq_api_key: str = Field(default="", validation_alias=AliasChoices("GROQ_API_KEY", "GROK_API_KEY"))
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    adzuna_app_id: str = ""
    adzuna_app_key: str = ""
    jooble_api_key: str = ""

    # Naukri / LinkedIn / Indeed job portals.
    # Search works through official partner APIs once credentials are supplied.
    # Without them the app falls back to an honest, attributed deep link.
    naukri_app_id: str = ""
    naukri_system_id: str = ""
    linkedin_access_token: str = ""
    linkedin_api_version: str = "202411"
    indeed_publisher_id: str = ""
    indeed_country: str = "in"

    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    email_from: str = "no-reply@jobpilot.local"

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def demo_billing_enabled(self) -> bool:
        return self.demo_mode and not self.razorpay_key_id


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    if settings.is_sqlite:
        Path(settings.database_url.replace("sqlite:///", "")).parent.mkdir(parents=True, exist_ok=True)
    return settings


settings = get_settings()
