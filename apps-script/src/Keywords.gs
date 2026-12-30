// SPDX-License-Identifier: MPL-2.0
  // =====================================================================
  // GENERACIÓ ROBUSTA DE KEYWORDS DE CAPÇALERA
  // La capçalera és auxiliar: cap incidència de Gemini no ha d'impedir enviar
  // el butlletí. Si Gemini no respon, s'extreuen temes del contingut real.
  // =====================================================================

  function generarTitularParaulesClau(data) {
    const stories = data && Array.isArray(data.stories) ? data.stories : [];
    if (!stories.length) {
      Logger.log("AVÍS: no hi ha històries per construir les keywords; s'apliquen els defaults.");
      return DEFAULT_KEYWORDS.slice();
    }

    const articlesSeleccionats = stories.map((story, index) => ({
      position: index + 1,
      title_en: String(story.title_en || ""),
      summary_en: String(story.summary_en || "").slice(0, 1200),
      title_ca: String(story.title_ca || ""),
      summary_ca: String(story.summary_ca || "").slice(0, 500)
    }));

    // Fallback local preparat abans de qualsevol petició: una API fora de servei
    // no pot deixar la capçalera buida ni bloquejar l'enviament.
    const fallbackLocal = function() {
      try {
        const result = completarKeywordsAmbDefaults([], articlesSeleccionats);
        return Array.isArray(result) && result.length === 5 ? result : DEFAULT_KEYWORDS.slice();
      } catch (fallbackError) {
        Logger.log("AVÍS: també ha fallat l'extracció local de keywords: " +
          missatgeErrorSenseSecrets(fallbackError));
        return DEFAULT_KEYWORDS.slice();
      }
    };

    const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
    if (!apiKey) {
      const fallback = fallbackLocal();
      Logger.log("AVÍS: falta GEMINI_API_KEY; capçalera calculada localment: " + fallback.join(" · "));
      return fallback;
    }

    const prompt = construirPromptKeywordsPrivat(articlesSeleccionats);

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.15,
        maxOutputTokens: 512
      }
    };

    const errors = [];
    const deadlineMs = Date.now() + GEMINI_KEYWORD_DEADLINE_MS;

    for (let modelIndex = 0; modelIndex < GEMINI_KEYWORD_MODELS.length; modelIndex++) {
      const modelConfig = GEMINI_KEYWORD_MODELS[modelIndex];
      const model = modelConfig.id;
      if (Date.now() >= deadlineMs - 5000) break;

      try {
        const modelPayload = JSON.parse(JSON.stringify(payload));
        if (modelConfig.thinkingLevel) {
          modelPayload.generationConfig.thinkingConfig = {
            thinkingLevel: modelConfig.thinkingLevel
          };
        }

        const url = urlGemini(model, apiKey);
        const response = fetchAmbReintents(url, {
          method: "post",
          contentType: "application/json",
          payload: JSON.stringify(modelPayload),
          muteHttpExceptions: true
        }, modelConfig.attempts, {
          deadlineMs: deadlineMs,
          timeoutSeconds: modelConfig.timeoutSeconds,
          baseDelayMs: 900,
          maxDelayMs: 3500
        });

        let envelope;
        try {
          envelope = JSON.parse(response.getContentText());
        } catch (parseError) {
          const err = new Error("La resposta HTTP de Gemini no conté JSON vàlid.");
          err.retryable = true;
          throw err;
        }

        const candidate = envelope && envelope.candidates && envelope.candidates[0];
        if (!candidate) {
          const reason = envelope && envelope.promptFeedback && envelope.promptFeedback.blockReason
            ? String(envelope.promptFeedback.blockReason)
            : "resposta sense candidat";
          const err = new Error("Gemini no ha retornat cap candidat utilitzable (" + reason + ").");
          err.retryable = true;
          throw err;
        }
        if (candidate.finishReason === "MAX_TOKENS") {
          const err = new Error("Gemini ha truncat la resposta de keywords per límit de tokens.");
          err.retryable = true;
          throw err;
        }
        if (!candidate.content || !Array.isArray(candidate.content.parts)) {
          const err = new Error("Gemini ha retornat un candidat sense contingut textual.");
          err.retryable = true;
          throw err;
        }

        const rawText = candidate.content.parts
          .map(part => part && typeof part.text === "string" ? part.text : "")
          .join("")
          .trim()
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "")
          .trim();

        let generated = parsejarRespostaKeywords(rawText);

        // Admet també una resposta que retorni directament l'array.
        if (Array.isArray(generated)) generated = { keywords: generated };
        const generatedValues = generated && Array.isArray(generated.keywords)
          ? generated.keywords
          : (generated && Array.isArray(generated.KEYWORDS) ? generated.KEYWORDS : null);
        if (!generatedValues) {
          const err = new Error("La resposta de Gemini no conté un array de keywords.");
          err.retryable = true;
          throw err;
        }

        const validKeywords = validarKeywordsAngleses(generatedValues);
        if (!validKeywords.length) {
          const err = new Error("Gemini no ha retornat cap keyword anglesa vàlida.");
          err.retryable = true;
          throw err;
        }

        // Les cinc categories editorials són un últim recurs, no una capçalera
        // satisfactòria: es conserven les keywords específiques i es completa localment.
        const keywordsEspecifiques = validKeywords.filter(keyword =>
          DEFAULT_KEYWORDS.indexOf(keyword) === -1
        );
        const completed = completarKeywordsAmbDefaults(keywordsEspecifiques, articlesSeleccionats);
        if (!Array.isArray(completed) || completed.length !== 5 ||
            validarKeywordsAngleses(completed).length !== 5) {
          const err = new Error("No s'ha pogut validar una capçalera de cinc keywords.");
          err.retryable = true;
          throw err;
        }

        Logger.log("Keywords de capçalera generades amb " + model + " (" +
          validKeywords.length + "/5 validades directament): " + completed.join(" · "));
        return completed;
      } catch (error) {
        const message = missatgeErrorSenseSecrets(error);
        errors.push(model + ": " + message);
        Logger.log("Extracció de keywords fallida amb " + model + ": " + message);

        // Respecta Retry-After; no bloqueja la resta del correu si cal esperar massa.
        const retryAfterMs = Number(error && error.retryAfterMs) || 0;
        if (retryAfterMs > 0) {
          if (Date.now() + retryAfterMs + 5000 >= deadlineMs) break;
          Utilities.sleep(retryAfterMs);
        }

        // Els errors permanents de credencial o payload no milloren canviant de model.
        // 404 sí que permet provar una alternativa disponible per al projecte.
        if (error && error.retryable === false && !/\b404\b/.test(message)) break;
      }
    }

    const fallback = fallbackLocal();
    Logger.log("AVÍS: Gemini no ha pogut generar les keywords. " +
      (errors.join(" || ") || "S'ha exhaurit el pressupost de temps") +
      ". S'utilitza l'extracció local contextual: " + fallback.join(" · "));
    return fallback;
  }

  function validarKeywordsAngleses(values) {
    const generiques = new Set([
      "news", "world", "global", "today", "daily", "briefing", "latest",
      "updates", "current affairs", "breaking news", "dualradar"
    ]);
    const termesNoAnglesos = new Set([
      "economia", "política", "politica", "govern", "guerra", "eleccions",
      "elecciones", "xina", "medi ambient", "canvi climàtic", "canvi climatic",
      "intel·ligència artificial", "inteligencia artificial", "societat", "tecnologia",
      "ciència", "ciencia", "conflicte", "conflicto", "comerç", "comercio",
      "drets humans", "salut", "educació", "educacion", "món", "mundo",
      "noticies", "noticia", "noticias", "notícia", "politica exterior", "eleccio", "eleccions"
    ]);
    const functionWords = new Set([
      "the", "a", "an", "of", "and", "or", "but", "in", "on", "at", "to", "for", "from", "by", "with", "without", "as", "into", "over", "under",
      "els", "les", "una", "dels", "del", "amb", "per", "que", "unas", "los", "las", "para", "con", "guerra", "elecciones"
    ]);
    const keywords = [];
    const normalized = [];

    (Array.isArray(values) ? values : []).forEach(value => {
      if (keywords.length >= 5 || typeof value !== "string") return;

      const keyword = value
        .replace(/[·•,;|]+/g, " ")
        .replace(/[^\p{L}\p{N}&'’\- ]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toUpperCase();
      if (!keyword) return;

      const norm = keyword.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const words = norm.split(/\s+/);
      if (!/[a-z]/.test(norm) || words.length < 1 || words.length > 2 ||
          generiques.has(norm) || termesNoAnglesos.has(norm) ||
          words.some(word => functionWords.has(word))) return;

      const overlaps = normalized.some(existing => {
        if (existing === norm) return true;
        const a = new Set(existing.split(/\s+/));
        const b = new Set(words);
        const shared = Array.from(a).filter(word => b.has(word)).length;
        const union = new Set(Array.from(a).concat(Array.from(b))).size;
        return union > 0 && shared / union >= 0.8;
      });
      if (overlaps) return;

      keywords.push(keyword);
      normalized.push(norm);
    });

    return keywords;
  }

  // Extracció local determinista a partir dels titulars i resums EN/CA.
  // Els titulars pesen més; només s'accepten termes amb context editorial real.
  function extreureKeywordsLocals(articlesSeleccionats, keywordsExistents) {
    const stopWords = new Set([
      "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "while", "where", "what", "which", "who", "whom", "whose",
      "to", "of", "in", "on", "at", "by", "for", "from", "with", "without", "about", "as", "into", "onto", "over", "under", "between", "through", "during", "before", "after", "above", "below",
      "is", "am", "are", "was", "were", "be", "been", "being", "do", "does", "did", "have", "has", "had", "having", "can", "could", "may", "might", "must", "shall", "should", "will", "would",
      "this", "that", "these", "those", "it", "its", "they", "them", "their", "theirs", "he", "him", "his", "she", "her", "hers", "we", "us", "our", "you", "your", "i", "me", "my",
      "not", "no", "nor", "so", "too", "very", "also", "just", "than", "such", "only", "own", "same", "both", "each", "every", "all", "any", "some", "many", "much", "more", "most", "less", "few",
      "said", "says", "say", "according", "report", "reports", "reported", "new", "news", "latest", "breaking", "daily", "today", "yesterday", "tomorrow",
      "world", "global", "international", "national", "major", "key", "could", "would", "should", "amid", "across", "around", "since", "following", "former", "current",
      "people", "person", "official", "officials", "government", "governments", "minister", "ministers", "president", "presidents", "leader", "leaders", "country", "countries", "state", "states", "city", "cities",
      "year", "years", "week", "weeks", "month", "months", "day", "days", "time", "times", "first", "last", "next", "one", "two", "three", "four", "five", "number", "several", "newly",
      "agree", "agrees", "agreed", "announce", "announces", "announced", "hold", "holds", "held", "advance", "advances", "advanced", "warn", "warns", "warned", "discuss", "discusses", "discussed",
      "spark", "sparks", "sparked", "worsen", "worsens", "worsening", "remain", "remains", "remained", "rise", "rises", "rising", "fall", "falls", "falling", "move", "moves", "moving", "seek", "seeks", "seeking", "call", "calls", "called",
      "urge", "urges", "urged", "begin", "begins", "began", "launch", "launches", "launched", "plan", "plans", "planned", "set", "sets", "setting", "near", "tense", "renewed", "eastern", "western", "northern", "southern",
      "themselves", "there", "here", "their", "whose", "because", "however", "therefore", "whether", "while", "afterwards", "meanwhile", "per cent", "percent", "percentages",
      "campaign", "campaigns", "focus", "focuses", "focused", "face", "faces", "facing", "grow", "grows", "growing", "continue", "continues", "continued", "resume", "resumes", "resumed", "remain", "remains", "remained", "hold", "holds", "held", "talks", "discuss", "discusses", "discussed", "debate", "debates", "debated", "seek", "seeks", "seeking", "plan", "plans", "planned", "call", "calls", "called", "target", "targets", "targeting", "warn", "warns", "warned", "concern", "concerns", "concerned", "amid", "renew", "renews", "renewed",
      "els", "les", "una", "unes", "dels", "del", "per", "amb", "que", "aquest", "aquesta", "aquests", "aquestes", "han", "ha", "estat", "davant", "segons", "entre", "sobre", "però", "també", "després", "durant", "contra", "mentre", "serà", "són", "seu", "seva", "seves", "més", "perquè", "als", "al", "és", "quan", "van", "era", "eren", "això", "de", "la", "el", "lo", "com", "sota", "fins", "cap", "pel", "pels", "següent", "nova", "nous", "noves", "ciutat", "país", "món",
      "los", "las", "una", "unos", "unas", "para", "con", "por", "del", "desde", "hasta", "sobre", "entre", "tras", "durante", "este", "esta", "estos", "estas", "ese", "esa", "esos", "esas", "como", "porque", "pero", "tambien", "despues", "gobierno", "presidente", "ministro", "pais", "mundo", "ciudad"
    ]);
    const allowedShort = new Set(["ai", "eu", "un", "uae", "nato", "g7", "g20", "imf", "ecb", "fed", "cop"]);
    const candidates = Object.create(null);

    function tokenInfo(original) {
      const normalized = String(original || "").normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const clean = normalized.replace(/[^a-z0-9]/g, "");
      if (!clean || /^\d+$/.test(clean) || stopWords.has(clean)) return null;
      if (clean.length < 3 && !allowedShort.has(clean)) return null;
      return { original: String(original).replace(/[’']/g, ""), normalized: clean };
    }

    function addCandidate(tokens, docIndex, isTitle) {
      if (!tokens.length) return;
      const term = tokens.map(token => token.original).join(" ").trim();
      const key = tokens.map(token => token.normalized).join(" ");
      if (!key || key.length < 2) return;
      if (!candidates[key]) {
        candidates[key] = { term: term, key: key, wordCount: tokens.length, titleDocs: {}, summaryDocs: {} };
      }
      if (isTitle) candidates[key].titleDocs[docIndex] = true;
      else candidates[key].summaryDocs[docIndex] = true;
    }

    (articlesSeleccionats || []).forEach((article, docIndex) => {
      const title = String(article.title_en || article.title_ca || "");
      const summary = String(article.summary_en || article.summary_ca || "").slice(0, 1200);

      function processText(value, isTitle) {
        const rawTokens = String(value || "").match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || [];
        const tokens = rawTokens.map(tokenInfo);
        for (let i = 0; i < tokens.length; i++) {
          const current = tokens[i];
          if (!current) continue;
          addCandidate([current], docIndex, isTitle);
          if (i + 1 < tokens.length && tokens[i + 1]) {
            addCandidate([current, tokens[i + 1]], docIndex, isTitle);
          }
        }
      }

      processText(title, true);
      processText(summary, false);
    });

    const existing = (keywordsExistents || []).map(keyword =>
      String(keyword || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
    ).filter(Boolean);

    function phraseTokens(value) {
      return new Set(String(value || "").split(/\s+/).filter(Boolean));
    }
    function conflicts(candidateKey, otherKey) {
      const a = phraseTokens(candidateKey);
      const b = phraseTokens(otherKey);
      const shared = Array.from(a).filter(word => b.has(word)).length;
      if (!shared) return false;
      // Evitem sinònims literals i la versió curta d'una expressió ja seleccionada,
      // però no rebutgem dues entitats diferents només perquè comparteixen un mot.
      if (shared === Math.min(a.size, b.size)) return true;
      const union = new Set(Array.from(a).concat(Array.from(b))).size;
      return union > 0 && shared / union >= 0.8;
    }

    return Object.keys(candidates).map(key => {
      const item = candidates[key];
      const titleCount = Object.keys(item.titleDocs).length;
      const summaryCount = Object.keys(item.summaryDocs).length;
      const score = titleCount * 6 + summaryCount * 0.8 + (item.wordCount === 2 ? 12 : 0);
      return Object.assign({}, item, { score: score, titleCount: titleCount, summaryCount: summaryCount });
    }).filter(item => item.titleCount > 0 || (item.wordCount === 2 && item.summaryCount > 0))
      .sort((a, b) => b.score - a.score || b.wordCount - a.wordCount || b.titleCount - a.titleCount || a.key.localeCompare(b.key))
      .reduce((selected, item) => {
        if (selected.length >= 5) return selected;
        if (existing.some(keyword => conflicts(item.key, keyword))) return selected;
        if (selected.some(current => conflicts(item.key, current.key))) return selected;
        const validated = validarKeywordsAngleses([item.term]);
        if (!validated.length) return selected;
        selected.push({ key: item.key, term: validated[0] });
        return selected;
      }, [])
      .map(item => item.term);
  }

  function completarKeywordsAmbDefaults(keywords, articlesSeleccionats) {
    const result = validarKeywordsAngleses(Array.isArray(keywords) ? keywords : []).slice(0, 5);
    if (result.length >= 5) return result.slice(0, 5);

    // Primer: temes específics extrets dels titulars i resums de l'edició.
    const keywordsLocals = extreureKeywordsLocals(articlesSeleccionats || [], result);
    keywordsLocals.forEach(keyword => {
      if (result.length < 5 && !validarKeywordsAngleses(result.concat([keyword])).slice(0, 5).includes(keyword)) {
        // La validació conjunta també detecta duplicats entre keywords existents i noves.
        return;
      }
      if (result.length < 5) result.push(keyword);
    });
    if (result.length >= 5) return result.slice(0, 5);

    // Segon: categories editorials puntuades segons la presència real al contingut.
    const text = (articlesSeleccionats || []).map(article => [
      article.title_en, article.summary_en, article.title_ca, article.summary_ca
    ].join(" ")).join(" ").toLowerCase();

    const regles = {
      GEOPOLITICS: /\b(war|wars|conflict|conflicts|invasion|military|missile|ceasefire|diplomacy|diplomatic|sanctions|nato|ukraine|russia|gaza|israel|palestine|iran|syria|territory|geopolitical|foreign policy)\b/gi,
      ECONOMY: /\b(economy|economic|inflation|interest rates|gdp|trade|tariff|tariffs|market|markets|bank|banks|debt|budget|employment|unemployment|currency|stocks|investment|exports|imports|fiscal)\b/gi,
      POLITICS: /\b(election|elections|government|parliament|president|minister|prime minister|political|politics|vote|voting|coalition|legislation|lawmakers|democracy|party|parties|referendum)\b/gi,
      TECHNOLOGY: /\b(technology|tech|artificial intelligence|\bai\b|machine learning|semiconductor|semiconductors|chip|chips|cybersecurity|cyber|software|robot|robotics|digital|algorithm|data centre|data center)\b/gi,
      SOCIETY: /\b(society|social|health|healthcare|hospital|education|school|university|migration|migrant|refugee|rights|human rights|protest|protests|population|housing|crime|culture|community|labour|labor)\b/gi
    };

    const rankedDefaults = DEFAULT_KEYWORDS.map((keyword, index) => ({
      keyword: keyword,
      score: (text.match(regles[keyword]) || []).length,
      order: index
    })).sort((a, b) => b.score - a.score || a.order - b.order);

    for (const candidate of rankedDefaults) {
      if (result.length >= 5) break;
      if (candidate.score > 0 && result.indexOf(candidate.keyword) === -1) result.push(candidate.keyword);
    }
    for (const keyword of DEFAULT_KEYWORDS) {
      if (result.length >= 5) break;
      if (result.indexOf(keyword) === -1) result.push(keyword);
    }
    return result.slice(0, 5);
  }

// Recupera JSON encara que el model hi hagi afegit text exterior.
  function parsejarRespostaKeywords(rawText) {
    const retallar = (obre, tanca) => {
      const inici = rawText.indexOf(obre), fi = rawText.lastIndexOf(tanca);
      return inici >= 0 && fi > inici ? rawText.slice(inici, fi + 1) : null;
    };
    try { return JSON.parse(rawText); } catch (ignored) {}
    const objecte = retallar("{", "}");
    if (objecte) { try { return JSON.parse(objecte); } catch (ignored) {} }
    const llista = retallar("[", "]");
    if (llista) { try { return { keywords: JSON.parse(llista) }; } catch (ignored) {} }
    throw new Error("Gemini no ha retornat keywords en JSON recuperable.");
  }
