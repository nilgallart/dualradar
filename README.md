# DualRadar — Understand your World.

DualRadar is an automated bilingual news-intelligence newsletter. It collects stories from a curated set of RSS feeds, filters and selects relevant articles, uses Gemini to prepare English and Catalan editorial content, creates a numbered world map of the selected stories, and delivers the digest by email. It also records source and edition analytics in Google Sheets.

> The screenshots below are examples of the product interface. Their headlines and metrics are time-specific snapshots, not static demo data.

## Product preview

### Newsletter overview

![DualRadar newsletter overview](assets/screenshots/newsletter-overview.png)

### Lead story

![DualRadar lead story](assets/screenshots/newsletter-lead-story.png)

### Historical source analytics

![DualRadar source summary](assets/screenshots/source-summary.png)

### Generated world map

![DualRadar world map example](map-service/assets/dualradar_world_map_example.png)

## How it works

```text
Curated RSS feeds
       |
       v
Collection, filtering and deduplication
       |
       v
Gemini editorial generation (English + Catalan)
       |                         \
       v                          v
Keywords and lead stories     Geographic assignment
       |                          |
       |                     Google Maps geocoding
       |                          |
       |                     Cloud Run map service
       |                          |
       +------------+-------------+
                    |
                    v
             HTML email template
                    |
                    v
                Gmail delivery
                    |
                    v
      Google Sheets analytics and history
```

## Repository structure

```text
DualRadar/
├── .github/
│   ├── workflows/ci.yml   # Local regression suites on push/PR
│   └── dependabot.yml     # Weekly dependency update checks
├── apps-script/
│   ├── appsscript.json      # Apps Script manifest (V8, Asia/Shanghai)
│   ├── src/                 # Public modular Google Apps Script code
│   ├── tests/               # Syntax, redaction, prompt-boundary and statistics regressions
│   ├── PRIVATE_PROMPTS.md   # Owner-only prompt module setup (no prompt text)
│   └── README.md
├── map-service/             # Cloud Run HTTP service + canonical map renderer
│   ├── service.py
│   ├── generate_map.py
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── data/                 # Natural Earth 5.1.1 boundary dataset
│   └── tests/
├── assets/screenshots/      # Product screenshots
├── docs/                    # Architecture, setup, security and testing notes
├── CONTRIBUTING.md
├── SECURITY.md
├── LICENSE                 # MPL-2.0 for public source files
├── README.md
├── CHANGELOG.md
├── .gitattributes
└── .gitignore
```

## Main components

### Google Apps Script

The Apps Script project is split into modules for orchestration, RSS collection, Gemini integration, keywords, email templates, maps, historical pills, delivery, statistics, history, checkpoints, retries and error handling. Apps Script files share one global namespace; import the public `.gs` modules into the same Apps Script project. The proprietary Gemini prompt templates are intentionally maintained in a separate private `PromptsPrivats.gs` file and are not included in this repository.

The real recipient list is intentionally excluded. Copy `apps-script/src/Destinataris.example.gs.txt` to `Destinataris.gs` inside your Apps Script project and configure your own addresses. Do not commit that private file.

### Map service

`map-service/` contains the HTTP service called by `Mapa.gs` and the canonical Python map renderer. The service accepts `POST /map`, validates the `X-DualRadar-Map-Key` header and returns a PNG directly. The generated image is temporary; it is not persisted to Google Cloud Storage or Drive.

The current Apps Script and service agree on the request schema, the `/map` endpoint, the authentication header, PNG response type, and a maximum of 15 locations. Multiple locations belonging to the same story share the same visible story number.

## Setup overview

This repository is source code, not a preconfigured deployment. You need your own Google and Gemini configuration.

1. Create an Apps Script project using `apps-script/appsscript.json` as its manifest, then import the public `.gs` files from `apps-script/src/` into that same project. The manifest preserves the current project settings: `Asia/Shanghai`, V8 runtime and Stackdriver exception logging.
2. Create your own `Destinataris.gs` from the example file.
3. Obtain the owner-only prompt companion, create `PromptsPrivats.gs` in the Apps Script editor, and paste its contents. Follow `apps-script/PRIVATE_PROMPTS.md`. Without this private module, the full Gemini workflow cannot run.
4. Configure Script Properties directly in Apps Script. At minimum, configure `GEMINI_API_KEY`; configure `DUALRADAR_STATS_SPREADSHEET_ID` if you want to use an existing spreadsheet. To enable maps, also configure `DUALRADAR_MAP_ENABLED=true`, `DUALRADAR_MAP_SERVICE_URL` ending in `/map`, and `DUALRADAR_MAP_API_KEY`.
5. Deploy `map-service/` to your own Cloud Run service and store the map key in Secret Manager.
6. Test with a separate Apps Script project, a separate spreadsheet and your own email address before enabling production delivery.

Detailed instructions are in `apps-script/README.md`, `map-service/README.md` and `docs/`. Current verification and release blockers are listed in `docs/release-readiness.md`.

## Tests

Apps Script tests (all source syntax, error redaction and statistics regressions):

```bash
cd apps-script
npm test
cd ..
```

Map service tests:

```bash
cd map-service
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

The Apps Script tests mock Google services. The map-service tests use a local HTTP server, with both stubbed renderer tests and a real render using bundled Natural Earth data. They do not replace a live end-to-end test with your own Google account, Gemini key or Cloud Run deployment.

## Security

Never commit API keys, Secret Manager values, recipient addresses, service-account credentials, private spreadsheet IDs or local environment files. The `.gitignore` excludes the private Apps Script recipient file and the private prompt module. Review the full Git history before making the repository public. Never commit `PromptsPrivats.gs`; prompt edits should be made in the private Apps Script file without changing GitHub.

The map endpoint is publicly reachable at the Cloud Run network layer in this architecture so Apps Script can call it, but `/map` requires a shared secret header. `/healthz` exposes only a basic health status. Keep the key in Secret Manager and Apps Script Script Properties, not in source code.

## Current status and limitations

- The local Apps Script test suite and map-service test suite passed during the 30 December 2026 repository review. See `docs/testing.md` and `docs/release-readiness.md` for exact scope and limitations.
- A GitHub Actions workflow is included for Node.js 22 and Python 3.11. It will run after the repository is pushed to GitHub; it has not been executed by GitHub yet.
- Docker build, Cloud Run deployment and live Google-service integration have not been verified in this package review.
- Test the full newsletter in an isolated Apps Script project and controlled recipient mailbox before production use.
- The public repository is licensed under MPL-2.0. The separate private prompt module is excluded from the repository and not covered by that licence notice. See `apps-script/PRIVATE_PROMPTS.md` and `docs/release-readiness.md` before distributing a complete combined project.

## License

The public software source files are licensed under the Mozilla Public License 2.0 (`MPL-2.0`); see [`LICENSE`](LICENSE). The private prompt companion is not included and is kept under separate proprietary terms. MPL allows copying and commercial reuse subject to its conditions; distributed modifications to MPL-covered files must remain under MPL. Separate files containing no MPL-covered code may use different terms. The Natural Earth boundary dataset is public domain; see `map-service/DATA_SOURCE.md`.
