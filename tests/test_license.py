"""Offline checks for licence verification (KAN-276). No network, no credentials.

The Ed25519 arithmetic is pinned to the vectors in RFC 8032 section 7.1 rather
than to a signer in this repo: if it only agreed with itself, a bug would be
invisible.
"""

import base64
import hashlib
import json
import time
import unittest

from daemon import license as lic


# RFC 8032, 7.1 TEST 1 and TEST 2: (public key, message, signature).
RFC_VECTORS = [
    (
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        "",
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155"
        "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    ),
    (
        "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
        "72",
        "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da"
        "085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    ),
]


def vector(i):
    pub, msg, sig = RFC_VECTORS[i]
    return bytes.fromhex(pub), bytes.fromhex(msg), bytes.fromhex(sig)


# RFC 8032 TEST 1 secret key. Test-only: the daemon holds the *public* half and
# never signs anything, so a signer belonging to the test suite is the right
# place for this.
SK = bytes.fromhex("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60")
PK = bytes.fromhex("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")


def _pubkey():
    h = hashlib.sha512(SK).digest()
    a = int.from_bytes(h[:32], "little") & ((1 << 254) - 8) | (1 << 254)
    return h, a, lic._compress(lic._mul(a, lic._G))


def sign(message):
    """RFC 8032 5.1.6, test-only. Lets the suite build tokens the daemon accepts."""
    h, a, pub = _pubkey()
    r = lic._sha512_int(h[32:], message) % lic._L
    big_r = lic._compress(lic._mul(r, lic._G))
    k = lic._sha512_int(big_r, pub, message) % lic._L
    return big_r + ((r + k * a) % lic._L).to_bytes(32, "little")


def token(claims):
    payload = json.dumps(claims, sort_keys=True).encode()
    body = base64.urlsafe_b64encode(payload).decode().rstrip("=")
    sig = base64.urlsafe_b64encode(sign(payload)).decode().rstrip("=")
    return f"{lic.PREFIX}{body}.{sig}"


class Ed25519Test(unittest.TestCase):
    def test_rfc8032_vectors_verify(self):
        for i in range(len(RFC_VECTORS)):
            pub, msg, sig = vector(i)
            self.assertTrue(lic.ed25519_verify(pub, msg, sig), f"vector {i}")

    def test_tampered_message_fails(self):
        pub, msg, sig = vector(0)
        self.assertFalse(lic.ed25519_verify(pub, b"x", sig))

    def test_tampered_signature_fails(self):
        pub, msg, sig = vector(0)
        broken = bytearray(sig)
        broken[0] ^= 0xFF
        self.assertFalse(lic.ed25519_verify(pub, msg, bytes(broken)))

    def test_wrong_public_key_fails(self):
        _, msg, sig = vector(0)
        other, _, _ = vector(1)
        self.assertFalse(lic.ed25519_verify(other, msg, sig))

    def test_malformed_inputs_do_not_raise(self):
        self.assertFalse(lic.ed25519_verify(b"", b"", b""))
        self.assertFalse(lic.ed25519_verify(b"x" * 32, b"msg", b"y" * 64))
        # s >= L is rejected outright (the malleability check)
        pub, msg, sig = vector(0)
        self.assertFalse(lic.ed25519_verify(pub, msg, sig[:32] + b"\xff" * 32))


class TokenParseTest(unittest.TestCase):
    def test_wrong_prefix_is_rejected(self):
        self.assertIsNone(lic.verify_token("v1.abc.def", b"\x00" * 32))
        self.assertIsNone(lic.verify_token("", b"\x00" * 32))
        self.assertIsNone(lic.verify_token(None, b"\x00" * 32))

    def test_garbage_returns_none_without_raising(self):
        for bad in ("v2.", "v2.x", "v2.x.y", "v2.!!!.???"):
            self.assertIsNone(lic.verify_token(bad, b"\x00" * 32), bad)

    def test_a_foreign_key_cannot_mint_a_token(self):
        """The whole point: a valid token for key A is worthless under key B."""
        good = token({"tier": "pro", "exp": 2**31})
        self.assertIsNotNone(lic.verify_token(good, PK))
        self.assertIsNone(lic.verify_token(good, b"\x22" * 32))

    def test_tampered_payload_is_rejected(self):
        good = token({"tier": "starter", "exp": 2**31})
        head, sig = good.rsplit(".", 1)
        forged = lic.PREFIX + base64.urlsafe_b64encode(
            json.dumps({"tier": "enterprise", "exp": 2**31}, sort_keys=True).encode()
        ).decode().rstrip("=") + "." + sig
        self.assertIsNone(lic.verify_token(forged, PK))


class EvaluateTest(unittest.TestCase):
    NOW = 1_800_000_000

    def claims(self, **kw):
        return {"tier": "pro", "exp": self.NOW + 1000, **kw}

    def test_no_token_is_unlicensed_not_crash(self):
        status = lic.evaluate(None, now=self.NOW)
        self.assertEqual(status.state, lic.INVALID)

    def test_valid(self):
        status = lic.evaluate(self.claims(), now=self.NOW)
        self.assertEqual(status.state, lic.VALID)
        self.assertTrue(status.licensed)

    def test_expired_within_grace_still_runs(self):
        status = lic.evaluate(self.claims(exp=self.NOW - 100), now=self.NOW)
        self.assertEqual(status.state, lic.GRACE)
        self.assertTrue(status.licensed)
        self.assertTrue(status.allows("notion_publish"))

    def test_expired_past_grace_fails_closed(self):
        status = lic.evaluate(self.claims(exp=self.NOW - lic.GRACE_SECONDS - 10), now=self.NOW)
        self.assertEqual(status.state, lic.EXPIRED)
        self.assertFalse(status.licensed)
        self.assertFalse(status.allows("embed"))

    def test_revoked_fails_closed_even_when_not_expired(self):
        status = lic.evaluate(self.claims(), revoked=True, now=self.NOW)
        self.assertEqual(status.state, lic.REVOKED)
        self.assertFalse(status.licensed)

    def test_missing_or_boolean_expiry_is_invalid(self):
        self.assertEqual(lic.evaluate({"tier": "pro"}, now=self.NOW).state, lic.INVALID)
        self.assertEqual(lic.evaluate({"tier": "pro", "exp": True}, now=self.NOW).state, lic.INVALID)

    def test_the_paid_period_ends_the_licence(self):
        """A period that was not renewed runs out, even on a fresh token."""
        within = lic.evaluate(self.claims(period_end=self.NOW - 10), now=self.NOW)
        self.assertEqual(within.state, lic.GRACE)
        self.assertEqual(within.period_end, self.NOW - 10)
        past = lic.evaluate(self.claims(period_end=self.NOW - lic.GRACE_SECONDS - 10), now=self.NOW)
        self.assertEqual(past.state, lic.EXPIRED)
        self.assertEqual(past.reason, "paid_period_ended")

    def test_the_earlier_of_the_two_clocks_wins(self):
        """A stale token runs out before a distant paid period does."""
        status = lic.evaluate(self.claims(exp=self.NOW - 100, period_end=self.NOW + 10_000), now=self.NOW)
        self.assertEqual(status.state, lic.GRACE)
        self.assertEqual(status.expires_at, self.NOW - 100)

    def test_a_token_without_a_period_is_perpetual(self):
        """A token minted before the period existed still means 'no end date'."""
        status = lic.evaluate(self.claims(), now=self.NOW)
        self.assertIsNone(status.period_end)
        self.assertEqual(status.expires_at, self.NOW + 1000)
        self.assertEqual(status.state, lic.VALID)

    def test_free_tier_allows_non_premium_only(self):
        status = lic.evaluate({"tier": "free", "exp": self.NOW + 1000}, now=self.NOW)
        self.assertTrue(status.licensed)
        self.assertTrue(status.allows("dashboard"))
        self.assertFalse(status.allows("notion_publish"))
        self.assertTrue(status.message)

    def test_starter_publishes_but_does_not_embed(self):
        """Starter is a paid tier: it ships the Notion exporter, so it publishes.

        The embeddings plugin and the feedback loop are Pro and above, so
        Starter must not unlock them.
        """
        status = lic.evaluate({"tier": "starter", "exp": self.NOW + 1000}, now=self.NOW)
        self.assertTrue(status.licensed)
        self.assertTrue(status.allows("notion_publish"))
        self.assertFalse(status.allows("embed"))
        self.assertFalse(status.allows("feedback"))
        self.assertIn("starter", status.message_for("embed"))

    def test_unlicensed_message_is_honest(self):
        status = lic.evaluate(None, now=self.NOW)
        self.assertFalse(status.allows("embed"))
        self.assertIn("not valid", status.message)


class ManagerTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp, ignore_errors=True))

    def real_key(self, **claims):
        return token({"tier": "pro", "exp": int(time.time()) + 86_400, **claims})

    def manager(self, key="", server="", now=None):
        return lic.LicenseManager(
            PK, key=key, install_id="i-1",
            state_path=f"{self.tmp}/license.json", server=server,
            now=(lambda: now if now is not None else time.time()),
        )

    def test_no_key_is_unlicensed_and_quiet(self):
        status = self.manager().status()
        self.assertEqual(status.state, lic.UNLICENSED)
        self.assertEqual(self.manager().phone_home(), status)

    def test_bad_key_is_invalid(self):
        status = self.manager(key="v2.garbage.AAAA").status()  # noqa: pointless but explicit
        self.assertEqual(status.state, lic.INVALID)
        self.assertFalse(status.allows("embed"))

    def test_valid_key_licenses_premium_features(self):
        status = self.manager(key=self.real_key()).status()
        self.assertEqual(status.state, lic.VALID)
        self.assertTrue(status.allows("notion_publish"))

    def test_phone_home_survives_network_failure(self):
        manager = lic.LicenseManager(
            PK, key=self.real_key(), install_id="i-1",
            state_path=f"{self.tmp}/license.json", server="http://127.0.0.1:1",
        )
        before = manager.status()
        after = manager.phone_home(timeout=0.2)  # nothing listening
        self.assertEqual(before.state, lic.VALID)
        self.assertEqual(after.state, lic.VALID, "offline must keep the last known state")
        self.assertTrue(after.allows("embed"))

    def test_revocation_is_remembered_across_restarts(self):
        """An offline install must still honour a revoke it already learned."""
        key = self.real_key()
        lic.LicenseManager(PK, key=key, state_path=f"{self.tmp}/license.json")._save_cache(
            {"revoked": True, "revoked_at": 1})
        status = lic.LicenseManager(
            PK, key=key, install_id="i-1", state_path=f"{self.tmp}/license.json",
        ).status()
        self.assertEqual(status.state, lic.REVOKED)
        self.assertFalse(status.allows("notion_publish"))


