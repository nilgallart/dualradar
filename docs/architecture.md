# DualRadar architecture

## Main workflow

1. Apps Script starts the edition and manages the checkpoint/retry state.
2. RSS modules collect configured feeds, normalize entries and remove duplicates.
3. Gemini prepares the bilingual editorial summary and selected stories.
4. Keywords and the HTML template prepare the email content.
5. The map module asks Gemini for geographically relevant places, geocodes them with Apps Script Maps, then calls the Python map service.
6. Cloud Run validates the request, invokes the map renderer and returns a PNG response.
7. Gmail sends the email; statistics/history modules update Google Sheets and persistent editorial history.

## Apps Script modules

- `Main.gs`: process orchestration.
- `Config.gs`: constants and configuration names.
- `RSS.gs`: RSS collection and duplicate handling.
- `Gemini.gs`: Gemini API integration and editorial generation.
- `Keywords.gs`: edition keywords.
- `Plantilla.gs`: email HTML.
- `Mapa.gs`: geographic assignment, geocoding and Cloud Run request.
- `Pindoles.gs`: historical feature selection and history.
- `Enviament.gs`: email delivery helpers.
- `Estadistiques.gs`: Google Sheets analytics and history migration.
- `Historial.gs`: recent-news history.
- `Checkpoint.gs`: resumable execution state.
- `Reintents.gs`: retry scheduling and handling.
- `Errors.gs`: error sanitization and reporting.
- `Destinataris.gs`: private recipient configuration; create locally from the example, never commit it.

## Map service contract

Apps Script sends `POST {DUALRADAR_MAP_SERVICE_URL}` with JSON `{ "locations": [...] }` and header `X-DualRadar-Map-Key`. The service expects a maximum of 15 locations and returns `200 image/png`. The URL property must end with `/map`.
