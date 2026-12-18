from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

Environment = Literal["development", "staging", "production"]

_DEV_PLACEHOLDERS = {
    "dev-only-jwt-secret-replace-me",
    "dev-only-invitation-secret-replace-me",
    "dev-only-trace-admin-token-32chars-min",
    "",
}


@dataclass(frozen=True)
class Settings:
    """Runtime configuration loaded from environment variables."""

    environment: Environment
    database_url: str
    redis_url: str
    s3_internal_endpoint: str
    s3_public_endpoint: str
    s3_bucket: str
    s3_access_key: str
    s3_secret_key: str
    jwt_secret: str
    invitation_secret: str
    trace_admin_token: str
    deepseek_api_key: str
    zhipu_api_key: str
    stt_mode: str
    funasr_url: str

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    def validate_for_startup(self) -> None:
        if not self.is_production:
            return
        if self.jwt_secret in _DEV_PLACEHOLDERS or len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET must be at least 32 chars and non-placeholder in production")
        if self.invitation_secret in _DEV_PLACEHOLDERS or len(self.invitation_secret) < 32:
            raise ValueError("INVITATION_SECRET must be at least 32 chars in production")
        if self.trace_admin_token in _DEV_PLACEHOLDERS or len(self.trace_admin_token) < 32:
            raise ValueError("TRACE_ADMIN_TOKEN must be at least 32 chars in production")


def load_settings() -> Settings:
    env = os.getenv("ENVIRONMENT", "development").strip().lower()
    if env not in ("development", "staging", "production"):
        env = "development"
    settings = Settings(
        environment=env,  # type: ignore[arg-type]
        database_url=os.getenv(
            "DATABASE_URL",
            "postgresql+psycopg://timemate:changeme_dev_pg@127.0.0.1:5432/timemate",
        ),
        redis_url=os.getenv("REDIS_URL", "redis://:changeme_dev_redis@127.0.0.1:6379/0"),
        s3_internal_endpoint=os.getenv("S3_INTERNAL_ENDPOINT", "http://127.0.0.1:9000"),
        s3_public_endpoint=os.getenv("S3_PUBLIC_ENDPOINT", "http://127.0.0.1:9000"),
        s3_bucket=os.getenv("S3_BUCKET", "app-private"),
        s3_access_key=os.getenv("S3_ACCESS_KEY", "timemate_minio"),
        s3_secret_key=os.getenv("S3_SECRET_KEY", "changeme_dev_minio"),
        jwt_secret=os.getenv("JWT_SECRET", "dev-only-jwt-secret-replace-me"),
        invitation_secret=os.getenv("INVITATION_SECRET", "dev-only-invitation-secret-replace-me"),
        trace_admin_token=os.getenv("TRACE_ADMIN_TOKEN", "dev-only-trace-admin-token-32chars-min"),
        deepseek_api_key=os.getenv("DEEPSEEK_API_KEY", ""),
        zhipu_api_key=os.getenv("ZHIPU_API_KEY", ""),
        stt_mode=os.getenv("STT_MODE", "cloud_stt"),
        funasr_url=os.getenv("FUNASR_URL", "http://funasr:8000"),
    )
    settings.validate_for_startup()
    return settings
