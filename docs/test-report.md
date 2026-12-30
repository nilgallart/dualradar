# DualRadar final review — test report

Review date: 30 December 2026.

## Environment

- Node.js 22.16.0
- npm 10.9.2
- Python 3.13.5
- Docker unavailable

## Checks performed

| Command / check | Result |
|---|---|
| `cd apps-script && npm test` | PASS — combined syntax check for all 14 public `.gs` modules, error redaction/Gmail logging regressions, the private-prompt boundary check, and all 16 existing statistics/migration assertions. |
| Private prompt migration equivalence check | PASS — all five prompt/instruction template bodies match their pre-refactor versions byte-for-byte. |
| Private prompt file exclusion | PASS — boundary regression asserts that Git ignores `PromptsPrivats.gs` and clasp excludes it from pushes. |
| MPL source notices | PASS — all public Apps Script, JavaScript test and Python source/test files carry `SPDX-License-Identifier: MPL-2.0`; the private prompt companion is not in the public tree. |
| Private prompt runtime smoke check | PASS — all five builders return strings and interpolate sample input into the expected prompt sections. |
| `node --check` on the separate private `.gs` companion (via stdin) | PASS — private prompt module syntax parses under Node.js V8-compatible syntax. |
| `cd map-service && python -m unittest discover -s tests -v` | PASS — 14/14 tests. Includes stubbed HTTP endpoint tests and a real local HTTP request through the renderer using the bundled Natural Earth dataset. |
| `cd map-service && python -m compileall -q .` | PASS — Python files compile. |
| JSON parse of `appsscript.json` and `package.json` | PASS. |
| YAML parse of GitHub Actions and Dependabot configuration | PASS using PyYAML's base loader. |
| Apps Script/Python map API contract review | PASS — endpoint, auth header, request shape, location limit and PNG response agree. |
| Supplied vs reviewed `appsscript.json` byte comparison | PASS — unchanged. |
| Static source/config publication scan | PASS — no actual API/OAuth credential, private key, hard-coded spreadsheet ID/URL, Cloud Run service URL, real recipient address, or protected prompt wording detected in the public package. Only reserved `example.com` test/example addresses remain. |

The five private prompt templates were moved to the separate owner-only companion file; their wording was byte-compared with the original templates. The real-render integration test returned `200 image/png`, a valid PNG signature and 1280 × 720 dimensions. The Python suite emits a Matplotlib aspect-ratio warning during rendering; it does not fail the test. The simulated renderer-exception test writes an expected traceback to the local test log and verifies that the response body does not reveal the internal exception detail.

## Not run

- Docker image build: Docker is not installed in the review environment.
- Fresh dependency installation from `requirements.txt`: package-index access was unavailable; the tests used the packages already present in the environment.
- `pip-audit` or another dependency vulnerability database scan: not run because package-index access was unavailable.
- GitHub-hosted Actions workflow: syntax/configuration was parsed locally, but the workflow will run only after push/PR.
- Live Cloud Run deployment, Secret Manager access, health check or authenticated map request.
- Live Apps Script execution, Gmail delivery, Gemini generation, Google Maps geocoding or Google Sheets write/migration.
- Git-history secret scan: the supplied ZIP did not contain a `.git` directory/history.

## Interpretation

Local regression and renderer integration tests pass. They do not establish production Google permissions/quotas, Cloud Run deployment health, live email delivery, dependency vulnerability status, or the cleanliness of commits outside the supplied ZIP. See `release-readiness.md` for dependency decisions and manual pre-publication steps.
