# Verification and test coverage

## Apps Script tests

Run from `apps-script/`:

```bash
npm test
```

The command runs five Node.js test files:

- `syntax.test.js` parses all `.gs` files together, reflecting Apps Script's shared global scope.
- `errors-redaction.test.js` checks query/API-key/email redaction, preservation of retry metadata, and masking of recipient addresses in Gmail send-failure and Sent-folder lookup logs.
- `stats-global-summary.test.js`, `stats-marker-migration.test.js` and `stats-sheet-migration.test.js` cover publisher aggregation, latest-edition values, idempotency, marker migration, history preservation, the three-tab workbook layout and dashboard charts.

The Apps Script tests use Node's VM and mocked Apps Script services. They do not execute Gmail, Gemini, Maps or Sheets against a live Google account, and a Node syntax pass does not prove that Google's runtime quotas or service permissions are correct.

## Map-service tests

Run from `map-service/` using Python 3.11 or newer:

```bash
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

The test suite covers `/healthz`, `/map` authentication, successful PNG responses, malformed JSON, oversized request bodies, safe error responses, empty/oversized location lists, coordinate validation, duplicate locations, repeated story numbers, marker placement and a real HTTP request that renders the bundled sample data with the actual map renderer.

The real-render integration test uses the bundled Natural Earth data. It does not call Cloud Run or external Google services.

## Continuous integration

`.github/workflows/ci.yml` runs both local suites on pushes, pull requests and manual dispatch. The workflow uses Node.js 22 and Python 3.11. `.github/dependabot.yml` checks Python and GitHub Actions dependencies weekly; version-update pull requests still require review and passing CI.

## Limits of local verification

The repository review environment used Node.js 22.16.0 and Python 3.13.5. The map tests passed there, but the configured Python 3.11 CI job has not yet run on GitHub. Docker was not available in the review environment, so the Docker image build was not run. No Cloud Run deployment or live Apps Script/Gmail/Gemini/Maps/Sheets transaction was performed.


The Apps Script suite also checks that the proprietary prompt text is absent from public modules, all five private prompt function contracts are wired, and `PromptsPrivats.gs` is excluded by `.gitignore`. The private companion is intentionally not required by public CI and must be installed separately in the owner’s Apps Script project.
