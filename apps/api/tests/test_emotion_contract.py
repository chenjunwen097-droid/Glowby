import re
import unittest
from pathlib import Path

from tests import _bootstrap  # noqa: F401  (test env, before app imports)

from app.shared import EMOTIONS

PLACEHOLDER_SPEC = (
    Path(__file__).resolve().parents[2]
    / 'mobile' / 'src' / 'assets' / 'placeholderSpec.ts'
)


class EmotionContractTests(unittest.TestCase):
    """S1 (code-review Standards): the 12-emotion enum is hardcoded on
    both stacks (backend shared.EMOTIONS, frontend placeholderSpec
    EMOTION_KEYS). Adding/removing/renaming on either side must turn
    this test red instead of silently drifting."""

    def test_backend_emotions_match_frontend_emotion_keys(self):
        source = PLACEHOLDER_SPEC.read_text(encoding='utf-8')
        block = re.search(r'EMOTION_KEYS\s*=\s*\[(.*?)\]\s*as const', source, re.S)
        self.assertIsNotNone(block, 'EMOTION_KEYS not found in placeholderSpec.ts')
        frontend_keys = re.findall(r"'([a-z_]+)'", block.group(1))
        self.assertEqual(list(EMOTIONS), frontend_keys)
        self.assertEqual(len(EMOTIONS), 12)


if __name__ == '__main__':
    unittest.main()
