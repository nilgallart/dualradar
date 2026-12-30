# Configuration and migration

## Required secrets and settings

Set configuration in Apps Script Script Properties, not in `.gs` source files:

| Property | Purpose |
|---|---|
| `GEMINI_API_KEY` | Gemini API access |
| `DUALRADAR_STATS_SPREADSHEET_ID` | Existing statistics spreadsheet ID, if reusing one |
| `DUALRADAR_MAP_ENABLED` | Enable maps only after a successful service test |
| `DUALRADAR_MAP_SERVICE_URL` | HTTPS Cloud Run endpoint ending in `/map` |
| `DUALRADAR_MAP_API_KEY` | Shared secret used by the map service |

Cloud Run reads `DUALRADAR_MAP_API_KEY` from Secret Manager. Never put the key in source control.

## Preserving existing edition history

When replacing an existing deployment, preserve these values when continuity is required:

- `RESUM_EDICIONS_ENVIADES`
- `DUALRADAR_HISTORICAL_FEATURE_HISTORY_V1`
- `DUALRADAR_RECENT_NEWS_HISTORY_V1`
- `DUALRADAR_STATS_SPREADSHEET_ID` (if keeping the existing workbook)

Do not copy temporary checkpoints/retry state into a fresh test project. Avoid copying `RESUM_DIARI_ENVIAT_DATA` into a test project; it can prevent a same-day test send.

## Statistics markers

The current implementation uses the fixed Script Property `DUALRADAR_STATS_RECORDED_LATEST_V1`, storing compact edition intervals. The legacy per-edition keys can be migrated by running `compactarMarcadorsEstadistiquesDualRadar()` once. The statistics migration reconstructs the index from the spreadsheet's historical source ledger and dashboard history.

Before running `obrirDashboardDualRadar()` on an existing workbook, make a copy. The migration leaves three visible tabs: `Dashboard`, `Selected Stories` and `Source Summary`.


## Private editorial prompts

The main editorial, bilingual-repair, keyword, map-location and historical-feature prompt templates are intentionally absent from the public source tree. Install the owner's separate `PromptsPrivats.gs` companion into the Apps Script project before running the newsletter. Edit prompt wording in that private Apps Script file; prompt-only changes do not require changing the GitHub repository. Keep a private backup and never commit the file. See [`apps-script/PRIVATE_PROMPTS.md`](../apps-script/PRIVATE_PROMPTS.md) for the function contracts and installation steps.
