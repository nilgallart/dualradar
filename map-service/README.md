# DualRadar Map Service

A small Python HTTP service that renders the numbered world map embedded in DualRadar's bilingual news digest.
It wraps the map renderer (`generate_map.py`) and returns a PNG directly to Google Apps Script. Generated map images are temporary: they are read into memory and returned in the HTTP response; the service does not persist newsletter PNGs to Cloud Storage or Drive.

## Architecture

```text
Google Apps Script (Mapa.gs)
       | POST /map
       | X-DualRadar-Map-Key
       | JSON { "locations": [...] }
       v
Cloud Run (service.py)
       | validates key, body size and locations
       v
generate_map.py + Natural Earth boundaries
       |
       v
HTTP 200: image/png
       |
       v
Google Apps Script embeds the PNG in the email
```

## Files

- `service.py`: standard-library HTTP server with `/healthz` and authenticated `/map` endpoints.
- `generate_map.py`: map renderer. Supports multiple distinct locations sharing the same visible story number and computes non-overlapping marker offsets.
- `requirements.txt`: pinned Python dependencies.
- `Dockerfile`: container definition; bundles the Natural Earth dataset at build time.
- `sample_stories.json`: fictional example locations (not real news).
- `tests/`: endpoint, authentication, validation and rendering tests.
- `data/`: Natural Earth Admin-0 boundary dataset, version 5.1.1.
- `assets/dualradar_world_map_example.png`: rendered example.

## API contract

### `GET /healthz`

Returns `200 application/json` with a basic health status. This endpoint does not expose configuration or secrets.

### `POST /map`

Required header:

```text
X-DualRadar-Map-Key: <shared secret>
```

Request body:

```json
{
  "locations": [
    {
      "number": 1,
      "place": "Washington, D.C.",
      "country": "United States",
      "lat": 38.9072,
      "lon": -77.0369
    }
  ]
}
```

Each location requires `number`, `place`, `country`, `lat` and `lon`. `label_offset: [x, y]` is optional. A story may have more than one distinct location; those points share the same visible number. Duplicate geographic locations for the same story are rejected.

The service accepts at most 15 locations and a request body of at most 128 KiB. A successful response is `200 image/png`. Invalid input returns a JSON `400`; a missing or incorrect key returns `401`; an unexpected rendering error returns `500` without returning an internal traceback to the caller.

This contract matches the current Apps Script `Mapa.gs`: it sends the same header and JSON structure, and checks for `200` plus an `image/png` content type.

## Run locally

Python 3.11 is recommended.

```bash
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\\Scripts\\activate
python -m pip install -r requirements.txt
export DUALRADAR_MAP_API_KEY='replace-with-a-local-test-secret'
export DUALRADAR_MAP_CACHE_DIR="$PWD/data"
python service.py
```

Health check:

```bash
curl http://localhost:8080/healthz
```

Render a map:

```bash
curl -X POST http://localhost:8080/map \
  -H 'Content-Type: application/json' \
  -H 'X-DualRadar-Map-Key: replace-with-a-local-test-secret' \
  --data-binary @sample_request.json \
  --output dualradar_world_map.png
```

The repository's `sample_stories.json` is an array for the standalone CLI. For the HTTP endpoint, wrap its locations in an object with a `locations` property as shown above.

Standalone rendering:

```bash
python generate_map.py --input sample_stories.json --output assets/dualradar_world_map_example.png --cache-dir data
```

## Tests

Run the test suite from this directory:

```bash
python -m unittest discover -s tests -v
```

The endpoint unit tests use a local server and a stubbed renderer; a separate integration test sends the sample payload through the local HTTP endpoint and the real renderer against the bundled boundary dataset. No Cloud Run deployment or production API key is needed.

## Deploy to Cloud Run

The current deployment uses a shared secret header because Apps Script calls the service over HTTPS. Keep the service's API key in Secret Manager and grant the Cloud Run service identity permission to access that secret. Never put the key in this repository.

Example deployment (review region, service name and resource settings against the existing service before applying):

```bash
gcloud run deploy dualradar-python-map \
  --source . \
  --region europe-west1 \
  --memory 2Gi \
  --cpu 2 \
  --timeout 180 \
  --concurrency 1 \
  --max-instances 1 \
  --min-instances 0 \
  --allow-unauthenticated \
  --update-secrets=DUALRADAR_MAP_API_KEY=dualradar-map-api-key:latest
```

`--allow-unauthenticated` makes the service URL reachable by Apps Script; it does **not** bypass the application-level key check on `/map`. `/healthz` is intentionally public and returns only a simple health response. Use a long random secret, keep it out of logs and source code, and rotate it if it is ever exposed. `--update-secrets` is used to add/update the secret mapping without clearing other secret mappings on an existing service.

The example resource limits (`min instances = 0`, `max instances = 1`, concurrency `1`) are cost-control settings, not universal performance recommendations. Preserve the values of the existing live service unless you have a reason to change them.

After deployment, set these Apps Script Script Properties:

- `DUALRADAR_MAP_SERVICE_URL`: HTTPS Cloud Run URL ending in `/map`.
- `DUALRADAR_MAP_API_KEY`: the same shared key stored in Secret Manager.
- `DUALRADAR_MAP_ENABLED`: `true` to enable map generation.

Keep `DUALRADAR_MAP_ENABLED` false or unset until the service has passed a manual `/map` test. The Apps Script source is configured to skip map-related calls unless explicitly enabled.

## Operational notes

- `PORT` defaults to `8080`, as required by the Cloud Run container contract.
- The Natural Earth dataset is bundled in the image; generated PNGs are written to a temporary directory and removed after the response is read.
- The service limits each request to 15 locations and 128 KiB.
- Cloud Run is publicly reachable at the network layer in this setup; `/map` is protected by the shared key. Treat that key as a secret and monitor request logs and usage.
- No project ID, service URL, API key or personal recipient address is stored in this source package.