if __name__ == "__main__":
    unittest.main()


class PremiumGateTest(unittest.TestCase):
    """The 402 contract the premium routes will use, without mounting the app.

    create_webui_app is not exercised here on purpose: building a TestClient
    leaves an event loop open and makes the later asyncio tests order-dependent.
    """

    def manager(self, flavor):
        if flavor == "unlicensed":
            return lic.LicenseManager(b"")
        return lic.LicenseManager(
            PK, key=token({"tier": flavor, "exp": int(time.time()) + 3600}))

    def test_unlicensed_cannot_publish(self):
        status = self.manager("unlicensed").status()
        self.assertEqual(status.state, lic.UNLICENSED)
        self.assertFalse(status.allows("notion_publish"))
        self.assertIn("paid tier", status.message)

    def test_paid_tier_allows_premium(self):
        status = self.manager("pro").status()
        self.assertTrue(status.allows("notion_publish"))
        self.assertTrue(status.allows("embed"))

    def test_free_tier_allows_dashboard_only(self):
        status = self.manager("free").status()
        self.assertTrue(status.allows("dashboard"))
        self.assertFalse(status.allows("embed"))

    def test_gate_body_is_the_402_it_promises(self):
        """The guard a premium route uses: 402 plus an actionable message."""
        from fastapi import HTTPException

        status = self.manager("unlicensed").status()

        def gate(feature):
            if not status.allows(feature):
                raise HTTPException(status_code=402, detail=status.message)

        with self.assertRaises(HTTPException) as caught:
            gate("notion_publish")
        self.assertEqual(caught.exception.status_code, 402)
        self.assertIn("paid tier", caught.exception.detail)
        gate("dashboard")  # free tier must not raise
