# GitHub release-readiness review

Review date: 30 December 2026.

This report records checks performed against the supplied ZIP in a local review environment. It does not claim a live Google or Cloud Run verification. The command-by-command test record is in `docs/test-report.md`.

## Manifest preserved

The supplied `apps-script/appsscript.json` was left unchanged. Its current values are:

- `timeZone`: `Asia/Shanghai`
- `runtimeVersion`: `V8`
- `exceptionLogging`: `STACKDRIVER`
- `dependencies`: `{}`

## Local verification performed

- `cd apps-script && npm test`: passed. This includes a combined parse of all 14 Apps Script modules, error-secret-redaction tests and all three existing statistics regression suites. The statistics suites report 16 existing PASS assertions.
- `cd map-service && python -m unittest discover -s tests -v`: passed, 14 tests. This includes a local HTTP request through the real map renderer and bundled Natural Earth dataset; the response is a valid 1280 × 720 PNG.
- `python -m compileall -q map-service`: passed.
- Static contract review: the Apps Script caller and Python handler agree on `POST /map`, `X-DualRadar-Map-Key`, the `{ "locations": [...] }` request shape, the 15-location limit and `image/png` response.
- Static publication scan: no API-key-like token, OAuth token, private-key block, Google spreadsheet URL/ID, Cloud Run deployment URL, or real recipient address was found in the packaged text/source files. The only email addresses found are reserved `example.com` placeholders in `Destinataris.example.gs.txt` and the error-redaction regression tests.
- Extended Apps Script error sanitization to redact email addresses as well as API keys, and applied it to Gmail send/Sent-folder, editorial-history, checkpoint and main error logs. Retry classification still evaluates the original exception text; regression tests cover the sanitizer and Gmail logging paths.
- Visual review: the three included product screenshots do not visibly show email addresses, recipient lists, credentials, or private deployment URLs.
- The supplied Apps Script manifest is unchanged.
- Runtime visibility note: `apps-script/src/Estadistiques.gs` logs the live spreadsheet URL when statistics are saved or the dashboard is opened. No spreadsheet ID is embedded in the repository, but execution logs visible to project collaborators can contain the active URL; do not publish those logs.

## Not performed / not verifiable from this package

- Docker image build: not run; Docker is unavailable in the review environment.
- Cloud Run build, deployment, Secret Manager access, endpoint health or live `/map` request: not run.
- Live Apps Script execution, Google service permissions/quotas, Gmail delivery, Gemini generation, Maps geocoding or Google Sheets writes: not run.
- Git-history secret scan: the supplied archive contains no `.git` history, so only the final working tree was scanned.
- Vulnerability database audit (for example `pip-audit`): not run. The review environment could not reach package indexes from the shell.
- GitHub Actions execution: workflow syntax was checked locally, but GitHub-hosted CI has not run until the repository is pushed.

## Dependency review

The map service's exact direct pins were retained rather than changed without an installable test environment. As checked against PyPI on the review date, newer releases were available for the following packages:

| Package | Pinned in repository | Newer release observed |
|---|---:|---:|
| [GeoPandas](https://pypi.org/project/geopandas/) | 1.1.2 | 1.2.1 |
| [Matplotlib](https://pypi.org/project/matplotlib/) | 3.10.8 | 3.11.2 |
| [pandas](https://pypi.org/project/pandas/) | 2.2.3 | 3.1.2 |
| [requests](https://pypi.org/project/requests/) | 2.32.5 | 2.34.2 |
| [Shapely](https://pypi.org/project/shapely/) | 2.1.2 | 2.2.0 |

The pandas update crosses a major-version boundary. No dependency was upgraded because this environment could not resolve/download packages and the new set could not be exercised against the renderer. Dependabot is configured to propose updates; review each update and require CI before merging. The requirements file pins direct dependencies, not every transitive dependency.

## Remaining decisions and manual steps before public release

1. The public software source files are licensed under MPL-2.0. Mozilla describes MPL as file-level copyleft: modifications to MPL-covered files distributed to others must remain under MPL, while separate files containing no MPL-covered code may use different terms even when combined into a larger work. The private prompt companion is excluded from this repository and must remain a separate file that does not copy MPL-covered implementation code. MPL does not prevent copying or commercial reuse of public source files. This is an engineering packaging decision, not a legal opinion; obtain jurisdiction-specific advice before commercial distribution of the integrated Apps Script application.
2. Owner confirmed the embedded Google Forms survey URL in `apps-script/src/Plantilla.gs` is approved for publication.
3. Owner approved the three included screenshots for public display. The newsletter screenshots are dated sample editions and may be refreshed later if they are no longer representative.
4. The supplied ZIP contains no `.git` history. Since the plan is to create a new GitHub repository from the reviewed ZIP, it will start with a clean first commit. Do not add an older local `.git` folder; if you instead push an existing repository, scan its complete history and rotate any credentials that were ever committed.
5. Push the repository and verify the new GitHub Actions workflow passes on GitHub-hosted Node 22/Python 3.11 runners.
6. Build the Docker image and exercise `/healthz` and authenticated `/map` against a staging Cloud Run revision before changing production configuration.
7. Test the complete workflow in an isolated Apps Script project, separate spreadsheet and controlled recipient mailbox. Configure real recipients only in a locally ignored `Destinataris.gs` and keep secrets in Script Properties/Secret Manager.
8. Decide whether editor-visible Apps Script logs containing the live spreadsheet URL are acceptable; avoid sharing those logs publicly.
9. Preserve the existing edition-number, editorial-history and spreadsheet settings when migrating a live project; use `docs/configuration.md` and back up the workbook before migration.

## Findings summary

No production Apps Script workflow decisions, prompt wording, RSS configuration, email template, retry/checkpoint flow, historical migration logic, statistics semantics or map API contract were changed. All five prompt/instruction templates were moved byte-for-byte into the separate private companion; public modules now invoke those private functions. The prior log/exception-text sanitization remains in place and does not change retry classification or email delivery. The manifest and direct dependency pins are unchanged.


## Private prompt arrangement

The public ZIP contains no Gemini prompt text. The owner-only companion file `DualRadar_Private_Prompts.gs` is delivered separately and must be installed in the live Apps Script project as `PromptsPrivats.gs` before any Gemini path is run. It is deliberately ignored by Git. The owner can edit the prompt functions in the Apps Script editor without committing or pushing to GitHub. Public GitHub CI validates only the public modules and the private integration boundary; the companion is syntax-checked separately and is not available to public CI.

The companion contains five builders: main editorial, bilingual repair, keyword selection, map geography and historical-feature controls. Their original wording was verified byte-for-byte against the reviewed baseline.

MPL-2.0 is selected for the public software source files because its file-level copyleft accommodates distinct proprietary files in a larger work. The private prompt companion is excluded from the public source tree and should remain a separate file containing no MPL-covered implementation code. MPL does not stop copying or commercial reuse of the public files; it requires distributed modifications to covered files to remain under MPL. This review is an engineering packaging review, not a legal opinion. Obtain jurisdiction-specific legal advice before commercial distribution of the integrated application.
