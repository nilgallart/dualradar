# DualRadar Google Apps Script

The `appsscript.json` manifest preserves the current live-project settings: `Asia/Shanghai` time zone, V8 runtime, empty advanced-service dependencies and Stackdriver exception logging. Keep this manifest with the Apps Script project; do not add a project-specific `.clasp.json` to the public repository.

Import all public `.gs` files from `src/` into a single Apps Script project. They share one global namespace. Do not import the original monolithic script alongside these files. The private prompt module is intentionally not included in the public repository; install it separately as described in [`PRIVATE_PROMPTS.md`](PRIVATE_PROMPTS.md).

## Recipient configuration

The real recipient list is not included. Copy `src/Destinataris.example.gs.txt` into a new Apps Script file named `Destinataris.gs`, then set your own recipients. The root `.gitignore` excludes this file.

The Gemini prompt templates are held in a separate private `PromptsPrivats.gs` file. Do not commit or upload that file to GitHub. See [`PRIVATE_PROMPTS.md`](PRIVATE_PROMPTS.md).

## Script Properties

Configure keys directly under Apps Script → Project Settings → Script Properties. Never put values in source control.

- `GEMINI_API_KEY`: required for Gemini generation.
- `DUALRADAR_STATS_SPREADSHEET_ID`: optional if using an existing spreadsheet; otherwise the statistics module can create one.
- `DUALRADAR_MAP_ENABLED`: set to `true` only after map service configuration and manual testing.
- `DUALRADAR_MAP_SERVICE_URL`: HTTPS Cloud Run URL ending in `/map`.
- `DUALRADAR_MAP_API_KEY`: shared map-service secret.
- `RESUM_EDICIONS_ENVIADES`: preserve if continuing the existing edition numbering.
- `DUALRADAR_HISTORICAL_FEATURE_HISTORY_V1` and `DUALRADAR_RECENT_NEWS_HISTORY_V1`: preserve if continuing the existing editorial memory.

See `../docs/configuration.md` for migration guidance.

## Google Sheets

The statistics module maintains three visible tabs: `Dashboard`, `Selected Stories` and `Source Summary`. `Source Summary` is a lifetime publisher roll-up; historical per-edition data is retained in hidden ledger columns. See `../docs/statistics-and-sheets.md`.

## Local tests

Run the complete Apps Script test suite from this directory with Node.js 22 or newer:

```bash
npm test
```

This includes a combined syntax check for all `.gs` modules, secret-redaction tests and the statistics regression tests.

These use mocked Apps Script services. They do not execute Gmail, Gemini, Maps or Sheets against a live Google account.
