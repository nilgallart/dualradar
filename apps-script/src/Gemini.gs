// SPDX-License-Identifier: MPL-2.0
  function generasResumAmbGemini(noticies, historialRecent, directriuHistoria, historialPindoles) {
    const apiKey = PropertiesService
      .getScriptProperties()
      .getProperty("GEMINI_API_KEY");
    if (!apiKey) {
      throw new Error(
        "Falta la propietat GEMINI_API_KEY."
      );
    }
    // Limitem la mida del contingut enviat a Gemini.
    const articles = noticies.map(
      (n, i) => ({
        id: i + 1,
        title: n.titol,
        source: nomFont(n.enllac),
        url: n.enllac,
        excerpt: String(n.resumFont || "").slice(0, 700)
      })
    );
    const instruccionsControlHistoria = construirInstruccionsControlHistoria(
      directriuHistoria,
      historialPindoles || []
    );

    const prompt = construirPromptEditorialPrivat(articles, historialRecent, instruccionsControlHistoria);
    // Construïm el payload de la petició (faltava en la versió anterior).
    const payload = {
      contents: [{
        parts: [{ text: prompt }]
      }],
      generationConfig: {
        responseMimeType: "application/json",
        maxOutputTokens: 12000
      }
    };
    const resultatEditorial = generarJSONGeminiAmbFallback(payload, apiKey, articles);
    const possibleRepeticio = compararPossibleRepeticioPindola(
      resultatEditorial && resultatEditorial.history ? resultatEditorial.history.title_ca : "",
      historialPindoles || []
    );
    if (possibleRepeticio) {
      Logger.log("AVÍS EDITORIAL: Gemini pot haver proposat una píndola similar a una d'anterior (" +
        possibleRepeticio.similarity.toFixed(2) + "): " + possibleRepeticio.title +
        ". Es conserva la generació per no bloquejar l'enviament.");
    }
    return resultatEditorial;
  }

  // Comprovacions editorials: eviten enviar seccions buides, massa curtes o en l'idioma equivocat.
  function comptarMarcadorsIdioma(text, idioma) {
    const paraules = String(text || "").toLowerCase().match(/[a-zà-öø-ÿ]+/g) || [];

    const set = idioma === "en" ? MARCADORS_ANGLES : MARCADORS_CATALA;
    return paraules.reduce((total, paraula) => total + (set.has(paraula) ? 1 : 0), 0);
  }

  function problemesQualitatBilingue(data) {
    const problemes = [];
    const stories = Array.isArray(data && data.stories) ? data.stories : [];
    if (!stories.length) return ["No hi ha notícies a validar."];

    stories.forEach((story, index) => {
      const n = index + 1;
      ["title_en", "summary_en", "title_ca", "summary_ca"].forEach(camp => {
        if (typeof story[camp] !== "string" || !story[camp].trim()) {
          problemes.push("Notícia " + n + ": camp buit " + camp + ".");
        }
      });

      const en = String(story.summary_en || "").trim();
      const ca = String(story.summary_ca || "").trim();
      const paraulesEn = comptarParaules(en);
      const paraulesCa = comptarParaules(ca);
      const paragrafsEn = en.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);

      if (paraulesEn < 120) problemes.push("Notícia " + n + ": summary_en massa curt (" + paraulesEn + " paraules; mínim 120).");
      if (paraulesCa < 55) problemes.push("Notícia " + n + ": summary_ca massa curt (" + paraulesCa + " paraules; mínim 55).");
      if (paragrafsEn.length < 2) problemes.push("Notícia " + n + ": summary_en no té dos paràgrafs.");

      const enMarks = comptarMarcadorsIdioma(en, "en");
      const caMarksEn = comptarMarcadorsIdioma(en, "ca");
      if (caMarksEn >= 5 && caMarksEn > enMarks * 1.15) {
        problemes.push("Notícia " + n + ": summary_en sembla estar escrit en català.");
      }

      const caMarks = comptarMarcadorsIdioma(ca, "ca");
      const enMarksCa = comptarMarcadorsIdioma(ca, "en");
      if (enMarksCa >= 6 && enMarksCa > caMarks * 1.6) {
        problemes.push("Notícia " + n + ": summary_ca sembla estar escrit en anglès.");
      }
    });

    return problemes;
  }

  function repararResumsBilingues(data, articles, apiKey, model, problemesInicials, deadlineMs) {
    const idsSeleccionats = (data.stories || []).map(s => Number(s.id));
    const evidencies = articles
      .filter(a => idsSeleccionats.indexOf(Number(a.id)) !== -1)
      .map(a => ({ id: a.id, title: a.title, source: a.source, excerpt: a.excerpt }));

    const repairPrompt = construirPromptReparacioBilinguePrivat(problemesInicials, evidencies, data);

    const url = urlGemini(model, apiKey);
    const response = fetchAmbReintents(url, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({
        contents: [{ parts: [{ text: repairPrompt }] }],
        generationConfig: { responseMimeType: "application/json", maxOutputTokens: 9000 }
      }),
      muteHttpExceptions: true
    }, 2, { deadlineMs: deadlineMs, timeoutSeconds: GEMINI_REQUEST_TIMEOUT_SECONDS });

    const responseText = response.getContentText();
    let result;
    try {
      result = JSON.parse(responseText);
    } catch (e) {
      throw new Error("La correcció bilingüe no ha retornat una resposta JSON vàlida: " + responseText.slice(0, 300));
    }
    const candidate = result.candidates && result.candidates[0];
    if (!candidate || !candidate.content || !candidate.content.parts) {
      throw new Error("Gemini no ha retornat contingut en intentar corregir els idiomes.");
    }
    if (candidate.finishReason === "MAX_TOKENS") {
      throw new Error("La correcció bilingüe ha arribat al límit de tokens.");
    }

    let repaired;
    try {
      repaired = JSON.parse(candidate.content.parts.map(p => p.text || "").join("").trim());
    } catch (e) {
      throw new Error("La correcció bilingüe no és JSON vàlid.");
    }
    if (!Array.isArray(repaired.stories) || repaired.stories.length !== data.stories.length) {
      throw new Error("La correcció bilingüe no ha retornat totes les notícies.");
    }

    data.stories = data.stories.map((original, index) => {
      const corrected = repaired.stories[index] || {};
      if (Number(corrected.id) !== Number(original.id)) {
        throw new Error("La correcció bilingüe ha alterat l'ordre o els ID de les notícies.");
      }
      return {
        id: original.id,
        title_en: String(corrected.title_en || original.title_en || ""),
        summary_en: String(corrected.summary_en || ""),
        title_ca: String(corrected.title_ca || original.title_ca || ""),
        summary_ca: String(corrected.summary_ca || ""),
        visual_tier: original.visual_tier
      };
    });
    return data;
  }

  // Prova models alternatius si un endpoint està temporalment saturat.
  function generarJSONGeminiAmbFallback(payload, apiKey, articles) {
    const models = GEMINI_MODELS;
    const errors = [];
    const deadlineMs = Date.now() + GEMINI_MAIN_DEADLINE_MS;
    let retryAfterSuggestedMs = 0;

    let hiHaErrorTemporal = false;
    for (const model of models) {
      try {
        const url =
          urlGemini(model, apiKey);
        const response = fetchAmbReintents(url, {
          method: "post",
          contentType: "application/json",
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        }, 3, { deadlineMs: deadlineMs, timeoutSeconds: GEMINI_REQUEST_TIMEOUT_SECONDS });
        const responseText = response.getContentText();
        let result;
        try {
          result = JSON.parse(responseText);
        } catch (e) {
          const err = new Error("Resposta JSON invàlida de Gemini: " + responseText.slice(0, 500));
          err.retryable = true;
          throw err;
        }
        const candidate = result.candidates && result.candidates[0];
        if (!candidate || !candidate.content || !candidate.content.parts) {
          const err = new Error(
            "Gemini no ha retornat contingut utilitzable: " + responseText.slice(0, 500)
          );
          err.retryable = true;
          throw err;
        }
        const finishReason = candidate.finishReason || "UNKNOWN";
        const usage = result.usageMetadata || {};
        Logger.log("Model Gemini utilitzat: " + model);
        Logger.log("Gemini finishReason: " + finishReason);
        Logger.log("Tokens de sortida: " + (usage.candidatesTokenCount || "no disponible"));
        if (finishReason === "MAX_TOKENS") {
          const err = new Error(
            "Gemini ha arribat al límit de tokens. La resposta no s'enviarà incompleta."
          );
          err.retryable = true;
          throw err;
        }
        const rawText = candidate.content.parts.map(p => p.text || "").join("").trim();
        let data;
        try {
          data = JSON.parse(rawText);
        } catch (e) {
          const err = new Error(
            "La resposta de Gemini no és un JSON complet. Motiu de finalització: " + finishReason
          );
          err.retryable = true;
          throw err;
        }
        if (!Array.isArray(data.stories) ||
            !Array.isArray(data.executive_ca) ||
            !data.history ||
            !data.outlook || !Array.isArray(data.outlook.confirmed_ca) || !Array.isArray(data.outlook.scenarios_ca)) {
          const err = new Error("La resposta de Gemini no té l'estructura esperada.");
          err.retryable = true;
          throw err;
        }
        const validIds = articles.map(a => String(a.id));
        const usedIds = [];
        data.stories = data.stories.filter(story => {
          const id = String(Number(story.id));
          if (!validIds.includes(id) || usedIds.includes(id)) return false;
          usedIds.push(id);
          story.id = Number(id);
          return true;
        }).slice(0, 7);
        if (data.stories.length < 5) {
          const err = new Error(
            "Gemini ha seleccionat menys de cinc notícies vàlides. No s'ha enviat el correu."
          );
          err.retryable = true;
          throw err;
        }
        data.stories.forEach((story, index) => {

          const tierEsperat = index === 0 ? "lead" : (index <= 2 ? "prominent" : "standard");

          if (["lead", "prominent", "standard"].indexOf(story.visual_tier) === -1) {

            story.visual_tier = tierEsperat;

          }

        });

        let problemesEditorials = problemesQualitatBilingue(data);
        if (problemesEditorials.length) {
          Logger.log("S'han detectat problemes bilingües; s'intenta corregir: " + problemesEditorials.join(" | "));
          try {
            data = repararResumsBilingues(data, articles, apiKey, model, problemesEditorials, deadlineMs);
          } catch (errorReparacio) {
            if (errorReparacio.retryable !== false) errorReparacio.retryable = true;
            throw errorReparacio;
          }
          problemesEditorials = problemesQualitatBilingue(data);
        }
        if (problemesEditorials.length) {
          const err = new Error("La resposta continua tenint problemes de llengua o extensió; no s'enviarà un correu defectuós. " + problemesEditorials.join(" | "));
          err.retryable = true;
          throw err;
        }

        data.reading_time_min = calcularTempsLectura(data);
        return data;
      } catch (e) {
        const message = missatgeErrorSenseSecrets(e);
        if (esErrorTemporalGemini(e, message)) {
          hiHaErrorTemporal = true;
        }
        errors.push(model + ": " + message);
        retryAfterSuggestedMs = Math.max(retryAfterSuggestedMs, Number(e.retryAfterMs) || 0);
        const serverWaitMs = Number(e.retryAfterMs) || 0;
        if (serverWaitMs > 0) {
          const remainingMs = deadlineMs - Date.now();
          if (serverWaitMs + 5000 >= remainingMs) {
            const deferredError = new Error("Cal ajornar la petició fins que hagi transcorregut Retry-After.");
            deferredError.retryable = true;
            deferredError.retryAfterMs = serverWaitMs;
            throw deferredError;
          }
          Logger.log("Respectant Retry-After abans de provar el següent model: " + Math.ceil(serverWaitMs / 1000) + " s.");
          Utilities.sleep(serverWaitMs);
        }
        Logger.log("Model " + model + " ha fallat: " + message);
        // 404 pot indicar que aquest model no està disponible per al compte.
        // Els errors temporals també permeten provar el model següent.
        if (e.retryable === false && !/HTTP[^\n]*\b404\b|\b404\b/.test(message)) {
          if (ERROR_CREDENCIALS.test(message)) {
            e.retryable = false;
            throw e;
          }
          e.retryable = hiHaErrorTemporal || false;
          throw e;
        }
      }
    }
    const error = new Error(
      "Tots els models Gemini han fallat. " + errors.join(" || ")
    );
    error.retryable = hiHaErrorTemporal || errors.some(x => /JSON|contingut utilitzable|estructura esperada|menys de cinc|correcció bilingüe|notícies/i.test(x)) ||
      !errors.length || errors.some(x => !/\b404\b/.test(x));
    error.retryAfterMs = retryAfterSuggestedMs;
    throw error;
  }

  function esErrorTemporalGemini(error, messageOverride) {
    const message = String(messageOverride || missatgeErrorSenseSecrets(error));
    return !!(error && error.retryable === true) ||
      /\b(408|425|429|500|502|503|504)\b|timeout|timed out|timedout|time limit|tiempo de espera|tiempo agotado|se agot[oó] el tiempo|connection|connexió|network|dns|unknown host|unreachable|address unavailable|fetch failed|socket|temporar|service unavailable/i.test(message);
  }

  function obtenirRetryAfterMs(response) {
    if (!response) return 0;
    try {
      const headers = response.getAllHeaders() || {};
      let retryAfter = null;
      Object.keys(headers).some(key => {
        if (key.toLowerCase() === "retry-after") {
          retryAfter = headers[key];
          return true;
        }
        return false;
      });
      if (retryAfter == null) return 0;

      const numeric = Number(retryAfter);
      if (Number.isFinite(numeric) && numeric > 0) return numeric * 1000;
      const dateMs = Date.parse(String(retryAfter));
      return Number.isFinite(dateMs) ? Math.max(0, dateMs - Date.now()) : 0;
    } catch (e) {
      return 0;
    }
  }

