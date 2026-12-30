# SPDX-License-Identifier: MPL-2.0
#!/usr/bin/env python3
"""Small standard-library HTTP wrapper for the original DualRadar map generator."""

from __future__ import annotations

import hmac
import json
import logging
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from generate_map import make_map, validate_stories

MAX_BODY_BYTES = 128 * 1024
MAX_LOCATIONS = 15
CACHE_DIR = Path(os.environ.get("DUALRADAR_MAP_CACHE_DIR", "/tmp/dualradar_natural_earth"))
API_KEY_ENV = "DUALRADAR_MAP_API_KEY"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("dualradar-map")


def is_authorized(supplied_key: str) -> bool:
    configured_key = os.environ.get(API_KEY_ENV, "")
    return bool(configured_key and supplied_key and hmac.compare_digest(configured_key, supplied_key))


def generate_png(payload: dict[str, Any]) -> bytes:
    """Validate request locations and render them with the original map code."""
    locations = payload.get("locations")
    if not isinstance(locations, list) or not locations:
        raise ValueError("locations must be a non-empty array")
    if len(locations) > MAX_LOCATIONS:
        raise ValueError(f"at most {MAX_LOCATIONS} locations are accepted")

    stories = []
    for index, item in enumerate(locations, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"locations[{index - 1}] must be an object")
        story = {
            "number": item.get("number"),
            "place": item.get("place"),
            "country": item.get("country"),
            "lat": item.get("lat"),
            "lon": item.get("lon"),
        }
        if "label_offset" in item:
            story["label_offset"] = item["label_offset"]
        stories.append(story)

    validated = validate_stories(stories)
    with tempfile.TemporaryDirectory(prefix="dualradar-map-") as temp_dir:
        output_path = Path(temp_dir) / "dualradar_world_map.png"
        make_map(validated, output_path, CACHE_DIR)
        png_bytes = output_path.read_bytes()

    if len(png_bytes) < 1000 or not png_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError("The map generator did not produce a valid PNG image.")
    return png_bytes


class MapRequestHandler(BaseHTTPRequestHandler):
    server_version = "DualRadarPythonMap/1.0"

    def _send_json(self, status: int, data: dict[str, str]) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler contract
        if self.path == "/healthz":
            self._send_json(200, {"status": "ok", "service": "dualradar-python-map"})
        else:
            self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler contract
        if self.path != "/map":
            self._send_json(404, {"error": "not found"})
            return

        supplied_key = self.headers.get("X-DualRadar-Map-Key", "")
        if not is_authorized(supplied_key):
            self._send_json(401, {"error": "unauthorized"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "invalid content length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(413 if length > MAX_BODY_BYTES else 400, {"error": "invalid request size"})
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("request body must be a JSON object")
            raw_locations = payload.get("locations")
            location_count = len(raw_locations) if isinstance(raw_locations, list) else 0
            png_bytes = generate_png(payload)
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
            self._send_json(400, {"error": str(exc)[:250]})
            return
        except Exception as exc:  # Controlled failure; the digest can continue without the map.
            logger.exception("DualRadar map generation failed")
            self._send_json(500, {"error": f"map generation failed: {type(exc).__name__}"})
            return

        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", str(len(png_bytes)))
        self.send_header("Content-Disposition", 'inline; filename="dualradar_world_map.png"')
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-DualRadar-Map-Locations", str(location_count))
        self.end_headers()
        self.wfile.write(png_bytes)

    def log_message(self, format_string: str, *args: Any) -> None:
        logger.info("%s - %s", self.address_string(), format_string % args)


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), MapRequestHandler)
    server.daemon_threads = True
    logger.info("DualRadar Python map service listening on port %s", port)
    server.serve_forever()


if __name__ == "__main__":
    main()
