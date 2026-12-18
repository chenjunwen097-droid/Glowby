from __future__ import annotations

from contextlib import asynccontextmanager
import logging

from app.settings import Settings, load_settings

logger = logging.getLogger(__name__)


def create_app():
    """Build the TimeMate FastAPI application (single-worker lifespan)."""
    from fastapi import FastAPI

    settings: Settings = load_settings()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # TODO(M1): Start 30s scheduled capsule delivery background coroutine
        logger.info("TimeMate API starting in %s mode", settings.environment)
        yield
        logger.info("TimeMate API shutting down")

    docs_url = None if settings.is_production else "/docs"
    redoc_url = None if settings.is_production else "/redoc"
    openapi_url = None if settings.is_production else "/openapi.json"

    app = FastAPI(
        title="TimeMate API",
        version="0.1.0",
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
        lifespan=lifespan,
    )

    @app.get("/api/v1/health", tags=["health"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "environment": settings.environment}

    @app.get("/api/v1/health/dependencies", tags=["health"])
    async def health_dependencies() -> dict[str, object]:
        # TODO(M1): Wire live Postgres, Redis, and MinIO readiness checks
        return {
            "status": "degraded",
            "dependencies": {
                "database": "pending",
                "redis": "pending",
                "object_storage": "pending",
            },
        }

    return app


try:
    app = create_app()
except ImportError:  # Allows running pure-Python contract tests before pip install
    app = None
