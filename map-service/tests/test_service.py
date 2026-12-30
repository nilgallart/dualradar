# SPDX-License-Identifier: MPL-2.0
import base64
import json
import os
import threading
import urllib.error
import urllib.request
import unittest
from pathlib import Path
from http.server import ThreadingHTTPServer
from unittest.mock import patch

import service  # noqa: E402
from generate_map import choose_pin_offsets, validate_stories  # noqa: E402


PNG_FIXTURE = (
    base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/"
        "c8sAAAAASUVORK5CYII="
    )
    + (b"\x00" * 1200)
)


class MapValidationTests(unittest.TestCase):
    def test_same_news_number_can_have_multiple_locations(self):
        points = [
            {"number": 2, "place": "Kyiv", "country": "Ukraine", "lat": 50.45, "lon": 30.52},
            {"number": 2, "place": "Odesa", "country": "Ukraine", "lat": 46.48, "lon": 30.72},
        ]
        validated = validate_stories(points)
        self.assertEqual([p["number"] for p in validated], [2, 2])

    def test_duplicate_same_location_is_rejected(self):
        point = {"number": 1, "place": "Paris", "country": "France", "lat": 48.8566, "lon": 2.3522}
        with self.assertRaises(ValueError):
            validate_stories([point, dict(point)])

    def test_invalid_coordinates_are_rejected(self):
        point = {"number": 1, "place": "Paris", "country": "France", "lat": 120, "lon": 2.3522}
        with self.assertRaises(ValueError):
            validate_stories([point])

    def test_dense_marker_offsets_do_not_overlap(self):
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import math

        fig = plt.figure(figsize=(8, 4.5), dpi=100)
        ax = fig.add_axes([0.02, 0.02, 0.96, 0.96])
        ax.set_xlim(-10, 10)
        ax.set_ylim(-5, 5)
        locations = [(0.0, 0.0)] * 12
        offsets = choose_pin_offsets(locations, [None] * len(locations), ax)
        fig.canvas.draw()
        scale = fig.dpi / 72.0
        origin = ax.transData.transform((0.0, 0.0))
        centers = [(origin[0] + x * scale, origin[1] + y * scale) for x, y in offsets]
        distances = [math.hypot(a[0] - b[0], a[1] - b[1])
                     for i, a in enumerate(centers) for b in centers[i + 1:]]
        self.assertGreaterEqual(min(distances), 39.9)
        plt.close(fig)


class MapServiceTests(unittest.TestCase):
    def test_api_key_authentication(self):
        with patch.dict(os.environ, {service.API_KEY_ENV: "unit-test-secret"}):
            self.assertTrue(service.is_authorized("unit-test-secret"))
            self.assertFalse(service.is_authorized("wrong"))
            self.assertFalse(service.is_authorized(""))

    def test_generate_png_accepts_duplicate_news_number(self):
        payload = {
            "locations": [
                {"number": 1, "place": "Kyiv", "country": "Ukraine", "lat": 50.45, "lon": 30.52},
                {"number": 1, "place": "Odesa", "country": "Ukraine", "lat": 46.48, "lon": 30.72},
            ]
        }

        def fake_make_map(stories, output_path, cache_dir):
            Path(output_path).write_bytes(PNG_FIXTURE)

        with patch.object(service, "make_map", side_effect=fake_make_map):
            result = service.generate_png(payload)

        self.assertEqual(result, PNG_FIXTURE)
        self.assertTrue(result.startswith(b"\x89PNG\r\n\x1a\n"))

    def test_empty_and_too_many_locations_are_rejected(self):
        with self.assertRaises(ValueError):
            service.generate_png({"locations": []})
        points = [
            {"number": i + 1, "place": "City", "country": "Country", "lat": 0, "lon": i}
            for i in range(16)
        ]
        with self.assertRaises(ValueError):
            service.generate_png({"locations": points})


class HttpEndpointTests(unittest.TestCase):
    def setUp(self):
        self.environment = patch.dict(
            os.environ, {service.API_KEY_ENV: "unit-test-secret"}
        )
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), service.MapRequestHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = "http://127.0.0.1:%s" % self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def test_health_endpoint_over_http(self):
        with urllib.request.urlopen(self.base_url + "/healthz", timeout=5) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(json.loads(response.read().decode("utf-8"))["status"], "ok")

    def test_map_endpoint_returns_inline_png(self):
        payload = {
            "locations": [
                {"number": 3, "place": "Paris", "country": "France", "lat": 48.8566, "lon": 2.3522}
            ]
        }
        def fake_make_map(stories, output_path, cache_dir):
            Path(output_path).write_bytes(PNG_FIXTURE)

        request = urllib.request.Request(
            self.base_url + "/map",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-DualRadar-Map-Key": "unit-test-secret"},
            method="POST",
        )
        with patch.object(service, "make_map", side_effect=fake_make_map):
            with urllib.request.urlopen(request, timeout=5) as response:
                body = response.read()
                self.assertEqual(response.status, 200)
                self.assertTrue(response.headers.get("Content-Type", "").startswith("image/png"))
                self.assertEqual(response.headers.get("X-DualRadar-Map-Locations"), "1")
                self.assertEqual(body, PNG_FIXTURE)


    def test_map_endpoint_rejects_malformed_json(self):
        request = urllib.request.Request(
            self.base_url + "/map",
            data=b"{not-json",
            headers={"Content-Type": "application/json", "X-DualRadar-Map-Key": "unit-test-secret"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(ctx.exception.code, 400)
        response_body = json.loads(ctx.exception.read().decode("utf-8"))
        self.assertTrue(response_body.get("error"))

    def test_map_endpoint_rejects_oversized_request_body(self):
        request = urllib.request.Request(
            self.base_url + "/map",
            data=b" " * (service.MAX_BODY_BYTES + 1),
            headers={"Content-Type": "application/json", "X-DualRadar-Map-Key": "unit-test-secret"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(ctx.exception.code, 413)

    def test_map_endpoint_does_not_return_internal_exception_details(self):
        payload = {
            "locations": [
                {"number": 1, "place": "Paris", "country": "France", "lat": 48.8566, "lon": 2.3522}
            ]
        }
        request = urllib.request.Request(
            self.base_url + "/map",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-DualRadar-Map-Key": "unit-test-secret"},
            method="POST",
        )
        with patch.object(
            service, "make_map", side_effect=RuntimeError("private internal detail")
        ):
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(request, timeout=5)
        self.assertEqual(ctx.exception.code, 500)
        response_body = ctx.exception.read().decode("utf-8")
        self.assertIn("RuntimeError", response_body)
        self.assertNotIn("private internal detail", response_body)

    def test_map_endpoint_rejects_missing_secret(self):
        request = urllib.request.Request(
            self.base_url + "/map",
            data=b'{"locations": []}',
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(request, timeout=5)
        self.assertEqual(ctx.exception.code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
