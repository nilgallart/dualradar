// SPDX-License-Identifier: MPL-2.0
  // =================================================================
  // FUNCIÓ PRINCIPAL
  // ================================================================
  function EnviarResumDiari() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(1000)) {
      Logger.log("Ja hi ha una execució de DualRadar en curs. No s'inicia una segona execució.");
      programarReintentAutomatic(new Error("Una altra execució manté el bloqueig; cal reprogramar la recuperació."));
      return;
    }

    try {
      const avui = clauDataActual();
      const props = PropertiesService.getScriptProperties();
      const dataAvui = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM/yyyy");
      const assumpte = `Dual Radar - ${dataAvui}`;

      if (props.getProperty("RESUM_DIARI_ENVIAT_DATA") === avui) {
        Logger.log("El resum d'avui ja consta com a enviat. No es repeteix l'enviament.");
        const checkpointJaEnviat = carregarCheckpointDiari(avui);
        actualitzarHistorialSiHiHaCheckpoint(checkpointJaEnviat);
        netejarCheckpointSiEstadistiquesDesades(checkpointJaEnviat, MSG_CHECKPOINT_CONSERVAT);
        eliminarTriggersDeReintent();
        return;
      }

      // Si una execució anterior es va interrompre durant/després de GmailApp.sendEmail,
      // comprovem la carpeta Enviats abans de permetre un segon enviament.
      if (recuperarEnviamentPendent(props, avui, assumpte)) return;

      // Watchdog: programa una continuació per cobrir també interrupcions abruptes del runtime.
      assegurarReintentAutomatic();

      const checkpoint = obtenirOCrearCheckpoint(avui);

      // ETAPA 1: recollida RSS. Si ja s'ha desat, no es tornen a consultar els feeds.
      etapaRecollidaRSS(checkpoint);

      // ETAPA 2: generació editorial. La selecció aleatòria queda desada abans de Gemini;
      // qualsevol reintent de la mateixa edició reutilitza exactament el mateix àmbit històric.
      etapaGeneracioEditorial(checkpoint);

      // ETAPA 3: keywords. El número de versió força una regeneració única dels
      // checkpoints antics, que podien haver desat els cinc defaults genèrics.
      etapaKeywords(checkpoint);
      const titularParaulesClau = checkpoint.keywords.join(" · ");

      const dades = checkpoint.dades;
      const noticies = checkpoint.noticies;
      const dataCapcalera = dataCatalana(new Date());
      const numeroEdicio = Number(checkpoint.numero_edicio) || obtenirNumeroSeguentEdicio();

      // ETAPA 4: mapa obligatori quan està activat.
      // Primera execució: desa el contingut i programa una continuació per donar al mapa
      // una execució neta d'Apps Script. No s'envia cap correu en aquesta primera passada.
      const mapa = etapaMapa(props, checkpoint, dades, noticies);
      if (mapa.ajornat) return;
      const mapaBlob = mapa.mapaBlob;

      enviarEdicio({ props, avui, assumpte, checkpoint, dades, noticies, dataCapcalera, numeroEdicio, titularParaulesClau, mapaBlob });
    } catch (e) {
      // UrlFetchApp pot incloure l'URL completa (i ?key=...) en les excepcions.
      // Mai no escrivim credencials als registres ni les tornem a mostrar a l'editor.
      const errorSegur = crearErrorSenseSecrets(e);
      Logger.log("ERROR: " + errorSegur.message);
      programarReintentAutomatic(errorSegur);
      throw errorSegur;
    } finally {
      lock.releaseLock();
    }
  }

  function recuperarEnviamentPendent(props, avui, assumpte) {
    const dataEnviamentPendent = props.getProperty("DUALRADAR_SENDING_DATE");
    if (dataEnviamentPendent === avui) {
      const comprovacio = comprovarEmailEnviat(assumpte);
      if (comprovacio === true) {
        Logger.log("S'ha trobat l'edició d'avui a Enviats. Es completa el registre sense reenviar-la.");
        const checkpointEnviat = carregarCheckpointDiari(avui);
        registrarEnviamentComplet(obtenirNumeroDesDeCheckpoint(checkpointEnviat));
        actualitzarHistorialSiHiHaCheckpoint(checkpointEnviat);
        netejarCheckpointSiEstadistiquesDesades(checkpointEnviat, MSG_CHECKPOINT_CONSERVAT);
        return true;
      }
      if (comprovacio === null) {
        const errorComprovacio = new Error("No s'ha pogut verificar l'estat del correu pendent a Gmail. S'ajorna l'enviament per evitar duplicats.");
        errorComprovacio.retryable = true;
        throw errorComprovacio;
      }

      const iniciEnviament = Number(props.getProperty("DUALRADAR_SENDING_AT") || 0);
      const tempsTranscorregut = iniciEnviament ? Date.now() - iniciEnviament : DAILY_SEND_RECOVERY_GRACE_MS + 1;
      if (tempsTranscorregut < DAILY_SEND_RECOVERY_GRACE_MS) {
        const errorEspera = new Error("Hi ha un intent d'enviament recent sense confirmació a Enviats. S'espera abans de tornar-ho a provar per evitar duplicats.");
        errorEspera.retryable = true;
        throw errorEspera;
      }
      Logger.log("No s'ha trobat el correu pendent després del període de seguretat; es permet recuperar l'enviament.");
    }
    return false;
  }

  function obtenirOCrearCheckpoint(avui) {
    let checkpoint = carregarCheckpointDiari(avui);
    if (!checkpoint) {
      checkpoint = {
        schema_version: 1,
        date_key: avui,
        phase: "start",
        created_at: new Date().toISOString(),
        numero_edicio: obtenirNumeroSeguentEdicio(),
        noticies: null,
        rss_stats: null,
        rss_raw_count: 0,
        rss_deduplicated_count: 0,
        historial: null,
        dades: null,
        keywords: null,
        history_feature_history: null,
        history_directive: null
      };
      desarCheckpointDiari(checkpoint);
    }
    return checkpoint;
  }

  function etapaRecollidaRSS(checkpoint) {
    if (!Array.isArray(checkpoint.noticies) || !checkpoint.noticies.length) {
      Logger.log("Recollint notícies RSS...");
      const noticiesRecollides = recollirNoticiesRSS();
      checkpoint.rss_stats = noticiesRecollides.estadistiquesFeeds || [];
      checkpoint.rss_raw_count = noticiesRecollides.length;
      let noticies = eliminarDuplicatsRSS(noticiesRecollides);
      checkpoint.rss_deduplicated_count = noticies.length;
      if (!noticies.length) throw new Error("No s'han trobat notícies.");

      checkpoint.noticies = noticies;
      checkpoint.historial = carregarHistorialNoticies();
      checkpoint.phase = "rss_completed";
      desarCheckpointDiari(checkpoint);
      Logger.log("Candidats RSS després de deduplicar: " + noticies.length);
      Logger.log("Notícies a l'historial recent (72 h): " + checkpoint.historial.length);
    } else {
      Logger.log("Checkpoint recuperat: s'omet la recollida RSS (" + checkpoint.noticies.length + " candidats).");
    }
  }

  function etapaGeneracioEditorial(checkpoint) {
    if (!Array.isArray(checkpoint.history_feature_history)) {
      checkpoint.history_feature_history = carregarHistorialPindolesHistorique();
      desarCheckpointDiari(checkpoint);
    }
    if ((!checkpoint.dades || !Array.isArray(checkpoint.dades.stories)) && !checkpoint.history_directive) {
      checkpoint.history_directive = seleccionarAmbitPindolaHistorica(checkpoint.history_feature_history || []);
      checkpoint.phase = "history_scope_selected";
      desarCheckpointDiari(checkpoint);
      Logger.log("Àmbit històric aleatori assignat: " + checkpoint.history_directive.region +
        " · " + checkpoint.history_directive.period + " · " + checkpoint.history_directive.lens);
    }

    if (!checkpoint.dades || !Array.isArray(checkpoint.dades.stories)) {
      Logger.log("Generant el resum bilingüe amb control de diversitat històrica...");
      checkpoint.dades = generasResumAmbGemini(
        checkpoint.noticies,
        checkpoint.historial || [],
        checkpoint.history_directive || null,
        checkpoint.history_feature_history || []
      );
      checkpoint.phase = "edition_completed";
      desarCheckpointDiari(checkpoint);
    } else {
      Logger.log("Checkpoint recuperat: s'omet la regeneració de l'edició i es conserven les notícies validades.");
    }
  }

  function etapaKeywords(checkpoint) {
    const keywordsValides = Array.isArray(checkpoint.keywords) &&
      checkpoint.keywords.length === 5 &&
      validarKeywordsAngleses(checkpoint.keywords).length === 5;
    if (!keywordsValides || checkpoint.keywords_version !== GEMINI_KEYWORD_FALLBACK_VERSION) {
      checkpoint.keywords = generarTitularParaulesClau(checkpoint.dades);
      checkpoint.keywords_version = GEMINI_KEYWORD_FALLBACK_VERSION;
      checkpoint.keywords_generated_at = new Date().toISOString();
      checkpoint.phase = "content_ready";
      desarCheckpointDiari(checkpoint);
    }
  }

  function etapaMapa(props, checkpoint, dades, noticies) {
    let mapaBlob = null;
    const mapaActivat = String(props.getProperty(DUALRADAR_MAP_ENABLED_PROPERTY) || "")
      .trim().toLowerCase() === "true";

    if (mapaActivat) {
      const ubicacionsGuardadesValides = validarDadesMapaNoticies(checkpoint.map_locations, dades.stories);

      if (!ubicacionsGuardadesValides && checkpoint.map_continuation_scheduled !== true) {
        checkpoint.map_continuation_scheduled = true;
        checkpoint.phase = "map_pending";
        desarCheckpointDiari(checkpoint);
        programarContinuacioDualRadarMapa();
        Logger.log("Contingut i keywords desats. Es programa una execució separada per generar el mapa; el correu encara NO s'ha enviat.");
        return { ajornat: true };
      }

      // La continuació parteix del checkpoint: no torna a consultar RSS ni regenerar l'edició.
      if (!ubicacionsGuardadesValides) {
        Logger.log("Seleccionant les ubicacions geogràfiques de les notícies en una execució dedicada...");
        try {
          checkpoint.map_locations = generarDadesMapaNoticiesGemini(dades.stories, noticies);
          checkpoint.map_locations_version = 1;
          checkpoint.phase = "map_locations_completed";
          desarCheckpointDiari(checkpoint);
        } catch (errorSeleccioMapa) {
          if (!ERROR_CREDENCIALS.test(missatgeErrorSenseSecrets(errorSeleccioMapa))) {
            errorSeleccioMapa.retryable = true;
          }
          Logger.log("ERROR: no s'han pogut seleccionar les ubicacions. L'edició queda pendent i NO s'enviarà sense mapa. " +
            missatgeErrorSenseSecrets(errorSeleccioMapa));
          throw errorSeleccioMapa;
        }
      } else {
        Logger.log("S'utilitzen les ubicacions del mapa desades al checkpoint.");
      }

      // El PNG es crea en memòria i s'adjunta al correu; no es desa a Drive ni a Cloud Storage.
      try {
        mapaBlob = generarImatgeMapaNoticies(checkpoint.map_locations);
        if (!mapaBlob) throw new Error("Cloud Run no ha retornat cap imatge de mapa.");
        Logger.log("Mapa de notícies generat correctament (" + checkpoint.map_locations.length + " marcadors).");
      } catch (errorMapa) {
        if (!ERROR_CREDENCIALS.test(missatgeErrorSenseSecrets(errorMapa))) {
          errorMapa.retryable = true;
        }
        Logger.log("ERROR: no s'ha pogut generar el mapa. L'edició queda pendent i NO s'enviarà sense imatge. " +
          missatgeErrorSenseSecrets(errorMapa));
        throw errorMapa;
      }
    } else {
      Logger.log("Mapa desactivat: no es fan crides addicionals a Gemini, geocodificació ni Cloud Run.");
    }
    return { mapaBlob: mapaBlob };
  }

  function enviarEdicio({ props, avui, assumpte, checkpoint, dades, noticies, dataCapcalera, numeroEdicio, titularParaulesClau, mapaBlob }) {
    const html = construirEmailHTML(
      dades, noticies, dataCapcalera, numeroEdicio, titularParaulesClau, Boolean(mapaBlob)
    );
    const textPla = construirTextPla(
      dades, noticies, dataCapcalera, numeroEdicio
    );

    Logger.log("Enviant el correu...");
    props.setProperty("DUALRADAR_SENDING_DATE", avui);
    props.setProperty("DUALRADAR_SENDING_AT", String(Date.now()));

    const opcionsEmail = {
      htmlBody: html,
      name: "Resum d'Actualitat Diari ☕️",
      bcc: DESTINATARIS.join(",")
    };
    if (mapaBlob) opcionsEmail.inlineImages = { dualRadarNewsMap: mapaBlob };

    enviarEmailAmbReintents(
      DESTINATARI_PRINCIPAL,
      assumpte,
      textPla,
      opcionsEmail
    );

    // El registre d'èxit es fa immediatament després que Gmail confirmi l'enviament.
    registrarEnviamentComplet(numeroEdicio);
    actualitzarHistorialSiHiHaCheckpoint(checkpoint);
    netejarCheckpointSiEstadistiquesDesades(checkpoint,
      "El correu s'ha enviat correctament; es conserva el checkpoint per poder recuperar les estadístiques de Google Sheets sense reenviar el correu.");
    Logger.log("Correu enviat correctament.");
  }

function netejarCheckpointSiEstadistiquesDesades(checkpoint, missatgeSiFalla) {
    if (!checkpoint || intentarRegistrarEstadistiquesDualRadar(checkpoint)) eliminarCheckpointDiari();
    else Logger.log(missatgeSiFalla);
  }
