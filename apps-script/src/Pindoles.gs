// SPDX-License-Identifier: MPL-2.0
  // =====================================================================
  // SISTEMA HÍBRID DE DIVERSITAT DE LA PÍNDOLA HISTÒRICA
  // - RNG extern: decideix període, regió i enfocament temàtic.
  // - Memòria persistent: evita repetir àmbits i proporciona títols anteriors a Gemini.
  // - Una sola crida editorial: no afegeix una segona crida d'API ni cap dependència de Sheets.
  // - Registre idempotent: la píndola només s'incorpora després de confirmar l'enviament.
  // =====================================================================

  function carregarHistorialPindolesHistorique() {
    const raw = PropertiesService.getScriptProperties().getProperty(DUALRADAR_HISTORY_FEATURE_PROPERTY);
    if (!raw) return [];
    try {
      const bytes = Utilities.base64Decode(raw);
      const json = Utilities.ungzip(Utilities.newBlob(bytes, "application/gzip", "dualradar-history.gz"))
        .getDataAsString("UTF-8");
      const parsed = JSON.parse(json);
      if (!parsed || parsed.schema_version !== 1 || !Array.isArray(parsed.entries)) {
        Logger.log("AVÍS: la memòria de píndoles històriques té un esquema invàlid; es farà servir una memòria buida.");
        return [];
      }
      return parsed.entries
        .filter(entry => entry && typeof entry.title === "string" && entry.title.trim())
        .slice(-DUALRADAR_HISTORY_FEATURE_MAX_ENTRIES);
    } catch (error) {
      Logger.log("AVÍS: no s'ha pogut llegir la memòria de píndoles històriques: " +
        missatgeErrorSenseSecrets(error));
      return [];
    }
  }

  function desarHistorialPindolesHistorique(entries) {
    const props = PropertiesService.getScriptProperties();
    let trimmed = (Array.isArray(entries) ? entries : []).slice(-DUALRADAR_HISTORY_FEATURE_MAX_ENTRIES);
    let encoded = "";

    // Compressió per conservar més edicions dins del límit de mida d'una Script Property.
    while (true) {
      const json = JSON.stringify({ schema_version: 1, entries: trimmed });
      const gzip = Utilities.gzip(Utilities.newBlob(json, "application/json", "dualradar-history.json"));
      encoded = Utilities.base64Encode(gzip.getBytes());
      if (encoded.length <= DUALRADAR_HISTORY_FEATURE_MAX_ENCODED_SIZE) break;
      if (!trimmed.length) {
        throw new Error("No s'ha pogut comprimir la memòria de píndoles dins del límit de Script Properties.");
      }
      trimmed.shift();
    }

    props.setProperty(DUALRADAR_HISTORY_FEATURE_PROPERTY, encoded);
    Logger.log("Memòria de píndoles històriques actualitzada: " + trimmed.length + " edicions conservades.");
  }

  function seleccionarAmbitPindolaHistorica(historial) {
    const entries = Array.isArray(historial) ? historial : [];
    const countsCombo = {};
    const countsPeriod = {};
    const countsRegion = {};
    const countsLens = {};

    entries.slice(-DUALRADAR_HISTORY_FEATURE_MAX_ENTRIES).forEach(entry => {
      if (!entry || !entry.assignment_key) return;
      const key = String(entry.assignment_key);
      countsCombo[key] = (countsCombo[key] || 0) + 1;
      if (entry.period_id) countsPeriod[entry.period_id] = (countsPeriod[entry.period_id] || 0) + 1;
      if (entry.region_id) countsRegion[entry.region_id] = (countsRegion[entry.region_id] || 0) + 1;
      if (entry.lens_id) countsLens[entry.lens_id] = (countsLens[entry.lens_id] || 0) + 1;
    });

    const options = [];
    DUALRADAR_HISTORY_PERIODS.forEach(period => {
      DUALRADAR_HISTORY_REGIONS.forEach(region => {
        DUALRADAR_HISTORY_LENSES.forEach(lens => {
          const assignmentKey = period.id + "-" + region.id + "-" + lens.id;
          // Prioritza combinacions mai utilitzades i, després, dimensions menys repetides.
          const score = (countsCombo[assignmentKey] || 0) * 1000 +
            (countsPeriod[period.id] || 0) * 10 +
            (countsRegion[region.id] || 0) * 8 +
            (countsLens[lens.id] || 0) * 5;
          options.push({
            assignment_key: assignmentKey,
            period_id: period.id,
            period: period.label,
            region_id: region.id,
            region: region.label,
            lens_id: lens.id,
            lens: lens.label,
            score: score
          });
        });
      });
    });

    const minScore = Math.min.apply(null, options.map(option => option.score));
    const leastUsed = options.filter(option => option.score === minScore);
    const selected = leastUsed[Math.floor(Math.random() * leastUsed.length)];
    selected.selected_at = new Date().toISOString();
    return selected;
  }

  function obtenirSignaturaPindolaHistorica(data) {
    const history = data && data.history ? data.history : {};
    const title = String(history.title_ca || "").replace(/\s+/g, " ").trim();
    const summary = String(history.summary_ca || "").replace(/\s+/g, " ").trim();
    const stop = new Set([
      "a", "al", "als", "amb", "aquell", "aquella", "aquest", "aquesta", "com", "contra", "de", "del", "dels", "des", "després", "durant", "el", "els", "en", "entre", "era", "eren", "es", "és", "esta", "està", "han", "ha", "i", "la", "les", "més", "mentre", "no", "per", "però", "que", "seu", "seva", "sobre", "també", "un", "una", "unes", "uns", "va", "van", "amb", "the", "and", "for", "from", "with", "that", "this", "was", "were", "have", "had"
    ]);
    const tokens = normalitzarTextNoticia(title + " " + summary).split(" ")
      .filter(token => token.length >= 4 && !stop.has(token));
    const unique = [];
    tokens.forEach(token => { if (unique.indexOf(token) === -1 && unique.length < 10) unique.push(token); });
    return { title: title, summary: summary, tags: unique.join(" ") };
  }

  function compararPossibleRepeticioPindola(title, historial) {
    const normalizedTitle = normalitzarTextNoticia(title);
    if (!normalizedTitle) return null;
    const titleTokens = new Set(normalizedTitle.split(" ").filter(token => token.length >= 4));
    let best = null;

    (Array.isArray(historial) ? historial : []).forEach(entry => {
      const previousTitle = normalitzarTextNoticia(entry && entry.title || "");
      if (!previousTitle) return;
      if (previousTitle === normalizedTitle) {
        best = { title: entry.title, similarity: 1 };
        return;
      }
      const previousTokens = new Set(previousTitle.split(" ").filter(token => token.length >= 4));
      const shared = Array.from(titleTokens).filter(token => previousTokens.has(token)).length;
      const union = new Set(Array.from(titleTokens).concat(Array.from(previousTokens))).size;
      const similarity = union ? shared / union : 0;
      if (similarity >= 0.65 && (!best || similarity > best.similarity)) {
        best = { title: entry.title, similarity: similarity };
      }
    });
    return best;
  }

  function actualitzarHistorialPindolaHistorica(checkpoint) {
    if (!checkpoint || !checkpoint.dades || !checkpoint.dades.history) return;
    const signature = obtenirSignaturaPindolaHistorica(checkpoint.dades);
    if (!signature.title) {
      Logger.log("AVÍS: no hi ha títol històric; no s'incorpora cap entrada a la memòria.");
      return;
    }

    const directriu = checkpoint.history_directive || {};
    const editionKey = String(checkpoint.date_key || clauDataActual()) + "_" +
      String(Number(checkpoint.numero_edicio) || "unknown");
    const entry = {
      date_key: String(checkpoint.date_key || clauDataActual()),
      edition_key: editionKey,
      assignment_key: String(directriu.assignment_key || ""),
      period_id: String(directriu.period_id || ""),
      period: String(directriu.period || ""),
      region_id: String(directriu.region_id || ""),
      region: String(directriu.region || ""),
      lens_id: String(directriu.lens_id || ""),
      lens: String(directriu.lens || ""),
      title: signature.title.slice(0, 150),
      summary: signature.summary.slice(0, 220),
      tags: signature.tags.slice(0, 120),
      recorded_at: new Date().toISOString()
    };

    const history = carregarHistorialPindolesHistorique();
    const existingIndex = history.findIndex(item => item && item.edition_key === editionKey);
    if (existingIndex >= 0) history[existingIndex] = entry;
    else history.push(entry);
    history.sort((a, b) => String(a.date_key || "").localeCompare(String(b.date_key || "")));
    desarHistorialPindolesHistorique(history);

    const repetition = compararPossibleRepeticioPindola(signature.title, history.filter(item => item.edition_key !== editionKey));
    if (repetition) {
      Logger.log("AVÍS EDITORIAL: possible proximitat amb una píndola anterior (" +
        repetition.similarity.toFixed(2) + "): " + repetition.title);
    }
  }
