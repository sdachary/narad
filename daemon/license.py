"""Licence verification for a narad install (KAN-276).

The licence server issues a signed token; this module verifies it **locally**,
with a public key compiled in, so a running install needs no network to know
whether it is licensed. The phone-home only refreshes `last_seen` and tells us
about a revocation; it never gates startup.

Why Ed25519 and not the HMAC the server shipped with (KAN-275): a customer holds
the daemon, so any *shared* secret in it is a secret the customer can use to
mint their own licence. Only a signature they cannot produce is worth anything.
Python's stdlib has no Ed25519, so the 60 lines below are the RFC 8032
reference arithmetic; `tests/test_license.py` pins them to the RFC's own test
vectors rather than to this module's own signer.

Rules, in order of precedence:

* no token          -> ``unlicensed`` (free tier, nothing is broken)
* bad signature     -> ``invalid``    (treat as unlicensed, say so in the log)
* revoked (recent)  -> ``revoked``    (fail closed: the server said so)
* past exp+grace    -> ``expired``    (fail closed)
* within grace      -> ``grace``      (full function, warn)
* valid             -> ``valid``      (full function)

A token carries two clocks. ``exp`` is the token's own expiry — 35 days, the
monthly phone-home plus slack — so a stale token stops working on its own. A
paid licence also carries ``period_end``: the end of the period the customer
paid for. The licence stops at whichever of the two comes first, so a
subscription that was not renewed runs out even if the token was refreshed, and
a token that was never refreshed runs out even if the period has not ended.

Network failure during a phone-home is *not* an error: we keep the last known
state and log. That is the fail-open half. Revocation and expiry are the
fail-closed half.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

logger = logging.getLogger("narad.license")

# ---------------------------------------------------------------- Ed25519

_Q = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493


def _inv(x: int) -> int:
    return pow(x, _Q - 2, _Q)


_D = -121665 * _inv(121666) % _Q
_I = pow(2, (_Q - 1) // 4, _Q)


def _recover_x(y: int, sign: int) -> int | None:
    if y >= _Q:
        return None
    x2 = (y * y - 1) * _inv(_D * y * y + 1) % _Q
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_Q + 3) // 8, _Q)
    if (x * x - x2) % _Q != 0:
        x = x * _I % _Q
    if (x * x - x2) % _Q != 0:
        return None
    if (x & 1) != sign:
        x = _Q - x
    return x


_GY = 4 * _inv(5) % _Q
_GX = _recover_x(_GY, 0)
_G = (_GX, _GY, 1, _GX * _GY % _Q)  # extended coords, identity is (0, 1, 1, 0)


def _add(p, q):
    a = (p[1] - p[0]) * (q[1] - q[0]) % _Q
    b = (p[1] + p[0]) * (q[1] + q[0]) % _Q
    c = 2 * p[3] * q[3] * _D % _Q
    d = 2 * p[2] * q[2] % _Q
    e, f, g, h = b - a, d - c, d + c, b + a
    return (e * f % _Q, g * h % _Q, f * g % _Q, e * h % _Q)


def _mul(s: int, p):
    q = (0, 1, 1, 0)
    while s > 0:
        if s & 1:
            q = _add(q, p)
        p = _add(p, p)
        s >>= 1
    return q


def _compress(p) -> bytes:
    zi = _inv(p[2])
    x = p[0] * zi % _Q
    y = p[1] * zi % _Q
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


def _decompress(data: bytes):
    if len(data) != 32:
        return None
    y = int.from_bytes(data, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    if x is None:
        return None
    return (x, y, 1, x * y % _Q)


def _sha512_int(*parts: bytes) -> int:
    h = hashlib.sha512()
    for part in parts:
        h.update(part)
    return int.from_bytes(h.digest(), "little")


def ed25519_verify(public_key: bytes, message: bytes, signature: bytes) -> bool:
    """RFC 8032 section 5.1.7 verification. False on anything malformed."""
    if len(public_key) != 32 or len(signature) != 64:
        return False
    a_point = _decompress(public_key)
    if a_point is None:
        return False
    r_bytes, s_bytes = signature[:32], signature[32:]
    s = int.from_bytes(s_bytes, "little")
    if s >= _L:
        return False
    r_point = _decompress(r_bytes)
    if r_point is None:
        return False
    h = _sha512_int(r_bytes, public_key, message) % _L
    left = _mul(s, _G)
    right = _add(r_point, _mul(h, a_point))
    return _compress(left) == _compress(right)


# ---------------------------------------------------------------- tokens

PREFIX = "v2."


def _b64u_decode(text: str) -> bytes:
    padded = text.replace("-", "+").replace("_", "/")
    return base64.b64decode(padded + "=" * (-len(padded) % 4))


def verify_token(token: str, public_key: bytes) -> dict[str, Any] | None:
    """Claims from a valid token, else None. Never raises."""
    if not isinstance(token, str) or not token.startswith(PREFIX):
        return None
    body = token[len(PREFIX):]
    try:
        payload_b64, sig_b64 = body.rsplit(".", 1)
        payload = _b64u_decode(payload_b64)
        signature = _b64u_decode(sig_b64)
    except (ValueError, TypeError):
        return None
    if not ed25519_verify(public_key, payload, signature):
        return None
    try:
        claims = json.loads(payload)
    except ValueError:
        return None
    return claims if isinstance(claims, dict) else None


# ---------------------------------------------------------------- state

VALID = "valid"
GRACE = "grace"
EXPIRED = "expired"
REVOKED = "revoked"
INVALID = "invalid"
UNLICENSED = "unlicensed"

# Tokens carry their own expiry; the grace window is slack on top of it so a
# missed monthly phone-home does not switch a paying install off mid-project.
GRACE_SECONDS = 5 * 86_400
PAID_TIERS = ("starter", "pro", "enterprise")
PREMIUM_FEATURES = ("notion_publish", "embed", "feedback")

# What each paid tier unlocks. These are the tiers the licence server issues
# (functions/_lib/license.js), so a Starter customer can publish to Notion —
# that is what the Starter bundle ships — while the embeddings plugin and the
# feedback loop stay Pro and above.
TIER_FEATURES = {
    "starter": frozenset({"notion_publish"}),
    "pro": frozenset({"notion_publish", "embed", "feedback"}),
    "enterprise": frozenset({"notion_publish", "embed", "feedback"}),
}


@dataclass
class LicenseStatus:
    """What the rest of the daemon is allowed to ask about the licence."""

    state: str = UNLICENSED
    tier: str = "free"
    expires_at: int | None = None
    grace_until: int | None = None
    last_seen: int | None = None
    reason: str = ""
    checked_at: int = field(default_factory=lambda: int(time.time()))
    # The end of the paid period, in unix seconds. None is a perpetual
    # licence — or a token minted before the period was part of the claim.
    period_end: int | None = None

    @property
    def licensed(self) -> bool:
        return self.state in (VALID, GRACE)

    def allows(self, feature: str) -> bool:
        """Free tier allows everything except the premium feature list."""
        if feature not in PREMIUM_FEATURES:
            return True
        return self.licensed and feature in TIER_FEATURES.get(self.tier, frozenset())

    @property
    def message(self) -> str:
        """The message for the first premium feature."""
        return self.message_for(PREMIUM_FEATURES[0])

    def message_for(self, feature: str) -> str:
        """The 402 body for a feature this licence does not unlock."""
        if self.allows(feature):
            return ""
        if self.state == UNLICENSED:
            return "No licence key. Premium features need a paid tier."
        if self.state == INVALID:
            return "Licence token is not valid for this build. Premium features are off."
        if self.state == REVOKED:
            return "This licence was revoked. Premium features are off."
        if self.state == EXPIRED:
            return "Licence expired. Renew to re-enable premium features."
        return f"Tier '{self.tier}' does not include this feature."

    def to_dict(self) -> dict[str, Any]:
        out = asdict(self)
        out["licensed"] = self.licensed
        return out


def evaluate(claims: dict[str, Any] | None, *, revoked: bool = False,
             now: int | None = None) -> LicenseStatus:
    """Pure decision function: claims + revocation flag -> status. No I/O."""
    now = int(time.time()) if now is None else now
    if claims is None:
        return LicenseStatus(state=INVALID, reason="missing_or_bad_token")

    exp = claims.get("exp")
    if not isinstance(exp, int) or isinstance(exp, bool):
        return LicenseStatus(state=INVALID, reason="token_has_no_expiry")

    tier = str(claims.get("tier") or "free")

    # The paid period, when the token carries one. A token minted before the
    # period was part of the claim has none, and is treated as perpetual.
    raw_period = claims.get("period_end")
    period_end = raw_period if isinstance(raw_period, int) and not isinstance(raw_period, bool) else None

    # The licence ends at whichever clock runs out first: the token's own
    # expiry, or the end of the period the customer paid for.
    effective_exp = min(exp, period_end) if period_end is not None else exp
    base = dict(tier=tier, expires_at=effective_exp,
                grace_until=effective_exp + GRACE_SECONDS, period_end=period_end)

    if revoked:
        return LicenseStatus(state=REVOKED, reason="revoked_by_server", **base)
    if now > effective_exp + GRACE_SECONDS:
        reason = "paid_period_ended" if (period_end is not None and period_end <= exp) \
            else "past_expiry_and_grace"
        return LicenseStatus(state=EXPIRED, reason=reason, **base)
    if now > effective_exp:
        return LicenseStatus(state=GRACE, reason="within_grace", **base)
    return LicenseStatus(state=VALID, reason="ok", **base)


# ---------------------------------------------------------------- manager


class LicenseManager:
    """Holds the local view of the licence and refreshes it when it can.

    The state file is the only mutable thing here: it remembers the last
    successful phone-home, including a revocation, so an offline install still
    honours a revoke it already learned about.
    """

    def __init__(self, public_key: bytes, *, key: str | None = None,
                 install_id: str | None = None, state_path: str | Path | None = None,
                 server: str | None = None, now=time.time):
        self.public_key = public_key
        self.key = key or os.environ.get("NARAD_LICENSE_KEY", "")
        self.install_id = install_id or os.environ.get("NARAD_INSTALL_ID", "")
        self.server = (server or os.environ.get("NARAD_LICENSE_SERVER", "")).rstrip("/")
        self.state_path = Path(state_path) if state_path else None
        self._now = now
        self._status = LicenseStatus()

    # -- state file

    def _load_cache(self) -> dict[str, Any]:
        if not self.state_path or not self.state_path.exists():
            return {}
        try:
            return json.loads(self.state_path.read_text())
        except (OSError, ValueError):
            return {}

    def _save_cache(self, payload: dict[str, Any]) -> None:
        if not self.state_path:
            return
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            self.state_path.write_text(json.dumps(payload, indent=2, sort_keys=True))
        except OSError as error:  # a read-only volume must not break startup
            logger.warning("licence cache not written: %s", error)

    # -- evaluation

    def status(self) -> LicenseStatus:
        """Verify the token offline. No network, ever."""
        if not self.key:
            self._status = LicenseStatus(state=UNLICENSED, reason="no_key_configured")
            return self._status

        claims = verify_token(self.key, self.public_key)
        cache = self._load_cache()
        # A revoke we already learned about survives a restart and stays in force
        # until a phone-home says otherwise.
        revoked = bool(cache.get("revoked"))
        status = evaluate(claims, revoked=revoked, now=int(self._now()))
        if cache.get("last_seen"):
            status.last_seen = int(cache["last_seen"])
        self._status = status
        if status.state != VALID:
            logger.warning("licence state %s: %s", status.state, status.reason)
        return status

    def phone_home(self, *, timeout: float = 5.0) -> LicenseStatus:
        """Refresh last_seen/revoked from the server. Never raises, never blocks startup."""
        status = self.status()
        if status.state in (UNLICENSED, INVALID) or not self.server:
            return status
        try:
            import httpx

            response = httpx.post(
                f"{self.server}/api/license/validate",
                json={"key": self.key, "install_id": self.install_id, "token": self.key},
                timeout=timeout,
            )
        except Exception as error:  # noqa: BLE001 - any failure is "stay offline"
            logger.warning("licence phone-home skipped: %s", error)
            return status

        if response.status_code == 403:
            self._save_cache({**self._load_cache(), "revoked": True,
                              "revoked_at": int(self._now())})
            status.state = REVOKED
            status.reason = "revoked_by_server"
            logger.warning("licence revoked by server; premium features off")
            return status
        if response.status_code != 200:
            logger.warning("licence phone-home returned %s; keeping last known state",
                           response.status_code)
            return status

        try:
            body = response.json()
        except ValueError:
            return status
        # The server may hand back a rotated token; adopt it only if it verifies.
        rotated = body.get("signed_token")
        if rotated and verify_token(rotated, self.public_key):
            self.key = rotated
            # A 200 is the server saying the licence is good, so a revoke we
            # learned earlier is lifted before the status is recomputed.
            self._save_cache({**self._load_cache(), "revoked": False})
            # The new token can carry a new paid period, so the status is
            # recomputed rather than carried over from the old token.
            status = self.status()

        status.last_seen = int(self._now())
        self._save_cache({
            "last_seen": status.last_seen,
            "revoked": False,
            "tier": status.tier,
            "period_end": status.period_end,
            "install_id": self.install_id,
        })
        return status

    @property
    def current(self) -> LicenseStatus:
        return self._status
