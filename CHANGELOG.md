# Changelog

## GitHub readiness review — 2026-12-30

- Added GitHub Actions CI for the full Apps Script and Python map-service test suites; it uses Node.js 22 and Python 3.11 and does not require production secrets.
- Added weekly Dependabot checks for Python and GitHub Actions dependencies.
- Added combined Apps Script syntax and secret-redaction regression tests, including recipient-address masking in Gmail send and Sent-folder error logs, plus Python HTTP tests for malformed/oversized requests and safe handling of renderer exceptions.
- Added a real local HTTP-to-renderer integration test using the bundled sample locations and Natural Earth dataset.
- Isolated test-only API-key environment settings so tests no longer overwrite a developer's process environment.
- Added contribution and security-reporting guidance, normalized text-file line endings, and extended local build/tool cache ignores.
- Rewrote release/testing/security records to distinguish verified local behavior from GitHub, Docker, Cloud Run and live Google checks that were not performed.
- Preserved production workflow decisions and original prompt wording, RSS behavior, email output, statistics/history/retry semantics, map API contract, direct dependency pins and the supplied `appsscript.json` manifest. The initial review changed only exception logging to consistently redact API keys and email addresses; send/retry decisions were unchanged.
- At the end of the initial review the project had no root licence. The subsequent follow-up initially considered AGPL, then selected MPL-2.0 because its file-level copyleft better accommodates a separate private prompt file in a larger application.

## GitHub staging version

- Consolidated the modular Apps Script source, its local statistics tests, and the Python Cloud Run map service into one repository layout.
- Selected the Cloud Run `generate_map.py` as the canonical renderer because it supports multiple distinct locations sharing a story number and avoids label collisions.
- Included the Natural Earth 1:110m Admin-0 Countries 5.1.1 dataset and a map preview.
- Added user-provided newsletter and analytics screenshots.
- Excluded the real recipient configuration and all production credentials.

## Apps Script refactor and statistics update

- Split the original Apps Script into modules while retaining shared global scope.
- Consolidated legacy daily statistics markers into one fixed Script Property containing completed-edition intervals.
- Replaced the per-edition Source Summary visible table with a lifetime publisher roll-up.
- Moved historical dashboard series and source ledger data to hidden columns to preserve history and charts.
- Kept three visible spreadsheet tabs: Dashboard, Selected Stories and Source Summary.

## Map service

- Added the HTTP service called by Apps Script at `POST /map`.
- Added shared-key authentication, request-size and location-count limits, input validation and in-memory PNG response handling.


## Private prompt and licensing follow-up — 2026-12-30

- Extracted all five prompt/instruction builders (main editorial, bilingual repair, keywords, map geography and historical-feature controls) into the separate owner-only `DualRadar_Private_Prompts.gs` companion file. The exact template text was compared against the original source and preserved byte-for-byte.
- Replaced prompt literals in the public Apps Script modules with calls to stable private function contracts. Editorial input shaping, payload configuration, Gemini model fallback, retry logic and output validation are unchanged.
- Added `apps-script/PRIVATE_PROMPTS.md`, updated setup/security documentation, and added a GitHub boundary regression test. The private companion is excluded from the public ZIP, ignored by Git, and excluded from clasp pushes through `apps-script/.claspignore`.
- Added the Mozilla Public License 2.0 (MPL-2.0) for public software source files using the canonical licence text. Added SPDX identifiers to public Apps Script and Python source/test files. Documented that MPL is file-level copyleft, not an anti-copy licence, and that the separate prompt companion is excluded from the public release.
- Kept the supplied Apps Script manifest unchanged.
