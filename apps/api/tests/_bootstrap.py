"""Shared test-environment bootstrap (import before any `app.*` module).

Sets the in-process SQLite / dev-code environment and clears real
credentials from the environment so tests never touch production
services. Importing this module applies the settings; call
`bootstrap_test_env()` only if a test mutated os.environ afterwards.
"""

import os


def bootstrap_test_env():
    os.environ.update(
        LOCAL_DB=":memory:",
        DEV_CODES="1",
        ENVIRONMENT="test",
        JWT_SECRET="test-secret",
    )
    for key in (
        "DATABASE_URL",
        "SMTP_HOST",
        "DEEPSEEK_API_KEY",
        "ZHIPU_API_KEY",
        "ENABLE_RAG",
    ):
        os.environ.pop(key, None)


bootstrap_test_env()
