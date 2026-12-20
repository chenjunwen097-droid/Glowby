from __future__ import annotations

import unittest
from pathlib import Path

from app.config import validate


class SettingsAndContractsTest(unittest.TestCase):
    """原骨架 settings/shard 契约已被入仓实现取代（app.config 校验）；
    保留生产配置校验与知识卡完整性两类仍有意义的契约。"""

    def test_production_rejects_weak_secret(self) -> None:
        with self.assertRaises(RuntimeError):
            validate({"ENVIRONMENT": "production", "JWT_SECRET": "short"})

    def test_production_requires_smtp_and_https_media(self) -> None:
        env = {
            "ENVIRONMENT": "production",
            "JWT_SECRET": "x7Kp9Qm2WzR4vN8bT5yH3jF6dS1aGcLe",
            "DATABASE_URL": "postgresql://timemate:pw@postgres:5432/timemate",
        }
        with self.assertRaises(RuntimeError):
            validate(env)
        env.update(
            SMTP_HOST="smtp.example.com",
            SMTP_USER="noreply@example.com",
            SMTP_PASSWORD="placeholder",
            S3_PUBLIC_ENDPOINT="https://media.example.org",
        )
        validate(env)  # 不抛错即通过

    def _valid_production_env(self) -> dict:
        return {
            "ENVIRONMENT": "production",
            "JWT_SECRET": "x7Kp9Qm2WzR4vN8bT5yH3jF6dS1aGcLe",
            "DATABASE_URL": "postgresql://u:p@db:5432/timemate",
            "SMTP_HOST": "smtp.example.com",
            "SMTP_USER": "noreply@example.com",
            "SMTP_PASSWORD": "smtp-secret",
            "S3_PUBLIC_ENDPOINT": "https://media.example.org",
        }

    def test_production_rejects_guest_debug_and_dev_cors(self) -> None:
        for key in ("DOLL_GUEST_DEBUG", "TIMEMATE_CORS_DEV"):
            for value in ("1", "true", "yes", "on"):
                env = self._valid_production_env()
                env[key] = value
                with self.assertRaises(RuntimeError, msg=f"{key}={value}"):
                    validate(env)

    def test_production_allows_debug_switches_off(self) -> None:
        env = self._valid_production_env()
        env.update(DOLL_GUEST_DEBUG="0", TIMEMATE_CORS_DEV="false")
        validate(env)  # 不抛错即通过

    def test_non_production_allows_guest_debug(self) -> None:
        validate({"ENVIRONMENT": "test", "DOLL_GUEST_DEBUG": "1",
                  "TIMEMATE_CORS_DEV": "1"})

    def test_health_dependencies_contract(self) -> None:
        # spec §401: database / object_storage 均返回 ready（Redis 已移除，口径待定）
        import os
        from unittest.mock import patch

        from starlette.testclient import TestClient

        from app.main import app

        with patch.dict(os.environ, {"S3_ENDPOINT": "http://127.0.0.1:9"}):
            with TestClient(app, raise_server_exceptions=False) as client:
                r = client.get("/api/v1/health/dependencies")
        self.assertIn(r.status_code, (200, 503))
        body = r.json()
        self.assertEqual(set(body), {"database", "object_storage"})
        for value in body.values():
            self.assertIn(value, ("ready", "unavailable"))
        if r.status_code == 200:
            self.assertEqual(set(body.values()), {"ready"})

    def test_rag_knowledge_base_migrated(self) -> None:
        root = Path(__file__).resolve().parents[1] / "knowledge"
        self.assertTrue((root / "seeds" / "catalog.yaml").is_file())
        cards = list((root / "cards").rglob("*.md"))
        self.assertEqual(len(cards), 60)


if __name__ == "__main__":
    unittest.main()