const MARCADORS_ANGLES = new Set([
      "the", "and", "of", "to", "in", "for", "on", "that", "with", "as", "by", "from",
      "has", "have", "had", "was", "were", "will", "its", "are", "this", "their", "which",
      "said", "after", "before", "amid", "than", "but", "also", "according", "while", "would",
      "could", "should", "officials", "government", "between", "over", "under", "more", "not"
    ]);

const MARCADORS_CATALA = new Set([
      "els", "les", "una", "unes", "dels", "del", "per", "amb", "que", "aquest", "aquesta",
      "aquests", "aquestes", "han", "ha", "estat", "davant", "segons", "entre", "sobre", "però",
      "també", "després", "durant", "contra", "mentre", "serà", "són", "seu", "seva", "seves",
      "govern", "més", "perquè", "als", "al", "és", "quan", "van", "era", "eren", "això", "de", "la", "el", "lo",
      "aquestes", "com", "sota", "fins", "cap", "pel", "pels", "aquesta", "aquest", "següent",
      "d'una", "dels", "nova", "nous", "noves", "l'ajuntament", "l'empresa", "ciutat", "país",
      "conflicte", "guerra", "atacs", "proposa", "obliguen", "haurien", "mentre"
    ]);

function urlGemini(model, apiKey) {
    return "https://generativelanguage.googleapis.com/v1beta/models/" +
      model + ":generateContent?key=" + encodeURIComponent(apiKey);
  }
