// SPDX-License-Identifier: MPL-2.0
  // Canals RSS de notícies
  const FEEDS_RSS = [
    // Catalunya i actualitat local
    "https://api.ccma.cat/noticies?_format=rss&origen=frontal&frontal=n324-portada-noticia&version=2.0", //TV3

    "https://www.ara.cat/rss/",     // Diari ARA
    //Geopolítica Europea

    "https://www.france24.com/en/rss",

    "https://feeds.bbci.co.uk/news/world/europe/rss.xml",
    // Geopolítica, Guerres i Economia Global (Internacional)
    "https://feeds.bbci.co.uk/news/world/rss.xml",           // BBC News World
    "https://rss.nytimes.com/services/xml/rss/nyt/World.xml",// New York Times World
    "https://feeds.content.dowjones.io/public/rss/RSSWorldNews",          // Wall Street Journal (Geopolítica/Economia)
    "https://www.ft.com/news-feed?format=rss",               // Financial Times (Economia/Mercats)
    "https://rss.dw.com/xml/rss-en-all",

    "https://www.theguardian.com/world/rss",
    "https://flipboard.com/@associatedpress/top-stories-u7govdf1z.rss",
    // Perspectiva Global
    "https://www.aljazeera.com/xml/rss/all.xml",
    "https://www.scmp.com/rss/91/feed",
    // Ciència, Medi Ambient i Avanços en Matemàtiques

    "https://rss.sciencedaily.com/all.xml",                  // ScienceDaily (Actualitat científica i matemàtica)

    "https://www.quantamagazine.org/feed/",                  // Quanta Magazine (Especialitzat en matemàtiques, física i ciència pura)
    "https://feeds.feedburner.com/reuters/environment",      // Reuters Environment (Medi ambient i clima)
    "https://www.sciencenews.org/feed"
  ];

  // Paraules clau de reserva i jerarquia de models ja utilitzada pel projecte.
  const DEFAULT_KEYWORDS = [
    "GEOPOLITICS",
    "ECONOMY",
    "POLITICS",
    "TECHNOLOGY",
    "SOCIETY"
  ];

  const GEMINI_MODELS = [
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite"
  ];

  // gemini-3.7-flash s'ha retirat de la selecció a AI Studio i l'API el redirigeix
  // automàticament a 3.8-flash; mantenir-lo aquí duplicava un intent contra el mateix model.

  // Models reservats exclusivament a les keywords. No alterem GEMINI_MODELS,
  // que també alimenta la redacció principal i el mapa.
  // Flash-Lite és l'opció preferent per a una tasca curta d'extracció; els altres
  // models només s'utilitzen com a alternatives si el servei o el model fallen.
  const GEMINI_KEYWORD_MODELS = [
    { id: "gemini-3.5-flash-lite", attempts: 2, timeoutSeconds: 12, thinkingLevel: "minimal" },
    { id: "gemini-3.8-flash", attempts: 1, timeoutSeconds: 18, thinkingLevel: "low" },
    { id: "gemini-4-hydrogen", attempts: 1, timeoutSeconds: 18, thinkingLevel: "low" }
  ];

  const GEMINI_KEYWORD_FALLBACK_VERSION = 3;

  // Memòria independent de les píndoles històriques. Es desa comprimida a Script Properties;
  // no depèn de Sheets, ni d'una segona crida Gemini, ni del registre de notícies recents.
  const DUALRADAR_HISTORY_FEATURE_PROPERTY = "DUALRADAR_HISTORICAL_FEATURE_HISTORY_V1";

  const DUALRADAR_HISTORY_FEATURE_MAX_ENTRIES = 120;

  const DUALRADAR_HISTORY_FEATURE_MAX_ENCODED_SIZE = 8500;

  const DUALRADAR_HISTORY_FEATURE_PROMPT_ENTRIES = 45;

  const DUALRADAR_HISTORY_PERIODS = [
    { id: "P1", label: "before 500 BCE" },
    { id: "P2", label: "500 BCE to 500 CE" },
    { id: "P3", label: "500 to 1000 CE" },
    { id: "P4", label: "1000 to 1500 CE" },
    { id: "P5", label: "1500 to 1700 CE" },
    { id: "P6", label: "1700 to 1850 CE" },
    { id: "P7", label: "1850 to 1945 CE" },
    { id: "P8", label: "1945 to 2000 CE" }
  ];

  const DUALRADAR_HISTORY_REGIONS = [
    { id: "R1", label: "Africa" },
    { id: "R2", label: "East Asia" },
    { id: "R3", label: "South Asia" },
    { id: "R4", label: "Southeast Asia" },
    { id: "R5", label: "West and Central Asia" },
    { id: "R6", label: "Europe" },
    { id: "R7", label: "North America" },
    { id: "R8", label: "Latin America and the Caribbean" },
    { id: "R9", label: "Oceania" }
  ];

  const DUALRADAR_HISTORY_LENSES = [
    { id: "L1", label: "empires, states and political transformations" },
    { id: "L2", label: "wars, revolutions and diplomacy" },
    { id: "L3", label: "science, technology and innovation" },
    { id: "L4", label: "trade, economic change and infrastructure" },
    { id: "L5", label: "institutions, culture, religion and ideas" },
    { id: "L6", label: "influential people and consequential decisions" }
  ];

  const DAILY_CHECKPOINT_INDEX_KEY = "DUALRADAR_DAILY_CHECKPOINT_INDEX_V1";

  const DAILY_CHECKPOINT_CHUNK_PREFIX = "DUALRADAR_DAILY_CHECKPOINT_CHUNK_";

  const DAILY_CHECKPOINT_CHUNK_SIZE = 7800; // Per sota del límit de 9 KB per propietat.

  const DAILY_CHECKPOINT_MAX_ENCODED_SIZE = 200000; // Permet dues versions temporals dins del límit de 500 KB.

  const DAILY_RETRY_MAX = 4;

  const DAILY_RETRY_DELAY_MS = 15 * 60 * 1000;

  const GEMINI_MAIN_DEADLINE_MS = 4 * 60 * 1000;

  const GEMINI_KEYWORD_DEADLINE_MS = 80 * 1000;

  const GEMINI_REQUEST_TIMEOUT_SECONDS = 90;

  // Configuració del mapa de notícies (generador Python allotjat a Cloud Run).
  // El mapa és obligatori quan DUALRADAR_MAP_ENABLED=true: mai no s'envia una edició sense mapa.
  const DUALRADAR_MAP_MAX_LOCATIONS_PER_STORY = 2;

  const DUALRADAR_MAP_MAX_TOTAL_LOCATIONS = 15;

  const DUALRADAR_MAP_SERVICE_URL_PROPERTY = "DUALRADAR_MAP_SERVICE_URL";

  const DUALRADAR_MAP_API_KEY_PROPERTY = "DUALRADAR_MAP_API_KEY";

  const DUALRADAR_MAP_ENABLED_PROPERTY = "DUALRADAR_MAP_ENABLED";

  // La selecció geogràfica s'executa en una execució separada, amb un pressupost de temps propi.
  const DUALRADAR_MAP_GEMINI_DEADLINE_MS = 150000;

  const DUALRADAR_MAP_GEMINI_TIMEOUT_SECONDS = 50;

  const DUALRADAR_MAP_CONTINUATION_TRIGGER = "ContinuarDualRadarMapa";

  const DAILY_SEND_RECOVERY_GRACE_MS = 10 * 60 * 1000;

  const DUALRADAR_STATS_SPREADSHEET_PROPERTY = "DUALRADAR_STATS_SPREADSHEET_ID";

  // Un únic marcador persistent: es sobreescriu amb cada edició registrada.
  const DUALRADAR_STATS_RECORDED_PROPERTY = "DUALRADAR_STATS_RECORDED_LATEST_V1";

  // =================================================================
  // FUNCIONS AUXILIARS
  // =================================================================
  // =================================================================
  // HISTORIAL EDITORIAL PERSISTENT I DEDUPLICACIÓ
  // Desa només metadades editorials compactes; no desa articles complets.
  // =================================================================

  const HISTORIAL_NOTICIES_PROPERTY = "DUALRADAR_RECENT_NEWS_HISTORY_V1";

  const FINESTRA_HISTORIAL_HORES = 72;

  const MAX_ENTRADES_HISTORIAL = 21;

const ERROR_CREDENCIALS = /HTTP (400|401|403)\b|API_KEY_INVALID|PERMISSION_DENIED/i;

const MSG_CHECKPOINT_CONSERVAT = "El checkpoint es conserva perquè les estadístiques de Google Sheets es puguin recuperar en una execució posterior.";
