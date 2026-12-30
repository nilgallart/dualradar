// SPDX-License-Identifier: MPL-2.0
  /**
  * RESETEJA L'HISTORIAL DE NOTÍCIES UTILITZADES EN LES ÚLTIMES 72 HORES.
  *
  * Ús: selecciona resetHistorialNoticies72h al desplegable de funcions
  * de l'editor d'Apps Script i prem Executar.
  *
  * Això només esborra la memòria de deduplicació editorial. No envia cap correu
  * ni modifica el comptador d'edicions, les claus API o els triggers.
  */
  function resetHistorialNoticies72h() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      throw new Error("No s'ha pogut obtenir el bloqueig per reiniciar l'historial.");
    }

    try {
      PropertiesService.getScriptProperties().deleteProperty(HISTORIAL_NOTICIES_PROPERTY);
      Logger.log("Historial de notícies de les últimes 72 hores esborrat correctament. La propera execució començarà amb l'historial buit.");
    } finally {
      lock.releaseLock();
    }
  }

  function carregarHistorialNoticies() {
    const props = PropertiesService.getScriptProperties();
    const raw = props.getProperty(HISTORIAL_NOTICIES_PROPERTY);
    if (!raw) return [];

    try {
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.schema_version !== 1 || !Array.isArray(parsed.recent_news_history)) {
        Logger.log("AVÍS: l'historial editorial té un esquema inesperat; s'inicia un historial buit.");
        return [];
      }

      const ara = Date.now();
      const tall = ara - FINESTRA_HISTORIAL_HORES * 60 * 60 * 1000;
      return parsed.recent_news_history
        .filter(h => h && h.published_at && Number.isFinite(Date.parse(h.published_at)))
        .filter(h => Date.parse(h.published_at) >= tall && Date.parse(h.published_at) <= ara)
        .slice(-MAX_ENTRADES_HISTORIAL);
    } catch (e) {
      Logger.log("AVÍS: l'historial editorial és invàlid i no es pot llegir: " + missatgeErrorSenseSecrets(e));
      return [];
    }
  }

  function actualitzarHistorialNoticies(data, noticies) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      throw new Error("No s'ha pogut obtenir el bloqueig per actualitzar l'historial.");
    }

    try {
      const props = PropertiesService.getScriptProperties();
      const ara = new Date();
      const tall = ara.getTime() - FINESTRA_HISTORIAL_HORES * 60 * 60 * 1000;
      let existents = [];

      // Llegim de nou dins del bloqueig per no perdre canvis d'una execució concurrent.
      const raw = props.getProperty(HISTORIAL_NOTICIES_PROPERTY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.schema_version === 1 && Array.isArray(parsed.recent_news_history)) {
            existents = parsed.recent_news_history.filter(h =>
              h && h.published_at && Number.isFinite(Date.parse(h.published_at)) &&
              Date.parse(h.published_at) >= tall
            );
          }
        } catch (e) {
          Logger.log("AVÍS: es reconstrueix l'historial perquè el JSON anterior era invàlid.");
        }
      }

      const noves = [];
      (data.stories || []).forEach(story => {
        const id = Number(story.id);
        const font = noticies[id - 1];
        const headline = String(story.title_en || story.title_ca || "").trim();
        const summary = String(story.summary_en || story.summary_ca || "").replace(/\s+/g, " ").trim();
        if (!headline) return;

        const clau = normalitzarTextNoticia(headline).slice(0, 65);
        const entry = {
          published_at: ara.toISOString(),
          headline: headline.slice(0, 65),
          summary: summary.slice(0, 75),
          url: font ? String(font.enllac || "").slice(0, 80) : "",
          key: clau
        };

        if (!noves.some(x => x.key === clau)) noves.push(entry);
      });

      const combinades = existents.filter(old =>
        !noves.some(n => n.key && n.key === old.key)
      ).concat(noves)
        .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at))
        .slice(-MAX_ENTRADES_HISTORIAL);

      const serialitzat = JSON.stringify({
        schema_version: 1,
        recent_news_history: combinades
      });

      // PropertiesService té límits de mida per propietat; falla explícitament sense truncar JSON.
      if (serialitzat.length > 8500) {
        throw new Error("L'historial supera la mida segura de Script Properties (" + serialitzat.length + " caràcters).");
      }
      props.setProperty(HISTORIAL_NOTICIES_PROPERTY, serialitzat);
      Logger.log("Historial editorial actualitzat: " + combinades.length + " entrades recents.");
    } finally {
      lock.releaseLock();
    }
  }

  function actualitzarHistorialSiHiHaCheckpoint(checkpoint) {
    if (!checkpoint || !checkpoint.dades || !Array.isArray(checkpoint.noticies)) return;
    try {
      actualitzarHistorialNoticies(checkpoint.dades, checkpoint.noticies);
    } catch (errorHistorial) {
      Logger.log("AVÍS: el correu s'ha enviat, però no s'ha pogut actualitzar l'historial de notícies: " +
        missatgeErrorSenseSecrets(errorHistorial));
    }
    // La píndola històrica es registra només després de confirmar l'enviament.
    // La funció és idempotent perquè també s'executa durant les recuperacions.
    try {
      actualitzarHistorialPindolaHistorica(checkpoint);
    } catch (errorPindola) {
      Logger.log("AVÍS: el correu s'ha enviat, però no s'ha pogut actualitzar la memòria històrica: " +
        missatgeErrorSenseSecrets(errorPindola));
    }
  }
