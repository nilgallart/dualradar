# Contributing

Thanks for considering a contribution to DualRadar. Keep changes small and preserve the live workflow unless a change is explicitly intended and reviewed.

## Before opening a pull request

1. Describe the user-visible or operational reason for the change.
2. Do not commit API keys, Script Properties, recipient lists, spreadsheet IDs, `.clasp.json`, Cloud credentials or local `.env` files.
3. Avoid changing editorial prompts, RSS selection/deduplication, email markup, checkpoint/retry behavior, edition numbering, history migration, statistics semantics or the map API contract unless the change explicitly targets that behavior.
4. Add or update regression tests for behavior changes.
5. Run the local test commands below and include the results in the pull request.

## Local checks

Apps Script modules and regression tests:

```bash
cd apps-script
npm test
```

Map service (Python 3.11 or newer):

```bash
cd map-service
python -m pip install -r requirements.txt
python -m unittest discover -s tests -v
```

The tests use mocks or local fixtures; they do not send emails or access live Google/Cloud Run services. Never run an unreviewed change against the production Apps Script project.

## Apps Script structure

All `.gs` files in `apps-script/src/` share one Apps Script global namespace. Keep top-level names unique and do not import the original monolithic script alongside these modules. `appsscript.json` is supplied from the working project and should not be changed casually.
