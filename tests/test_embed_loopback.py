"""KAN-301: /api/embed is a local CPU service behind the tunnel, not a public API."""

import inspect
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon import api  # noqa: E402


def request_from(host):
    return SimpleNamespace(client=SimpleNamespace(host=host) if host is not None else None,
                           headers={})


class EmbedLoopbackTest(unittest.TestCase):
    def test_loopback_peers_are_allowed(self):
        for host in ("127.0.0.1", "::1", "localhost", "::ffff:127.0.0.1"):
            self.assertIsNone(api.require_loopback(request_from(host)), host)

    def test_non_loopback_and_missing_peer_are_refused(self):
        for host in ("10.0.0.4", "203.0.113.9", "fno.example", None):
            with self.subTest(host=host), self.assertRaises(HTTPException) as caught:
                api.require_loopback(request_from(host))
            self.assertEqual(caught.exception.status_code, 403)

    def test_forwarded_headers_cannot_spoof_loopback(self):
        request = request_from("203.0.113.9")
        request.headers = {"X-Forwarded-For": "127.0.0.1"}
        with self.assertRaises(HTTPException):
            api.require_loopback(request)

    def test_route_keeps_both_gates(self):
        source = inspect.getsource(api.create_webui_app)
        self.assertIn('@app.post("/api/embed"', source)
        self.assertIn('premium_gate("embed")', source)
        self.assertIn("Depends(require_loopback)", source)


if __name__ == "__main__":
    unittest.main()
