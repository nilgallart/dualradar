# Security and publication checklist

## Repository hygiene

- The real recipient list is not included. `apps-script/src/Destinataris.gs` is excluded by `.gitignore` and `apps-script/.claspignore`; the committed recipient example and error-redaction test fixtures use only reserved `example.com` placeholder addresses. The private prompt module is excluded by both ignore files as well.
- The proprietary Gemini prompt module is delivered separately and excluded from this repository. The root `.gitignore` also excludes a local `apps-script/src/PromptsPrivats.gs` copy.
- No API-key-like token, OAuth token, private-key block, personal spreadsheet ID, Cloud Run service URL or real recipient address was found in the final packaged source/text files during the 30 December 2026 review.
- The three screenshots were visually checked for recipient addresses, credentials and private URLs. The owner approved the screenshots, including the analytics figures, for public display on 30 December 2026.
- `apps-script/src/Plantilla.gs` contains a Google Forms respondent URL. The owner confirmed that this feedback form URL is approved for publication on 30 December 2026.
- `apps-script/src/Estadistiques.gs` logs the active Google Sheets URL when saving statistics and opening the dashboard. The URL is obtained at runtime rather than hard-coded; execution logs are still sensitive and should not be published.
- The final ZIP does not contain Git history. Scan the actual repository history before changing the repository to public; rotate any credential that was committed at any point.

## Runtime secrets

- Keep `GEMINI_API_KEY`, `DUALRADAR_MAP_API_KEY`, spreadsheet IDs, recipient addresses and service credentials outside source control.
- Apps Script exception logging masks API keys and email addresses before writing exception text from Gmail send/Sent-folder, RSS, history, checkpoint and main error-handling paths. Continue to route new exception logs through the sanitizer.
- Store the map key in Cloud Secret Manager and the matching key in Apps Script Script Properties.
- The Cloud Run service is network-public in the documented architecture so Apps Script can reach it; the `/map` endpoint requires the shared secret header. `/healthz` exposes only a basic health status.
- Rotate any credential that may have been exposed, even if the committing file was later deleted.

## Publication and vulnerability reporting

The public software source files are licensed under MPL-2.0. The private prompt module is not included in this repository and must remain a separate file containing no MPL-covered implementation code. MPL is not a prohibition on copying; it allows reuse subject to its file-level copyleft conditions. See `docs/release-readiness.md` for the scope and remaining owner decisions.

If you discover a security issue after publication, do not post credentials or exploit details in a public issue. Use GitHub's private vulnerability reporting feature if it is enabled for the repository; otherwise contact the repository owner privately.
