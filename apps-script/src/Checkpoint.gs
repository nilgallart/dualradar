// SPDX-License-Identifier: MPL-2.0
  // =================================================================
  // CHECKPOINTS DIARIS: permeten reprendre sense repetir RSS o generació editorial.
  // El JSON es comprimeix i es desa en fragments per respectar el límit de 9 KB/propietat.
  // =================================================================

  function desarCheckpointDiari(checkpoint) {
    try {
      const props = PropertiesService.getScriptProperties();
      const json = JSON.stringify(checkpoint);
      const gzip = Utilities.gzip(Utilities.newBlob(json, "application/json", "dualradar-checkpoint.json"));
      const encoded = Utilities.base64Encode(gzip.getBytes());
      if (encoded.length > DAILY_CHECKPOINT_MAX_ENCODED_SIZE) {
        Logger.log("AVÍS: checkpoint massa gran per a Script Properties (" + encoded.length + " caràcters); s'omet la persistència d'aquesta etapa.");
        return false;
      }

      const previousIndexRaw = props.getProperty(DAILY_CHECKPOINT_INDEX_KEY);
      let previousId = "";
      if (previousIndexRaw) {
        try { previousId = String(JSON.parse(previousIndexRaw).id || ""); } catch (ignored) {}
      }
      const existingProperties = props.getProperties();
      Object.keys(existingProperties).forEach(key => {
        if (key.indexOf(DAILY_CHECKPOINT_CHUNK_PREFIX) === 0 &&
            (!previousId || key.indexOf(DAILY_CHECKPOINT_CHUNK_PREFIX + previousId + "_") !== 0)) {
          props.deleteProperty(key);
        }
      });

      const id = String(checkpoint.date_key || clauDataActual()) + "_" + Utilities.getUuid().replace(/-/g, "").slice(0, 12);
      const keys = [];
      for (let offset = 0, index = 0; offset < encoded.length; offset += DAILY_CHECKPOINT_CHUNK_SIZE, index++) {
        const key = DAILY_CHECKPOINT_CHUNK_PREFIX + id + "_" + index;
        props.setProperty(key, encoded.slice(offset, offset + DAILY_CHECKPOINT_CHUNK_SIZE));
        keys.push(key);
      }

      props.setProperty(DAILY_CHECKPOINT_INDEX_KEY, JSON.stringify({
        id: id,
        date_key: checkpoint.date_key,
        chunks: keys.length,
        updated_at: new Date().toISOString()
      }));

      // El punter nou ja és vàlid; ara es poden esborrar els fragments antics i orfes.
      if (previousIndexRaw) {
        try {
          const previous = JSON.parse(previousIndexRaw);
          for (let i = 0; i < Number(previous.chunks || 0); i++) {
            props.deleteProperty(DAILY_CHECKPOINT_CHUNK_PREFIX + previous.id + "_" + i);
          }
        } catch (ignored) {}
      }
      const all = props.getProperties();
      Object.keys(all).forEach(key => {
        if (key.indexOf(DAILY_CHECKPOINT_CHUNK_PREFIX) === 0 && key.indexOf(DAILY_CHECKPOINT_CHUNK_PREFIX + id + "_") !== 0) {
          props.deleteProperty(key);
        }
      });
      return true;
    } catch (e) {
      Logger.log("AVÍS: no s'ha pogut desar el checkpoint; l'execució actual continuarà: " + missatgeErrorSenseSecrets(e));
      return false;
    }
  }

  function carregarCheckpointDiari(dateKey) {
    const props = PropertiesService.getScriptProperties();
    const rawIndex = props.getProperty(DAILY_CHECKPOINT_INDEX_KEY);
    if (!rawIndex) return null;

    try {
      const index = JSON.parse(rawIndex);
      if (!index || index.date_key !== dateKey || !index.id || !Number(index.chunks)) {
        eliminarCheckpointDiari();
        return null;
      }

      let encoded = "";
      for (let i = 0; i < Number(index.chunks); i++) {
        const chunk = props.getProperty(DAILY_CHECKPOINT_CHUNK_PREFIX + index.id + "_" + i);
        if (chunk == null) throw new Error("Falta el fragment " + i + " del checkpoint.");
        encoded += chunk;
      }

      const compressedBytes = Utilities.base64Decode(encoded);
      const json = Utilities.ungzip(Utilities.newBlob(compressedBytes, "application/gzip", "checkpoint.gz")).getDataAsString("UTF-8");
      const checkpoint = JSON.parse(json);
      if (!checkpoint || checkpoint.schema_version !== 1 || checkpoint.date_key !== dateKey) {
        throw new Error("El checkpoint no té l'esquema o la data esperats.");
      }
      return checkpoint;
    } catch (e) {
      Logger.log("AVÍS: checkpoint invàlid; es començarà de nou l'etapa incompleta: " + missatgeErrorSenseSecrets(e));
      eliminarCheckpointDiari();
      return null;
    }
  }

  function eliminarCheckpointDiari() {
    try {
      const props = PropertiesService.getScriptProperties();
      const all = props.getProperties();
      Object.keys(all).forEach(key => {
        if (key.indexOf(DAILY_CHECKPOINT_CHUNK_PREFIX) === 0) props.deleteProperty(key);
      });
      props.deleteProperty(DAILY_CHECKPOINT_INDEX_KEY);
    } catch (e) {
      Logger.log("AVÍS: no s'ha pogut netejar el checkpoint: " + missatgeErrorSenseSecrets(e));
    }
  }

  function obtenirNumeroDesDeCheckpoint(checkpoint) {
    return checkpoint && Number(checkpoint.numero_edicio) ? Number(checkpoint.numero_edicio) : obtenirNumeroSeguentEdicio();
  }
