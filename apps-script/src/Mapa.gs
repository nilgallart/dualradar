// SPDX-License-Identifier: MPL-2.0
  // =====================================================================
  // DUALRADAR NEWS MAP
  // La selecció de països/llocs la fa Gemini a partir de la notícia i la font RSS.
  // La geocodificació es fa amb Apps Script; la imatge final la renderitza el generador Python original via Cloud Run.
  // Cada story_id conserva l'ID de l'article RSS; story_number correspon al número
  // visible (01, 02, ...) de les targetes de notícies del correu.
  // =====================================================================

  function generarDadesMapaNoticiesGemini(stories, noticies) {
    if (!Array.isArray(stories) || !stories.length) {
      throw new Error("No hi ha notícies per assignar al mapa.");
    }

    const apiKey = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
    if (!apiKey) throw new Error("Falta la propietat GEMINI_API_KEY per seleccionar les ubicacions del mapa.");

    const evidencies = stories.map((story, index) => {
      const storyId = Number(story.id);
      if (!Number.isInteger(storyId) || storyId < 1) {
        throw new Error("Una notícia té un ID invàlid i no es pot associar al mapa.");
      }
      const article = noticies[storyId - 1] || {};
      return {
        id: storyId,
        title: String(story.title_en || story.title_ca || "").slice(0, 250),
        summary: String(story.summary_en || story.summary_ca || "").slice(0, 1800),
        source_headline: String(article.titol || "").slice(0, 300),
        source_excerpt: String(article.resumFont || "").slice(0, 800),
        display_order: index + 1
      };
    });

    const prompt = construirPromptMapaPrivat(evidencies);

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.1,
        maxOutputTokens: 3500
      }
    };

    const deadlineMs = Date.now() + DUALRADAR_MAP_GEMINI_DEADLINE_MS;
    let lastError = null;

    for (let i = 0; i < GEMINI_MODELS.length; i++) {
      const model = GEMINI_MODELS[i];
      const url = urlGemini(model, apiKey);

      try {
        const response = fetchAmbReintents(url, {
          method: "post",
          contentType: "application/json",
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        }, 2, {
          deadlineMs: deadlineMs,
          timeoutSeconds: DUALRADAR_MAP_GEMINI_TIMEOUT_SECONDS,
          baseDelayMs: 1200,
          maxDelayMs: 10000
        });

        let envelope;
        try {
          envelope = JSON.parse(response.getContentText());
        } catch (parseError) {
          throw new Error("La resposta de Gemini per al mapa no és JSON vàlid.");
        }

        const candidate = envelope.candidates && envelope.candidates[0];
        if (!candidate || !candidate.content || !Array.isArray(candidate.content.parts)) {
          throw new Error("Gemini no ha retornat les ubicacions del mapa.");
        }
        if (candidate.finishReason === "MAX_TOKENS") {
          throw new Error("Gemini ha truncat la resposta de les ubicacions del mapa.");
        }

        const rawText = candidate.content.parts.map(part => part.text || "").join("").trim();
        let parsed;
        try {
          parsed = JSON.parse(rawText);
        } catch (parseError) {
          throw new Error("La resposta de Gemini per a les ubicacions no és JSON complet.");
        }

        return geocodificarAssignacionsMapa(parsed, stories);
      } catch (error) {
        lastError = error;
        const safeMessage = missatgeErrorSenseSecrets(error);
        Logger.log("Model geogràfic " + model + " no disponible o resposta invàlida: " + safeMessage);

        if (ERROR_CREDENCIALS.test(safeMessage)) {
          throw error;
        }
        if (Date.now() + 7000 >= deadlineMs) break;
      }
    }

    throw new Error("No s'han pogut seleccionar les ubicacions del mapa. " +
      (lastError ? missatgeErrorSenseSecrets(lastError) : "No hi ha resposta de Gemini."));
  }

  function geocodificarAssignacionsMapa(resultatGemini, stories) {
    if (!resultatGemini || !Array.isArray(resultatGemini.stories)) {
      throw new Error("La resposta geogràfica no conté l'array stories.");
    }

    const storiesEsperades = {};
    stories.forEach((story, index) => {
      const id = Number(story.id);
      if (!Number.isInteger(id) || id < 1 || storiesEsperades[String(id)]) {
        throw new Error("Els IDs de les notícies no són vàlids o no són únics.");
      }
      storiesEsperades[String(id)] = { number: index + 1, story: story };
    });

    const assignacions = {};
    resultatGemini.stories.forEach(item => {
      const id = Number(item && item.id);
      const key = String(id);
      if (!storiesEsperades[key]) {
        throw new Error("Gemini ha retornat un ID de notícia que no existeix: " + key);
      }
      if (assignacions[key]) {
        throw new Error("Gemini ha duplicat l'ID de notícia " + key + " en les ubicacions.");
      }
      if (!Array.isArray(item.locations) || !item.locations.length) {
        throw new Error("La notícia " + key + " no té cap ubicació assignada.");
      }

      const seen = {};
      const locations = [];
      (item.locations || []).forEach(location => {
        if (locations.length >= DUALRADAR_MAP_MAX_LOCATIONS_PER_STORY) return;
        const country = String(location && location.country || "").trim();
        let place = String(location && location.place || "").trim();
        if (!country) return;
        if (!place) place = country;
        const dedupKey = normalitzarTextNoticia(place + " " + country);
        if (seen[dedupKey]) return;
        seen[dedupKey] = true;
        locations.push({
          place: place.slice(0, 120),
          country: country.slice(0, 120),
          relation: String(location.relation || "most_affected")
        });
      });

      if (!locations.length) {
        throw new Error("La notícia " + key + " no té cap país vàlid.");
      }
      assignacions[key] = locations;
    });

    const idsEsperats = Object.keys(storiesEsperades);
    if (Object.keys(assignacions).length !== idsEsperats.length) {
      throw new Error("La resposta geogràfica no cobreix totes les notícies seleccionades.");
    }

    const geocoder = Maps.newGeocoder().setLanguage("en");
    const geocodeCache = {};
    const punts = [];

    stories.forEach((story, index) => {
      const storyId = Number(story.id);
      const locations = assignacions[String(storyId)];
      locations.forEach(location => {
        const query = normalitzarTextNoticia(location.place) === normalitzarTextNoticia(location.country)
          ? location.country
          : location.place + ", " + location.country;

        let coordinates = geocodeCache[normalitzarTextNoticia(query)];
        if (!coordinates) {
          coordinates = geocodificarUnaUbicacioMapa(geocoder, query);
        }
        if (!coordinates) {
          // Si no es resol el lloc concret, es prova el país com a alternativa segura.
          const countryKey = normalitzarTextNoticia(location.country);
          coordinates = geocodeCache[countryKey] || geocodificarUnaUbicacioMapa(geocoder, location.country);
          if (coordinates) geocodeCache[countryKey] = coordinates;
        }
        if (!coordinates) {
          throw new Error("No s'ha pogut geocodificar " + location.place + ", " + location.country + ".");
        }
        geocodeCache[normalitzarTextNoticia(query)] = coordinates;

        punts.push({
          story_id: storyId,
          story_number: index + 1,
          place: location.place,
          country: location.country,
          relation: location.relation,
          lat: coordinates.lat,
          lng: coordinates.lng
        });
      });
    });

    if (punts.length > DUALRADAR_MAP_MAX_TOTAL_LOCATIONS) {
      throw new Error("El nombre d'ubicacions supera el límit segur del mapa estàtic.");
    }
    if (!validarDadesMapaNoticies(punts, stories)) {
      throw new Error("Les ubicacions geocodificades no conserven la correspondència amb totes les notícies.");
    }
    return punts;
  }

  function geocodificarUnaUbicacioMapa(geocoder, query) {
    const response = geocoder.geocode(query);
    if (!response || response.status !== "OK" || !Array.isArray(response.results) || !response.results.length) {
      return null;
    }

    const location = response.results[0] &&
      response.results[0].geometry &&
      response.results[0].geometry.location;
    if (!location) return null;

    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return null;
    }
    return { lat: lat, lng: lng };
  }

  function validarDadesMapaNoticies(punts, stories) {
    if (!Array.isArray(punts) || !Array.isArray(stories) || !stories.length ||
        !punts.length || punts.length > DUALRADAR_MAP_MAX_TOTAL_LOCATIONS) {
      return false;
    }

    const expected = {};
    stories.forEach((story, index) => {
      const id = Number(story.id);
      if (!Number.isInteger(id) || id < 1 || expected[String(id)]) return;
      expected[String(id)] = index + 1;
    });
    if (Object.keys(expected).length !== stories.length) return false;

    const counts = {};
    for (let i = 0; i < punts.length; i++) {
      const point = punts[i] || {};
      const id = String(Number(point.story_id));
      if (!Object.prototype.hasOwnProperty.call(expected, id)) return false;
      if (Number(point.story_number) !== expected[id]) return false;
      if (!String(point.place || "").trim() || !String(point.country || "").trim()) return false;

      const lat = Number(point.lat);
      const lng = Number(point.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
          lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
      counts[id] = (counts[id] || 0) + 1;
    }

    return Object.keys(expected).every(id => counts[id] >= 1);
  }

  function generarImatgeMapaNoticies(punts) {
    if (!Array.isArray(punts) || !punts.length) {
      throw new Error("No hi ha ubicacions per generar el mapa.");
    }
    if (punts.length > DUALRADAR_MAP_MAX_TOTAL_LOCATIONS) {
      throw new Error("El nombre d'ubicacions supera el límit segur del mapa estàtic.");
    }

    const props = PropertiesService.getScriptProperties();
    const serviceUrl = String(props.getProperty(DUALRADAR_MAP_SERVICE_URL_PROPERTY) || "").trim();
    const apiKey = String(props.getProperty(DUALRADAR_MAP_API_KEY_PROPERTY) || "").trim();
    if (!serviceUrl || !/^https:\/\//i.test(serviceUrl)) {
      throw new Error("Falta la propietat DUALRADAR_MAP_SERVICE_URL o no és una URL HTTPS vàlida.");
    }
    if (!apiKey) {
      throw new Error("Falta la propietat DUALRADAR_MAP_API_KEY a Script Properties.");
    }

    // Adaptació del contracte intern a l'entrada exacta de generate_map.py.
    // Dues ubicacions d'una mateixa notícia comparteixen el mateix número visible.
    const locations = punts.map((point, index) => {
      const number = Number(point.story_number);
      const lat = Number(point.lat);
      const lon = Number(point.lng);
      if (!Number.isInteger(number) || number < 1 ||
          !Number.isFinite(lat) || lat < -90 || lat > 90 ||
          !Number.isFinite(lon) || lon < -180 || lon > 180 ||
          !String(point.place || "").trim() || !String(point.country || "").trim()) {
        throw new Error("La ubicació " + (index + 1) + " té dades invàlides per al generador Python.");
      }
      const location = {
        number: number,
        place: String(point.place).trim(),
        country: String(point.country).trim(),
        lat: lat,
        lon: lon
      };
      if (Array.isArray(point.label_offset) && point.label_offset.length === 2) {
        location.label_offset = point.label_offset;
      }
      return location;
    });

    const response = UrlFetchApp.fetch(serviceUrl, {
      method: "post",
      contentType: "application/json",
      headers: { "X-DualRadar-Map-Key": apiKey },
      payload: JSON.stringify({ locations: locations }),
      muteHttpExceptions: true
    });

    const status = response.getResponseCode();
    if (status !== 200) {
      const detail = String(response.getContentText() || "").slice(0, 350);
      throw new Error("El servei Python del mapa ha retornat HTTP " + status +
        (detail ? ": " + detail : "."));
    }

    const responseHeaders = response.getAllHeaders();
    const contentTypeKey = Object.keys(responseHeaders).find(key => key.toLowerCase() === "content-type");
    const contentType = contentTypeKey ? String(responseHeaders[contentTypeKey]) : "";
    if (contentType.toLowerCase().indexOf("image/png") === -1) {
      throw new Error("El servei Python no ha retornat una imatge PNG (Content-Type: " + contentType + ").");
    }

    const bytes = response.getContent();
    if (!bytes || bytes.length < 1000) {
      throw new Error("El servei Python ha retornat una imatge buida o incompleta.");
    }
    return Utilities.newBlob(bytes, "image/png", "dualradar_news_map.png");
  }

  // La primera passada desa l'edició i programa una continuació curta per donar al mapa
  // una execució independent, sense consumir el temps ja utilitzat per Gemini editorial.
  function programarContinuacioDualRadarMapa() {
    const existeix = ScriptApp.getProjectTriggers().some(trigger =>
      trigger.getHandlerFunction() === DUALRADAR_MAP_CONTINUATION_TRIGGER
    );
    if (!existeix) {
      ScriptApp.newTrigger(DUALRADAR_MAP_CONTINUATION_TRIGGER)
        .timeBased()
        .after(60 *  1000)
        .create();
    }
  }

  function ContinuarDualRadarMapa() {
    eliminarTriggersPerFuncio(DUALRADAR_MAP_CONTINUATION_TRIGGER);
    EnviarResumDiari();
  }

  function eliminarTriggersContinuacioDualRadarMapa() {
    eliminarTriggersPerFuncio(DUALRADAR_MAP_CONTINUATION_TRIGGER);
  }
