import os
import secrets


def validate(env):
    if env.get("ENVIRONMENT") != "production":
        return
    key = env.get("JWT_SECRET", "")
    if len(key) < 32 or len(set(key)) < 12 or key in (key + key)[1:-1]:
        raise RuntimeError("JWT_SECRET must be a random secret of at least 32 characters")
    if env.get("DEV_CODES", "0") != "0":
        raise RuntimeError("DEV_CODES must be 0 in production")
    # Unauthenticated debug surfaces must never ride along into production:
    # DOLL_GUEST_DEBUG exposes device control/alerts without login, and
    # TIMEMATE_CORS_DEV opens wildcard CORS. Refuse to start if either is on.
    for field in ("DOLL_GUEST_DEBUG", "TIMEMATE_CORS_DEV"):
        if env.get(field, "").strip().lower() in ("1", "true", "yes", "on"):
            raise RuntimeError(f"{field} must be off in production")
    for field in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "DATABASE_URL"):
        if not env.get(field, "").strip():
            raise RuntimeError(f"{field} required in production")
    from urllib.parse import urlparse
    public = urlparse(env.get("S3_PUBLIC_ENDPOINT", ""))
    if public.scheme != "https" or public.hostname in (None,"localhost","127.0.0.1","::1","media.example.com"):
        raise RuntimeError("Set S3_PUBLIC_ENDPOINT to a reachable HTTPS media domain")


validate(os.environ)
production = os.getenv("ENVIRONMENT") == "production"
secret = (os.getenv("JWT_SECRET") or secrets.token_hex(32)).encode()
