// SPDX-License-Identifier: MPL-2.0
  function fetchAmbReintents(url, options, maxIntents, retryConfig) {
    retryConfig = retryConfig || {};
    maxIntents = maxIntents || 3;

    const errorsTemporals = [408, 425, 429, 500, 502, 503, 504];
    const baseDelayMs = Number(retryConfig.baseDelayMs) || 2500;
    const maxDelayMs = Number(retryConfig.maxDelayMs) || 30000;
    const timeoutDefault = Number(retryConfig.timeoutSeconds) || GEMINI_REQUEST_TIMEOUT_SECONDS;
    const deadlineMs = Number(retryConfig.deadlineMs) || 0;
    let ultimaResposta = null;
    let ultimError = null;

    for (let intent = 1; intent <= maxIntents; intent++) {
      let timeoutSeconds = timeoutDefault;
      if (deadlineMs) {
        const remainingMs = deadlineMs - Date.now();
        if (remainingMs < 6000) {
          const deadlineError = new Error("S'ha exhaurit el pressupost de temps reservat per a les peticions Gemini d'aquesta etapa.");
          deadlineError.retryable = true;
          deadlineError.retryAfterMs = obtenirRetryAfterMs(ultimaResposta);
          throw deadlineError;
        }
        timeoutSeconds = Math.max(5, Math.min(timeoutDefault, Math.floor((remainingMs - 2000) / 1000)));
      }

      try {
        const requestOptions = Object.assign({}, options || {}, {
          timeoutSeconds: timeoutSeconds,
          muteHttpExceptions: true
        });
        ultimaResposta = UrlFetchApp.fetch(url, requestOptions);
        const status = ultimaResposta.getResponseCode();
        if (status >= 200 && status < 300) return ultimaResposta;

        const responseText = missatgeErrorSenseSecrets(ultimaResposta.getContentText());
        const err = new Error("HTTP " + status + ": " + responseText.slice(0, 500));
        err.httpStatus = status;
        err.retryable = errorsTemporals.indexOf(status) !== -1;
        if (!err.retryable) throw err;
        ultimError = err;
        Logger.log("Error HTTP temporal " + status + ". Intent " + intent + "/" + maxIntents + ".");
      } catch (e) {
        if (e.httpStatus && errorsTemporals.indexOf(e.httpStatus) === -1) {
          e.retryable = false;
          throw crearErrorSenseSecrets(e);
        }
        const message = missatgeErrorSenseSecrets(e);
        const transient = esErrorTemporalGemini(e, message);
        ultimError = crearErrorSenseSecrets(e);
        if (!transient) {
          e.retryable = false;
          throw crearErrorSenseSecrets(e);
        }
        e.retryable = true;
        Logger.log("Error temporal de petició Gemini, intent " + intent + "/" + maxIntents + ": " + message);
      }

      if (intent < maxIntents) {
        const exponential = Math.min(baseDelayMs * Math.pow(2, intent - 1), maxDelayMs);
        const retryAfter = obtenirRetryAfterMs(ultimaResposta);
        const waitMs = Math.max(exponential, retryAfter) +
          Math.floor(Math.random() * Math.min(1500, Math.max(250, exponential * 0.2)));

        if (deadlineMs && Date.now() + waitMs + 5000 >= deadlineMs) {
          const budgetError = new Error("No queda prou temps en aquesta execució per fer un altre intent segur.");
          budgetError.retryable = true;
          budgetError.retryAfterMs = Math.max(0, retryAfter || waitMs);
          throw budgetError;
        }

        Logger.log("Esperant " + (waitMs / 1000).toFixed(1) + " s abans del següent intent Gemini.");
        Utilities.sleep(waitMs);
      }
    }

    const lastStatus = ultimaResposta ? ultimaResposta.getResponseCode() : null;
    const error = new Error(
      "Gemini ha fallat després de " + maxIntents + " intents. Últim HTTP: " +
      (lastStatus === null ? "sense resposta" : lastStatus) + ". " +
      (ultimError ? missatgeErrorSenseSecrets(ultimError) : "Sense més detalls.")
    );
    error.httpStatus = lastStatus;
    error.retryable = lastStatus === null || errorsTemporals.indexOf(lastStatus) !== -1 ||
      esErrorTemporalGemini(ultimError);
    error.retryAfterMs = obtenirRetryAfterMs(ultimaResposta);
    throw error;
  }

  // Reintenta també una fallada transitòria del servei d'enviament de Gmail.
  function enviarEmailAmbReintents(destinataris, assumpte, cosText, opcions) {
    // A diferència de Gemini, l'enviament no es repeteix immediatament després d'un timeout:
    // Gmail pot haver acceptat el correu encara que Apps Script no n'hagi rebut la confirmació.
    try {
      GmailApp.sendEmail(destinataris, assumpte, cosText, opcions);
      return;
    } catch (e) {
      const message = String(e && e.message ? e.message : e);
      Logger.log("Error enviant correu; es comprova Enviats abans de decidir si cal recuperar-lo: " +
        missatgeErrorSenseSecrets(message));

      // Aquests errors són permanents i no es resolen repetint el mateix enviament.
      if (/quota|too many times|daily limit|authorization|not authorized|permission|invalid recipient|no such user/i.test(message)) {
        e.retryable = false;
        throw e;
      }

      const estat = comprovarEmailEnviatAmbEspera(assumpte);
      if (estat === true) {
        Logger.log("El missatge ja apareix a Enviats; es considera enviat i no es repeteix.");
        return;
      }

      // Fins i tot si encara no apareix a Enviats, pot haver-hi retard d'indexació.
      // El trigger esperarà 15 min (o més si Retry-After ho exigeix) i tornarà a verificar.
      const uncertainError = new Error(
        (estat === null
          ? "No s'ha pogut verificar l'estat del missatge a Gmail."
          : "Gmail encara no mostra el missatge a Enviats després de l'error.") +
        " S'ajorna qualsevol nou enviament per evitar duplicats. Detall original: " + message
      );
      uncertainError.retryable = true;
      uncertainError.retryAfterMs = DAILY_SEND_RECOVERY_GRACE_MS;
      throw uncertainError;
    }
  }

  function assegurarReintentAutomatic() {
    // Crea un watchdog fins i tot abans d'operacions llargues: cobreix timeouts abruptes del runtime.
    programarReintentAutomatic(new Error("Watchdog de recuperació de DualRadar."));
  }

  function programarReintentAutomatic(errorOriginal) {
    try {
      const message = String(errorOriginal && errorOriginal.message ? errorOriginal.message : errorOriginal);
      const permanent = errorOriginal && errorOriginal.retryable === false;
      const permanentPattern = /Falta la propietat GEMINI_API_KEY|API_KEY_INVALID|PERMISSION_DENIED|HTTP (400|401|403)\b|daily limit|too many times|invalid recipient|no such user/i;

      if (permanent || permanentPattern.test(message)) {
        Logger.log("No es programa un reintent automàtic perquè l'error sembla permanent.");
        eliminarTriggersDeReintent();
        return;
      }

      const props = PropertiesService.getScriptProperties();
      const today = clauDataActual();
      if (props.getProperty("RESUM_DIARI_ENVIAT_DATA") === today) return;

      if (props.getProperty("RESUM_REINTENT_DATA") !== today) {
        props.setProperty("RESUM_REINTENT_DATA", today);
        props.setProperty("RESUM_REINTENT_COUNT", "0");
      }

      const retryAfterMs = Math.max(0, Number(errorOriginal && errorOriginal.retryAfterMs) || 0);
      const delayMs = Math.max(DAILY_RETRY_DELAY_MS, retryAfterMs);
      const triggers = ScriptApp.getProjectTriggers().filter(
        trigger => trigger.getHandlerFunction() === "ReintentarEnviarResumDiari"
      );

      if (triggers.length) {
        const delayAlreadyScheduled = Number(props.getProperty("RESUM_REINTENT_DELAY_MS") || DAILY_RETRY_DELAY_MS);
        if (delayMs <= delayAlreadyScheduled) {
          Logger.log("Ja hi ha un reintent/watchdog programat amb un retard suficient.");
          return;
        }
        // Un Retry-After més llarg substitueix el watchdog curt; no consumeix un nou intent.
        triggers.forEach(trigger => ScriptApp.deleteTrigger(trigger));
        Logger.log("S'allarga el reintent fins a respectar Retry-After.");
      }

      const intentsProgramats = Number(props.getProperty("RESUM_REINTENT_COUNT") || 0);
      if (!triggers.length && intentsProgramats >= DAILY_RETRY_MAX) {
        Logger.log("S'ha arribat al màxim de " + DAILY_RETRY_MAX + " reintents automàtics per avui.");
        return;
      }

      if (!triggers.length) props.setProperty("RESUM_REINTENT_COUNT", String(intentsProgramats + 1));
      props.setProperty("RESUM_REINTENT_DELAY_MS", String(delayMs));
      ScriptApp.newTrigger("ReintentarEnviarResumDiari")
        .timeBased()
        .after(delayMs)
        .create();

      Logger.log("S'ha programat una recuperació automàtica d'aquí a " +
        Math.ceil(delayMs / 60000) + " minuts.");
    } catch (e) {
      Logger.log("No s'ha pogut programar la recuperació automàtica: " + missatgeErrorSenseSecrets(e));
    }
  }

  function ReintentarEnviarResumDiari() {
    const props = PropertiesService.getScriptProperties();
    const dataObjectiu = props.getProperty("RESUM_REINTENT_DATA");
    eliminarTriggersDeReintent();
    if (dataObjectiu && dataObjectiu !== clauDataActual()) {
      Logger.log("S'omet un reintent antic d'un dia anterior; no es genera una edició nova fora de la seva execució programada.");
      return;
    }
    // La funció principal comprova l'estat d'enviament, recupera checkpoints i evita duplicats.
    EnviarResumDiari();
  }

  function eliminarTriggersDeReintent() {
    eliminarTriggersPerFuncio("ReintentarEnviarResumDiari");
    PropertiesService.getScriptProperties().deleteProperty("RESUM_REINTENT_DELAY_MS");
  }

function eliminarTriggersPerFuncio(nomFuncio) {
    ScriptApp.getProjectTriggers().forEach(trigger => {
      if (trigger.getHandlerFunction() === nomFuncio) ScriptApp.deleteTrigger(trigger);
    });
  }
