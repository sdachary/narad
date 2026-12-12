"""The embeddings model download (KAN-279 delivery path).

GitHub serves a release asset as a 302 to a signed asset URL. httpx does not
follow redirects unless it is told to, so the download used to fail on the
302 with "Redirect response '302 Found'" — the model was never downloaded, and
only the owner's image (which has it baked in) worked.

These tests run a real HTTP server that redirects, so the failure cannot come
back unnoticed.
"""

import asyncio
import http.server
import sys
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daemon.plugins import finance_embeddings as fe  # noqa: E402

PAYLOAD = b"not a real model, but a real download"


class _Handler(http.server.BaseHTTPRequestHandler):
    """Serves /model.onnx as a 302 to /asset, and /asset as the bytes."""

    def do_GET(self):
        if self.path == "/redirect/model.onnx":
            self.send_response(302)
            self.send_header("Location", "/asset")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Length", str(len(PAYLOAD)))
        self.end_headers()
        self.wfile.write(PAYLOAD)

    def log_message(self, *args):
        pass


class ModelDownloadTest(unittest.TestCase):
    def setUp(self):
        self.server = http.server.HTTPServer(("127.0.0.1", 0), _Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.original_url = fe.RELEASE_URL
        fe.RELEASE_URL = f"{self.base}/redirect"

    def tearDown(self):
        fe.RELEASE_URL = self.original_url
        self.server.shutdown()
        self.server.server_close()

    def test_a_redirected_asset_is_downloaded(self):
        dest = Path("/tmp/narad-model-download-test.onnx")
        dest.unlink(missing_ok=True)
        try:
            asyncio.run(fe.FinanceEmbeddingsPlugin({}, None)._download_asset("model.onnx", dest))
            self.assertEqual(dest.read_bytes(), PAYLOAD)
        finally:
            dest.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
