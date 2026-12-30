# SPDX-License-Identifier: MPL-2.0
import json
import os
import struct
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import service


ROOT = Path(__file__).resolve().parents[1]
TEST_API_KEY = "real-render-test-secret"


class RealMapRenderTests(unittest.TestCase):
    def setUp(self):
        self.original_cache_dir = service.CACHE_DIR
        service.CACHE_DIR = ROOT / "data"
        self.addCleanup(setattr, service, "CACHE_DIR", self.original_cache_dir)

        self.environment = patch.dict(
            os.environ, {service.API_KEY_ENV: TEST_API_KEY}
        )
        self.environment.start()
        self.addCleanup(self.environment.stop)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), service.MapRequestHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)
        self.base_url = "http://127.0.0.1:%s" % self.server.server_address[1]

    def _stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def test_sample_stories_render_through_real_http_endpoint(self):
        stories = json.loads(
            (ROOT / "sample_stories.json").read_text(encoding="utf-8")
        )
        payload = {
            "locations": [
                {
                    "number": story["number"],
                    "place": story["place"],
                    "country": story["country"],
                    "lat": story["lat"],
                    "lon": story["lon"],
                }
                for story in stories
            ]
        }
        request = urllib.request.Request(
            self.base_url + "/map",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "X-DualRadar-Map-Key": TEST_API_KEY,
            },
            method="POST",
        )

        with urllib.request.urlopen(request, timeout=30) as response:
            png = response.read()
            self.assertEqual(response.status, 200)
            self.assertTrue(
                response.headers.get("Content-Type", "").startswith("image/png")
            )
            self.assertEqual(
                response.headers.get("X-DualRadar-Map-Locations"), str(len(stories))
            )

        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
        width, height = struct.unpack(">II", png[16:24])
        self.assertEqual((width, height), (1280, 720))
        self.assertGreater(len(png), 1000)


if __name__ == "__main__":
    unittest.main(verbosity=2)
