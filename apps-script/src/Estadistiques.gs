// SPDX-License-Identifier: MPL-2.0
  // =====================================================================
  // DUALRADAR SOURCE ANALYTICS — GOOGLE SHEETS
  // Aquest mòdul només registra estadístiques; no construeix ni envia correus.
  // Les escriptures s'executen després de confirmar l'enviament del correu.
  // =====================================================================

  function obtenirFullEstadistiquesDualRadar() {
    const props = PropertiesService.getScriptProperties();
    const savedId = props.getProperty(DUALRADAR_STATS_SPREADSHEET_PROPERTY);
    let ss;

    if (savedId) {
      // No creem un segon document silenciosament si el document existent és inaccessible.
      ss = SpreadsheetApp.openById(savedId);
    } else {
      ss = SpreadsheetApp.create("DualRadar — Source Analytics");
      props.setProperty(DUALRADAR_STATS_SPREADSHEET_PROPERTY, ss.getId());
    }

    // Assegurem les tres pestanyes públiques i en l'ordre desitjat.
    let dashboard = ss.getSheetByName("Dashboard");
    if (!dashboard) {
      const sheets = ss.getSheets();
      const firstSheet = sheets[0];
      if (sheets.length === 1 && firstSheet && firstSheet.getLastRow() === 0) {
        firstSheet.setName("Dashboard");
        dashboard = firstSheet;
      } else {
        dashboard = ss.insertSheet("Dashboard", 0);
      }
    }

    const selectedHeaders = [
      "Timestamp", "Edition", "Date", "Rank", "RSS feed", "Article publisher",
      "Headline (EN)", "Headline (CA)", "Article URL"
    ];
    const sourceHeaders = DUALRADAR_SOURCE_SUMMARY_HEADERS;

    let selectedSheet = ss.getSheetByName("Selected Stories");
    if (!selectedSheet) selectedSheet = ss.insertSheet("Selected Stories");
    if (selectedSheet.getLastRow() === 0) {
      selectedSheet.getRange(1, 1, 1, selectedHeaders.length).setValues([selectedHeaders]);
      selectedSheet.setFrozenRows(1);
      selectedSheet.getRange(1, 1, 1, selectedHeaders.length)
        .setFontWeight("bold").setBackground("#17365D").setFontColor("#FFFFFF");
      selectedSheet.autoResizeColumns(1, selectedHeaders.length);
    }

    let sourceSheet = ss.getSheetByName("Source Summary");
    if (!sourceSheet) sourceSheet = ss.insertSheet("Source Summary");
    const sourceLedgerRows = inicialitzarSourceSummaryGlobalDualRadar(ss, sourceSheet, sourceHeaders);

    // Migrem la sèrie històrica de Daily Summary al mateix Dashboard (columnes ocultes R:U)
    // perquè el gràfic temporal continuï funcionant sense mantenir una quarta pestanya.
    const dashboardHistory = migrarHistorialDiariDashboardDualRadar(ss, dashboard);
    sincronitzarIndexEstadistiquesDualRadar(PropertiesService.getScriptProperties(), sourceLedgerRows, dashboardHistory);
    refrescarGraficHistoricDashboardDualRadar(dashboard, dashboardHistory);

    // El nou llibre només exposa Dashboard, Selected Stories i Source Summary.
    const allowed = { "Dashboard": true, "Selected Stories": true, "Source Summary": true };
    ss.getSheets().forEach(sheet => {
      if (!allowed[sheet.getName()] && ss.getSheets().length > 1) {
        ss.deleteSheet(sheet);
      }
    });

    // Garantim l'ordre Dashboard → Selected Stories → Source Summary.
    ss.setActiveSheet(dashboard);
    ss.moveActiveSheet(1);
    ss.setActiveSheet(selectedSheet);
    ss.moveActiveSheet(2);
    ss.setActiveSheet(sourceSheet);
    ss.moveActiveSheet(3);
    ss.setActiveSheet(dashboard);

    return ss;
  }

  // Evita interpretar títols, URLs o missatges externs com a fórmules de Google Sheets.
  function dualRadarSafeSheetText(value) {
    const text = String(value == null ? "" : value);
    return /^[=+@\-]/.test(text) ? "'" + text : text;
  }

  // Historial per edició guardat en columnes ocultes H:N de Source Summary.
  // La taula visible A:F és només el resum acumulat per editor.
  const DUALRADAR_SOURCE_LEDGER_HEADERS = [
    "_Timestamp", "_Edition", "_Date", "_Article publisher",
    "_Unique candidates", "_Selected stories", "_Edition share"
  ];

  const DUALRADAR_SOURCE_SUMMARY_HEADERS = [
    "Information source", "Total unique candidates", "Unique candidates (latest edition)",
    "Total selected stories", "Selected stories (latest edition)",
    "Share of all selected stories"
  ];

  const DUALRADAR_DASHBOARD_HISTORY_HEADERS = [
    "_Edition", "_Date", "_Unique candidates", "_Selected stories"
  ];

  function llegirHistorialDashboardDualRadar(sheet) {
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
    const headers = sheet.getRange(1, 18, 1, 4).getValues()[0];
    const matches = DUALRADAR_DASHBOARD_HISTORY_HEADERS.every((value, index) =>
      String(headers[index] || "") === value
    );
    if (!matches) return [];
    return sheet.getRange(2, 18, lastRow - 1, 4).getValues()
      .filter(row => Number.isFinite(Number(row[0])) && String(row[1] || "") !== "");
  }

  function desarHistorialDashboardDualRadar(sheet, historyRows) {
    const maxRows = sheet.getLastRow();
    if (maxRows > 1) sheet.getRange(2, 18, maxRows - 1, 4).clearContent();
    sheet.getRange(1, 18, 1, 4).setValues([DUALRADAR_DASHBOARD_HISTORY_HEADERS]);
    if (historyRows.length) {
      sheet.getRange(2, 18, historyRows.length, 4).setValues(historyRows);
    }
    sheet.hideColumns(18, 4);
  }

  function migrarHistorialDiariDashboardDualRadar(ss, dashboard) {
    let historyRows = llegirHistorialDashboardDualRadar(dashboard);
    if (historyRows.length) return historyRows;

    const dailySheet = ss.getSheetByName("Daily Summary");
    if (!dailySheet || dailySheet.getLastRow() < 2) return [];

    const legacyRows = dailySheet.getRange(2, 1, dailySheet.getLastRow() - 1, 15).getValues();
    historyRows = legacyRows
      .filter(row => Number.isFinite(Number(row[1])) && String(row[2] || "") !== "")
      .map(row => [Number(row[1]), row[2], Number(row[9]) || 0, Number(row[11]) || 0]);

    // Si hi havia diverses execucions de la mateixa edició, conserva'n una sola.
    const byEdition = {};
    historyRows.forEach(row => { byEdition[String(row[0])] = row; });
    historyRows = Object.keys(byEdition).map(key => byEdition[key])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    desarHistorialDashboardDualRadar(dashboard, historyRows);
    return historyRows;
  }

  function refrescarGraficHistoricDashboardDualRadar(sheet, historyRows) {
    sheet.getCharts().forEach(chart => {
      try {
        if (chart.getContainerInfo().getAnchorRow() >= 38) sheet.removeChart(chart);
      } catch (ignored) {
        // No eliminem gràfics que no puguem identificar.
      }
    });
    if (!historyRows || !historyRows.length) return;

    const rowCount = historyRows.length + 1;
    const builder = sheet.newChart().setChartType(Charts.ChartType.LINE)
      .addRange(sheet.getRange(1, 19, rowCount, 1))
      .addRange(sheet.getRange(1, 20, rowCount, 1))
      .addRange(sheet.getRange(1, 21, rowCount, 1))
      .setOption("title", "Daily candidates and selected stories")
      .setPosition(39, 4, 0, 0);
    if (builder.setHiddenDimensionStrategy && Charts.ChartHiddenDimensionStrategy) {
      builder.setHiddenDimensionStrategy(Charts.ChartHiddenDimensionStrategy.SHOW_BOTH);
    }
    sheet.insertChart(builder.build());
  }

  function inicialitzarSourceSummaryGlobalDualRadar(ss, sheet, headers) {
    const legacyHeaders = [
      "Timestamp", "Edition", "Date", "Article publisher", "Unique candidates",
      "Selected stories", "Share of selected stories"
    ];
    const lastRow = sheet.getLastRow();
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    const firstRow = lastRow ? sheet.getRange(1, 1, 1, Math.min(lastColumn, 14)).getValues()[0] : [];
    const isLegacy = legacyHeaders.every((value, index) => String(firstRow[index] || "") === value);
    const isCurrent = headers.every((value, index) => String(firstRow[index] || "") === value);
    let ledgerRows = [];

    if (isLegacy && lastRow >= 2) {
      // Migrem totes les estadístiques per edició existents abans d'esborrar les pestanyes antigues.
      ledgerRows = sheet.getRange(2, 1, lastRow - 1, 7).getValues()
        .filter(row => String(row[3] || "").trim() !== "");
    } else if (isCurrent) {
      // Si ja s'havia inicialitzat la nova estructura, recuperem el registre ocult.
      if (lastColumn >= 14 && String(firstRow[7] || "") === DUALRADAR_SOURCE_LEDGER_HEADERS[0]) {
        if (lastRow >= 2) {
          ledgerRows = sheet.getRange(2, 8, lastRow - 1, 7).getValues()
            .filter(row => String(row[3] || "").trim() !== "");
        }
      } else if (lastRow >= 2) {
        // Compatibilitat defensiva: si hi ha un resum acumulat visible però no el ledger,
        // el convertim en una línia de saldo inicial per no perdre els totals ja mostrats.
        const visibleRows = sheet.getRange(2, 1, lastRow - 1, 6).getValues()
          .filter(row => String(row[0] || "").trim() !== "");
        const dashboard = ss.getSheetByName("Dashboard");
        const baselineEdition = dashboard ? Number(dashboard.getRange("B2").getValue()) || 0 : 0;
        const baselineDate = dashboard ? dashboard.getRange("B3").getValue() : "";
        const totalSelected = visibleRows.reduce((sum, row) => sum + (Number(row[3]) || 0), 0);
        ledgerRows = visibleRows.map(row => [
          new Date(), baselineEdition, baselineDate, row[0], Number(row[1]) || 0,
          Number(row[3]) || 0, totalSelected ? (Number(row[3]) || 0) / totalSelected : 0
        ]);
      }
    } else if (lastRow >= 1) {
      throw new Error(
        "La pestanya Source Summary té un esquema no reconegut. No l'he modificada per evitar perdre dades. " +
        "Revisa'n les capçaleres abans de continuar."
      );
    }

    if (sheet.getMaxColumns() < 14) sheet.insertColumnsAfter(sheet.getMaxColumns(), 14 - sheet.getMaxColumns());
    sheet.clear();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 8, 1, DUALRADAR_SOURCE_LEDGER_HEADERS.length)
      .setValues([DUALRADAR_SOURCE_LEDGER_HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight("bold").setBackground("#17365D").setFontColor("#FFFFFF");
    sheet.getRange(1, 8, 1, DUALRADAR_SOURCE_LEDGER_HEADERS.length)
      .setFontWeight("bold").setBackground("#666666").setFontColor("#FFFFFF");

    if (ledgerRows.length) {
      sheet.getRange(2, 8, ledgerRows.length, 7).setValues(ledgerRows);
    }
    sheet.hideColumns(8, 7);
    reconstruirResumGlobalFontsDualRadar(sheet, ledgerRows);
    return ledgerRows;
  }

  function construirAgregatFontsDualRadar(ledgerRows) {
    const totals = {};
    let latestEdition = -Infinity;

    (ledgerRows || []).forEach(row => {
      const edition = Number(row[1]);
      if (Number.isFinite(edition)) latestEdition = Math.max(latestEdition, edition);
      const publisher = String(row[3] || "").trim();
      if (!publisher || publisher === "__NO_SOURCE__") return;
      if (!totals[publisher]) {
        totals[publisher] = { totalCandidates: 0, totalSelected: 0, latestCandidates: 0, latestSelected: 0 };
      }
      totals[publisher].totalCandidates += Number(row[4]) || 0;
      totals[publisher].totalSelected += Number(row[5]) || 0;
    });

    if (Number.isFinite(latestEdition)) {
      Object.keys(totals).forEach(publisher => {
        totals[publisher].latestCandidates = 0;
        totals[publisher].latestSelected = 0;
      });
      (ledgerRows || []).forEach(row => {
        const publisher = String(row[3] || "").trim();
        if (!publisher || publisher === "__NO_SOURCE__" || Number(row[1]) !== latestEdition) return;
        if (!totals[publisher]) {
          totals[publisher] = { totalCandidates: 0, totalSelected: 0, latestCandidates: 0, latestSelected: 0 };
        }
        totals[publisher].latestCandidates += Number(row[4]) || 0;
        totals[publisher].latestSelected += Number(row[5]) || 0;
      });
    }

    const totalSelectedAll = Object.keys(totals).reduce((sum, publisher) => sum + totals[publisher].totalSelected, 0);
    const rows = Object.keys(totals).sort((a, b) => a.localeCompare(b)).map(publisher => {
      const item = totals[publisher];
      return [
        dualRadarSafeSheetText(publisher), item.totalCandidates, item.latestCandidates,
        item.totalSelected, item.latestSelected,
        totalSelectedAll ? item.totalSelected / totalSelectedAll : 0
      ];
    });
    return { rows: rows, latestEdition: Number.isFinite(latestEdition) ? latestEdition : null };
  }

  function reconstruirResumGlobalFontsDualRadar(sheet, ledgerRows) {
    const aggregate = construirAgregatFontsDualRadar(ledgerRows || []);
    const oldLastRow = sheet.getLastRow();
    if (oldLastRow > 1) sheet.getRange(2, 1, oldLastRow - 1, 6).clearContent();
    if (aggregate.rows.length) {
      sheet.getRange(2, 1, aggregate.rows.length, 6).setValues(aggregate.rows);
      sheet.getRange(2, 2, aggregate.rows.length, 4).setNumberFormat("#,##0");
      sheet.getRange(2, 6, aggregate.rows.length, 1).setNumberFormat("0.0%");
    }
    sheet.getRange("A1:F1").setWrap(true);
    sheet.setColumnWidth(1, 220);
    sheet.setColumnWidths(2, 5, 175);
    sheet.autoResizeRows(1, Math.max(1, aggregate.rows.length + 1));
    sheet.getRange("A1").setNote(
      "Font = domini de l'editor de l'article (Article publisher), no necessàriament el feed RSS que l'ha distribuït. " +
      "Els totals de candidates sumen els candidats únics de cada edició; una notícia que reaparegui en una edició posterior es compta de nou."
    );
    sheet.getRange("F1").setNote(
      "Proporció = total d'històries seleccionades d'aquesta font / total d'històries seleccionades de totes les edicions registrades."
    );
    return aggregate;
  }

  function actualitzarResumGlobalFontsDualRadar(sheet, edicio, data, sourceRows) {
    const lastRow = sheet.getLastRow();
    let ledgerRows = lastRow >= 2
      ? sheet.getRange(2, 8, lastRow - 1, 7).getValues().filter(row => String(row[3] || "").trim() !== "")
      : [];

    // Substituïm qualsevol registre previ d'aquesta edició: evita sumar dues vegades
    // si Apps Script reprèn el mateix checkpoint després d'una interrupció.
    ledgerRows = ledgerRows.filter(row => String(row[1]) !== String(edicio));
    const currentRows = Array.isArray(sourceRows) ? sourceRows.slice() : [];
    if (!currentRows.length) {
      currentRows.push([new Date(), edicio, data, "__NO_SOURCE__", 0, 0, 0]);
    }
    ledgerRows = ledgerRows.concat(currentRows);

    const previousLedgerRows = Math.max(0, sheet.getLastRow() - 1);
    if (previousLedgerRows) sheet.getRange(2, 8, previousLedgerRows, 7).clearContent();
    if (ledgerRows.length) sheet.getRange(2, 8, ledgerRows.length, 7).setValues(ledgerRows);
    sheet.hideColumns(8, 7);

    return reconstruirResumGlobalFontsDualRadar(sheet, ledgerRows);
  }

  function obtenirMarcadorEstadistiquesDualRadar(data, edicio) {
    const dataNormalitzada = String(data || "").replace(/[^0-9]/g, "");
    const edicioNormalitzada = String(Number(edicio) || 0);
    if (!/^\d{8}$/.test(dataNormalitzada)) {
      throw new Error("La data del marcador d'estadístiques no és vàlida.");
    }
    return dataNormalitzada + "_" + edicioNormalitzada;
  }

  // La propietat única desa intervals d'edicions ja registrades.
  // Això conserva la protecció històrica sense crear una Script Property nova cada dia.
  function llegirIntervalsEstadistiquesDualRadar(props) {
    const raw = props.getProperty(DUALRADAR_STATS_RECORDED_PROPERTY) || "";
    if (!raw) return [];

    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 1 && Array.isArray(parsed.ranges)) {
        return parsed.ranges
          .filter(range => Array.isArray(range) && range.length === 2 &&
            Number.isFinite(Number(range[0])) && Number.isFinite(Number(range[1])))
          .map(range => [Math.min(Number(range[0]), Number(range[1])), Math.max(Number(range[0]), Number(range[1]))])
          .sort((a, b) => a[0] - b[0]);
      }
    } catch (ignored) {
      // Compatibilitat amb la versió anterior que desava un únic valor YYYYMMDD_EDITION.
    }

    const previousSingleMarker = raw.match(/^\d{8}_(\d+)$/);
    return previousSingleMarker ? [[Number(previousSingleMarker[1]), Number(previousSingleMarker[1])]] : [];
  }

  function afegirEdicioAIntervalsEstadistiquesDualRadar(intervals, edicio) {
    const n = Number(edicio);
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new Error("El número d'edició no és vàlid per registrar les estadístiques.");
    }

    const all = (intervals || []).map(range => [Number(range[0]), Number(range[1])]);
    all.push([n, n]);
    all.sort((a, b) => a[0] - b[0]);

    const merged = [];
    all.forEach(range => {
      const last = merged[merged.length - 1];
      if (!last || range[0] > last[1] + 1) merged.push(range.slice());
      else last[1] = Math.max(last[1], range[1]);
    });
    return merged;
  }

  function estadistiquesDualRadarJaRegistrades(props, data, edicio) {
    const markerValue = obtenirMarcadorEstadistiquesDualRadar(data, edicio);
    // Reconeix també les claus antigues mentre no s'hagi executat la compactació manual.
    if (props.getProperty("DUALRADAR_STATS_RECORDED_" + markerValue) === "1") return true;

    const n = Number(edicio);
    if (!Number.isSafeInteger(n) || n < 0) return false;
    return llegirIntervalsEstadistiquesDualRadar(props).some(range => n >= range[0] && n <= range[1]);
  }

  function marcarEdicioRegistradaDualRadar(props, edicio) {
    const intervals = afegirEdicioAIntervalsEstadistiquesDualRadar(
      llegirIntervalsEstadistiquesDualRadar(props), edicio
    );
    props.setProperty(DUALRADAR_STATS_RECORDED_PROPERTY, JSON.stringify({ version: 1, ranges: intervals }));
  }

  // Recupera la idempotència històrica a partir de les dues fonts persistents:
  // una edició només es considera completa si consta al ledger de fonts i al dashboard.
  function sincronitzarIndexEstadistiquesDualRadar(props, sourceLedgerRows, dashboardHistory) {
    const sourceKeys = new Set((sourceLedgerRows || []).map(row => String(row[1]) + "|" + String(row[2])));
    let intervals = llegirIntervalsEstadistiquesDualRadar(props);
    (dashboardHistory || []).forEach(row => {
      const key = String(row[0]) + "|" + String(row[1]);
      if (sourceKeys.has(key)) {
        intervals = afegirEdicioAIntervalsEstadistiquesDualRadar(intervals, row[0]);
      }
    });
    props.setProperty(DUALRADAR_STATS_RECORDED_PROPERTY, JSON.stringify({ version: 1, ranges: intervals }));
    return intervals;
  }

  // Compacta tots els marcadors antics en una sola propietat d'intervals.
  // Les edicions consecutives ocupen només un interval, per tant el valor no creix diàriament.
  function compactarMarcadorsEstadistiquesDualRadar() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      throw new Error("No s'ha pogut obtenir el bloqueig per compactar els marcadors d'estadístiques.");
    }

    try {
      const props = PropertiesService.getScriptProperties();
      const all = props.getProperties();
      const legacyPattern = /^DUALRADAR_STATS_RECORDED_(\d{8})_(\d*)$/;
      let intervals = llegirIntervalsEstadistiquesDualRadar(props);
      const editions = [];
      let deleted = 0;

      Object.keys(all).forEach(key => {
        const match = key.match(legacyPattern);
        if (match) editions.push(Number(match[2] || 0));
      });
      editions.forEach(edicio => {
        intervals = afegirEdicioAIntervalsEstadistiquesDualRadar(intervals, edicio);
      });

      // Primer escrivim el registre compacte; després esborrem les claus antigues.
      props.setProperty(DUALRADAR_STATS_RECORDED_PROPERTY, JSON.stringify({ version: 1, ranges: intervals }));
      Object.keys(all).forEach(key => {
        if (legacyPattern.test(key)) {
          props.deleteProperty(key);
          deleted++;
        }
      });

      const recordedEditions = editions.length;
      Logger.log("Marcadors antics compactats: " + deleted + ". Intervals conservats: " + JSON.stringify(intervals));
      return { deleted: deleted, recordedEditions: recordedEditions, ranges: intervals };
    } finally {
      lock.releaseLock();
    }
  }

  function registrarEstadistiquesDualRadar(checkpoint, dades, noticies) {
    if (!checkpoint) throw new Error("No hi ha checkpoint per registrar les estadístiques.");

    const data = String(checkpoint.date_key || clauDataActual());
    const edicio = Number(checkpoint.numero_edicio) || "";
    const props = PropertiesService.getScriptProperties();
    const markerValue = obtenirMarcadorEstadistiquesDualRadar(data, edicio);
    if (estadistiquesDualRadarJaRegistrades(props, data, edicio)) {
      Logger.log("Les estadístiques de l'edició " + edicio + " ja consten a Google Sheets.");
      const existingId = props.getProperty(DUALRADAR_STATS_SPREADSHEET_PROPERTY);
      return existingId ? SpreadsheetApp.openById(existingId).getUrl() : "";
    }

    const ss = obtenirFullEstadistiquesDualRadar();
    // obtenirFullEstadistiquesDualRadar també reconstrueix l'índex a partir de l'historial del full.
    if (estadistiquesDualRadarJaRegistrades(props, data, edicio)) {
      Logger.log("Les estadístiques històriques de l'edició " + edicio + " ja consten a Google Sheets.");
      return ss.getUrl();
    }

    const timestamp = new Date();
    const feeds = Array.isArray(checkpoint.rss_stats) ? checkpoint.rss_stats : [];
    const candidates = Array.isArray(noticies) ? noticies :
      (Array.isArray(checkpoint.noticies) ? checkpoint.noticies : []);
    const stories = Array.isArray(dades && dades.stories) ? dades.stories :
      (Array.isArray(checkpoint.dades && checkpoint.dades.stories) ? checkpoint.dades.stories : []);

    // La font del feed RSS i el mitjà que publica l'article poden ser diferents (p. ex. agregadors).
    const candidatesByFeed = {};
    const selectedByFeed = {};
    const candidatesByPublisher = {};
    const selectedByPublisher = {};

    candidates.forEach(article => {
      const feed = String(article.fontRSS || "Feed desconegut");
      const publisher = nomFont(article.enllac) || "Font desconeguda";
      candidatesByFeed[feed] = (candidatesByFeed[feed] || 0) + 1;
      candidatesByPublisher[publisher] = (candidatesByPublisher[publisher] || 0) + 1;
    });

    const selectedRows = stories.map((story, index) => {
      const articleId = Number(story.id);
      const article = Number.isInteger(articleId) && articleId > 0 ? candidates[articleId - 1] : null;
      const feed = article ? String(article.fontRSS || "Feed desconegut") : "Feed desconegut";
      const publisher = article ? (nomFont(article.enllac) || "Font desconeguda") : "Font desconeguda";
      selectedByFeed[feed] = (selectedByFeed[feed] || 0) + 1;
      selectedByPublisher[publisher] = (selectedByPublisher[publisher] || 0) + 1;
      return [
        timestamp, edicio, data, index + 1,
        dualRadarSafeSheetText(feed), dualRadarSafeSheetText(publisher),
        dualRadarSafeSheetText(story.title_en || ""),
        dualRadarSafeSheetText(story.title_ca || ""),
        dualRadarSafeSheetText(article ? article.enllac : "")
      ];
    });

    const selectedCounts = Object.keys(selectedByPublisher).map(name => selectedByPublisher[name]);
    const selectedTotal = stories.length;
    const shares = selectedCounts.map(count => selectedTotal ? count / selectedTotal : 0);
    const hhi = shares.reduce((sum, share) => sum + share * share, 0);
    const topShare = shares.length ? Math.max.apply(null, shares) : 0;
    const feedsConfigured = FEEDS_RSS.length;
    const feedsMeasured = feeds.length;
    const feedsOk = feeds.filter(feed => /^OK/.test(String(feed.estat || ""))).length;
    const feedsError = feeds.filter(feed => feed.estat && feed.estat !== "OK").length;
    const advertisedItems = feeds.reduce((sum, feed) => sum + Number(feed.articles_feed || 0), 0);
    const validBeforeDedup = Number(checkpoint.rss_raw_count);
    const rawCount = Number.isFinite(validBeforeDedup) ? validBeforeDedup : candidates.length;
    const uniqueCount = candidates.length;
    const duplicates = Math.max(0, rawCount - uniqueCount);
    const publishersRepresented = Object.keys(selectedByPublisher).length;

    const feedRows = feeds.map(feed => {
      const feedName = String(feed.font || "Feed desconegut");
      return [
        timestamp, edicio, data,
        dualRadarSafeSheetText(feedName), dualRadarSafeSheetText(feed.url || ""),
        feed.http_status === "" ? "" : Number(feed.http_status),
        dualRadarSafeSheetText(feed.estat || "DESCONEGUT"),
        Number(feed.temps_ms || 0), Number(feed.articles_feed || 0),
        Number(feed.articles_valids || 0), Number(candidatesByFeed[feedName] || 0),
        Number(selectedByFeed[feedName] || 0),
        dualRadarSafeSheetText(feed.error || "")
      ];
    });

    const sourceNames = Array.from(new Set(
      Object.keys(candidatesByPublisher).concat(Object.keys(selectedByPublisher))
    )).sort();
    const sourceRows = sourceNames.map(publisher => {
      const selected = Number(selectedByPublisher[publisher] || 0);
      return [
        timestamp, edicio, data, dualRadarSafeSheetText(publisher),
        Number(candidatesByPublisher[publisher] || 0), selected,
        selectedTotal ? selected / selectedTotal : 0
      ];
    });

    reemplazarFilesEdicioDualRadar(ss.getSheetByName("Selected Stories"), edicio, data, selectedRows);
    actualitzarResumGlobalFontsDualRadar(ss.getSheetByName("Source Summary"), edicio, data, sourceRows);

    refrescarDashboardDualRadar(ss, {
      edition: edicio,
      date: data,
      feedsConfigured: feedsConfigured,
      feedsMeasured: feedsMeasured,
      feedsOk: feedsOk,
      feedsError: feedsError,
      advertisedItems: advertisedItems,
      rawCount: rawCount,
      uniqueCount: uniqueCount,
      duplicates: duplicates,
      selectedCount: selectedTotal,
      publishersCount: publishersRepresented,
      topShare: topShare,
      hhi: hhi,
      sourceRows: sourceRows,
      feedRows: feedRows
    });

    // El marcador s'escriu al final; si una execució queda interrompuda abans, la recuperació reemplaça les files d'aquesta edició.
    marcarEdicioRegistradaDualRadar(props, edicio);
    Logger.log("Estadístiques de DualRadar desades a Google Sheets: " + ss.getUrl());
    return ss.getUrl();
  }

  function intentarRegistrarEstadistiquesDualRadar(checkpoint) {
    if (!checkpoint) return true;
    try {
      registrarEstadistiquesDualRadar(checkpoint, checkpoint.dades, checkpoint.noticies);
      return true;
    } catch (errorEstadistiques) {
      Logger.log("AVÍS: no s'han pogut desar les estadístiques de Google Sheets: " +
        missatgeErrorSenseSecrets(errorEstadistiques));
      return false;
    }
  }

  function refrescarDashboardDualRadar(ss, stats) {
    const sheet = ss.getSheetByName("Dashboard") || ss.insertSheet("Dashboard", 0);
    let dashboardHistory = llegirHistorialDashboardDualRadar(sheet);
    dashboardHistory = dashboardHistory.filter(row => String(row[0]) !== String(stats.edition));
    dashboardHistory.push([Number(stats.edition), stats.date, Number(stats.uniqueCount) || 0, Number(stats.selectedCount) || 0]);
    dashboardHistory.sort((a, b) => Number(a[0]) - Number(b[0]));

    sheet.getCharts().forEach(chart => sheet.removeChart(chart));
    sheet.clear();

    sheet.getRange("A1").setValue("DUALRADAR — SOURCE ANALYTICS").setFontSize(16).setFontWeight("bold");
    sheet.getRange("A2").setValue("Latest completed edition");
    sheet.getRange("B2").setValue(stats.edition);
    sheet.getRange("A3").setValue("Date");
    sheet.getRange("B3").setValue(stats.date);

    const kpis = [
      ["Feeds configured", stats.feedsConfigured], ["Feeds measured", stats.feedsMeasured],
      ["Feeds OK", stats.feedsOk], ["Feeds with errors", stats.feedsError],
      ["Feed items advertised", stats.advertisedItems],
      ["Valid RSS articles pre-dedup", stats.rawCount],
      ["Unique candidates", stats.uniqueCount], ["Duplicates removed", stats.duplicates],
      ["Selected stories", stats.selectedCount], ["Publishers represented", stats.publishersCount],
      ["Top publisher share", stats.topShare], ["Publisher concentration (HHI)", stats.hhi]
    ];
    sheet.getRange(5, 1, kpis.length, 2).setValues(kpis);
    sheet.getRange(5, 1, kpis.length, 1).setFontWeight("bold");
    sheet.getRange("B15").setNumberFormat("0.0%");
    sheet.getRange("B16").setNumberFormat("0.000");

    sheet.getRange("A19").setValue("Selected stories by article publisher").setFontWeight("bold");
    sheet.getRange("A20:B20").setValues([["Publisher", "Selected stories"]]).setFontWeight("bold");
    const publisherChartRows = (stats.sourceRows || [])
      .filter(row => Number(row[5]) > 0)
      .map(row => [row[3], row[5]]);
    if (publisherChartRows.length) {
      sheet.getRange(21, 1, publisherChartRows.length, 2).setValues(publisherChartRows);
      const pie = sheet.newChart().setChartType(Charts.ChartType.PIE)
        .addRange(sheet.getRange(20, 1, publisherChartRows.length + 1, 2))
        .setOption("title", "Selected stories by article publisher")
        .setPosition(5, 4, 0, 0).build();
      sheet.insertChart(pie);
    }

    sheet.getRange("H19").setValue("Valid candidates by RSS feed").setFontWeight("bold");
    sheet.getRange("H20:I20").setValues([["RSS feed", "Unique candidates"]]).setFontWeight("bold");
    const feedChartRows = (stats.feedRows || []).map(row => [row[3], row[10]]);
    if (feedChartRows.length) {
      sheet.getRange(21, 8, feedChartRows.length, 2).setValues(feedChartRows);
      const bar = sheet.newChart().setChartType(Charts.ChartType.BAR)
        .addRange(sheet.getRange(20, 8, feedChartRows.length + 1, 2))
        .setOption("title", "Unique candidates by RSS feed")
        .setPosition(22, 4, 0, 0).build();
      sheet.insertChart(bar);
    }

    desarHistorialDashboardDualRadar(sheet, dashboardHistory);
    refrescarGraficHistoricDashboardDualRadar(sheet, dashboardHistory);

    sheet.setFrozenRows(3);
    sheet.autoResizeColumns(1, 12);
    sheet.getRange("A17").setNote("HHI is the sum of squared publisher shares. A higher value means greater concentration in fewer publishers.");
    sheet.getRange("A18").setNote("Selected Stories stores all selected articles. Source Summary aggregates candidates and selected stories across the full recorded history; its per-edition ledger is kept in hidden columns.");
  }

  function obrirDashboardDualRadar() {
    const ss = obtenirFullEstadistiquesDualRadar();
    Logger.log("Obre el dashboard de DualRadar: " + ss.getUrl());
    return ss.getUrl();
  }
