from __future__ import annotations

import os
from pathlib import Path
import unittest
from unittest.mock import patch

from app.jobs import compute_shard_slot
from app.settings import load_settings


class SettingsAndContractsTest(unittest.TestCase):
    def test_production_rejects_placeholder_secrets(self) -> None:
        with patch.dict(os.environ, {"ENVIRONMENT": "production"}, clear=True):
            with self.assertRaises(ValueError):
                load_settings()

    def test_production_accepts_strong_secrets(self) -> None:
        strong = "a" * 32
        with patch.dict(
            os.environ,
            {
                "ENVIRONMENT": "production",
                "JWT_SECRET": strong,
                "INVITATION_SECRET": strong,
                "TRACE_ADMIN_TOKEN": strong,
            },
            clear=True,
        ):
            settings = load_settings()
            self.assertTrue(settings.is_production)

    def test_shard_slot_in_range_and_deterministic(self) -> None:
        slot = compute_shard_slot("couple-123")
        self.assertGreaterEqual(slot, 0)
        self.assertLess(slot, 24)
        self.assertEqual(slot, compute_shard_slot("couple-123"))

    def test_rag_knowledge_base_migrated(self) -> None:
        root = Path(__file__).resolve().parents[1] / "knowledge"
        self.assertTrue((root / "seeds" / "catalog.yaml").is_file())
        cards = list((root / "cards").rglob("*.md"))
        self.assertEqual(len(cards), 60)


if __name__ == "__main__":
    unittest.main()
