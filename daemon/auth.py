"""Bearer-token gate for the control API (POST routes).

Fail-closed: if NARAD_API_TOKEN is unset every POST is refused (503 upstream),
so a forgotten env var can never expose control. The token is never logged.
"""
import hmac
import os

TOKEN_ENV = "NARAD_API_TOKEN"


def token() -> str:
    return os.environ.get(TOKEN_ENV, "")


def check(header: str | None) -> bool:
    """True only when a token is configured AND the bearer header matches it."""
    expected = token()
    if not expected or not header:
        return False
    scheme, _, value = header.partition(" ")
    if scheme.strip().lower() != "bearer" or not value.strip():
        return False
    return hmac.compare_digest(value.strip(), expected)
