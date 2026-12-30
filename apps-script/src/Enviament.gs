// SPDX-License-Identifier: MPL-2.0
  // Reescriu les files d'una edició concreta en lloc d'afegir duplicats si la recuperació es repeteix.
  function reemplazarFilesEdicioDualRadar(sheet, edicio, data, rows) {
    const lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      const keys = sheet.getRange(2, 2, lastRow - 1, 2).getValues();
      for (let i = keys.length - 1; i >= 0; i--) {
        if (String(keys[i][0]) === String(edicio) && String(keys[i][1]) === String(data)) {
          sheet.deleteRow(i + 2);
        }
      }
    }
    if (rows && rows.length) {
      sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    }
  }

  // Després d'una excepció en l'enviament, dona uns segons a Gmail perquè indexi el missatge.
  function comprovarEmailEnviatAmbEspera(assumpte) {
    let resultat = false;
    for (let intent = 0; intent < 3; intent++) {
      resultat = comprovarEmailEnviat(assumpte);
      if (resultat !== false) return resultat;
      if (intent < 2) Utilities.sleep(1500);
    }
    return resultat;
  }

  // Retorna true si el missatge exacte ja és a Enviats, false si s'ha pogut comprovar i no hi és,
  // o null si Gmail no ha permès verificar-ho (en aquest cas no s'ha d'arriscar un reenviament).
  function comprovarEmailEnviat(assumpte) {
    try {
      const subjectSafe = String(assumpte || "").replace(/"/g, "");
      const threads = GmailApp.search('in:sent subject:"' + subjectSafe + '"', 0, 10);
      for (const thread of threads) {
        const messages = thread.getMessages();
        for (const message of messages) {
          if (message.getSubject() === assumpte) return true;
        }
      }
      return false;
    } catch (e) {
      Logger.log("AVÍS: no s'ha pogut consultar la carpeta Enviats: " + missatgeErrorSenseSecrets(e));
      return null;
    }
  }

  function clauDataActual() {
    return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  }

  function obtenirNumeroSeguentEdicio() {

    const props = PropertiesService.getScriptProperties();

    const total = Number(

      props.getProperty("RESUM_EDICIONS_ENVIADES") || "0"

    );
    return total + 1;

  }

  function registrarEnviamentComplet(numeroEdicio) {
    const props = PropertiesService.getScriptProperties();
    const totalActual = Number(props.getProperty("RESUM_EDICIONS_ENVIADES") || "0");
    const numero = Number(numeroEdicio) || totalActual + 1;

    props.setProperty("RESUM_EDICIONS_ENVIADES", String(Math.max(totalActual, numero)));
    props.setProperty("RESUM_ULTIMA_EDICIO_DATA", clauDataActual());
    props.setProperty("RESUM_DIARI_ENVIAT_DATA", clauDataActual());
    props.deleteProperty("DUALRADAR_SENDING_DATE");
    props.deleteProperty("DUALRADAR_SENDING_AT");
    props.deleteProperty("RESUM_REINTENT_DATA");
    props.deleteProperty("RESUM_REINTENT_COUNT");
    eliminarTriggersDeReintent();
    eliminarTriggersContinuacioDualRadarMapa();
  }

  /**

  * CONFIGURACIÓ MANUAL DEL COMPTADOR D'EDICIONS

  *

  * Canvia el valor de COMPTADOR per l'acció que vulguis.

  * Executa la funció ajustarComptadorEdicions().

  */

  function ajustarComptadorEdicions() {

    const COMPTADOR = 57; // Escriu aquí el nombre d'edicions enviades
    if (!Number.isInteger(COMPTADOR) || COMPTADOR < 0) {

      throw new Error("El comptador ha de ser un enter no negatiu.");

    }
    PropertiesService.getScriptProperties().setProperty(

      "RESUM_EDICIONS_ENVIADES",

      String(COMPTADOR)

    );
    Logger.log("Comptador actualitzat a: " + COMPTADOR);

  }

  function resetProteccioEnviamentDiari() {
    const lock = LockService.getScriptLock();

    if (!lock.tryLock(10000)) {
      throw new Error("Hi ha una execució en curs.");
    }

    try {
      const props = PropertiesService.getScriptProperties();

      // Reset the daily sent protection
      props.deleteProperty("RESUM_DIARI_ENVIAT_DATA");

      // Reset any pending sending attempt
      props.deleteProperty("DUALRADAR_SENDING_DATE");
      props.deleteProperty("DUALRADAR_SENDING_AT");

      // Reset automatic retry counters
      props.deleteProperty("RESUM_REINTENT_DATA");
      props.deleteProperty("RESUM_REINTENT_COUNT");

      // Remove scheduled retries
      eliminarTriggersDeReintent();

      Logger.log("Protecció reiniciada. Pots tornar a enviar el correu.");

    } finally {
      lock.releaseLock();
    }
  }
