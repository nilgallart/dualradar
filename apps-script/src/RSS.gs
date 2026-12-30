// SPDX-License-Identifier: MPL-2.0
  function normalitzarTextNoticia(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .replace(/\s+/g, " ");
  }

  function eliminarDuplicatsRSS(noticies) {
    const resultats = [];
    const urlsVistes = new Set();
    const titularsVistos = new Set();

    (noticies || []).forEach(n => {
      const url = String(n.enllac || "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
      const titular = normalitzarTextNoticia(n.titol);
      if (!titular || (url && urlsVistes.has(url)) || titularsVistos.has(titular)) return;
      if (url) urlsVistes.add(url);
      titularsVistos.add(titular);
      resultats.push(n);
    });

    return resultats;
  }

  function recollirNoticiesRSS() {
    const llistaNoticies = [];
    const estadistiquesFeeds = FEEDS_RSS.map(urlFeed => ({
      font: nomFont(urlFeed),
      url: urlFeed,
      http_status: "",
      temps_ms: 0,
      articles_feed: 0,
      articles_valids: 0,
      estat: "PENDENT",
      error: ""
    }));

    // Es mantenen exactament les opcions HTTP i el patró fetchAll del codi original.
    const peticions = FEEDS_RSS.map(urlFeed => ({
      url: urlFeed,
      muteHttpExceptions: true,
      timeoutSeconds: 12
    }));

    let respostes;
    try {
      const iniciLot = Date.now();
      respostes = UrlFetchApp.fetchAll(peticions);
      const duradaLot = Date.now() - iniciLot;
      // Apps Script no exposa la durada individual de fetchAll: aquest valor és compartit.
      estadistiquesFeeds.forEach(stat => { stat.temps_ms = duradaLot; });
    } catch (errorBatch) {
      Logger.log("Error general consultant els feeds RSS en paral·lel; es prova el mode individual: " +
        missatgeErrorSenseSecrets(errorBatch));
      respostes = FEEDS_RSS.map((urlFeed, index) => {
        const inici = Date.now();
        try {
          // Es conserva el timeout individual original de 5 segons.
          const response = UrlFetchApp.fetch(urlFeed, { muteHttpExceptions: true, timeoutSeconds: 5 });
          estadistiquesFeeds[index].temps_ms = Date.now() - inici;
          return response;
        } catch (errorFeed) {
          estadistiquesFeeds[index].temps_ms = Date.now() - inici;
          estadistiquesFeeds[index].estat = "ERROR DE CONNEXIÓ";
          estadistiquesFeeds[index].error = missatgeErrorSenseSecrets(errorFeed).slice(0, 300);
          Logger.log("Error llegint individualment el feed RSS " + nomFont(urlFeed) + ": " +
            estadistiquesFeeds[index].error);
          return null;
        }
      });
    }

    FEEDS_RSS.forEach((urlFeed, index) => {
      const stat = estadistiquesFeeds[index];
      try {
        const response = respostes[index];
        if (!response) {
          if (stat.estat === "PENDENT") stat.estat = "SENSE RESPOSTA";
          throw new Error("No s'ha rebut resposta per a aquest feed.");
        }

        const status = response.getResponseCode();
        stat.http_status = status;
        if (status < 200 || status >= 300) {
          stat.estat = "HTTP " + status;
          stat.error = "El servidor ha retornat HTTP " + status;
          Logger.log("Feed RSS omès (HTTP " + status + "): " + nomFont(urlFeed));
          return;
        }

        const xml = XmlService.parse(response.getContentText());
        const root = xml.getRootElement();
        const channel = root.getChild('channel');
        if (!channel) {
          stat.estat = "FORMAT NO SUPORTAT";
          stat.error = "No s'ha trobat l'element channel del format RSS esperat.";
          return;
        }

        const items = channel.getChildren('item');
        stat.articles_feed = items.length;
        for (let i = 0; i < Math.min(items.length, 5); i++) {
          const title = items[i].getChildText('title') || '';
          const link = items[i].getChildText('link') || '';
          const description = items[i].getChildText('description') || '';

          if (title && link) {
            llistaNoticies.push({
              titol: title.trim(),
              enllac: link.trim(),
              resumFont: description.replace(/<[^>]*>?/gm, '').trim(),
              fontRSS: nomFont(urlFeed)
            });
            stat.articles_valids++;
          }
        }
        stat.estat = stat.articles_valids
          ? "OK"
          : (items.length === 0 ? "OK (0 ARTICLES)" : "SENSE ARTICLES VÀLIDS");
      } catch (e) {
        if (stat.estat === "PENDENT") stat.estat = "ERROR DE LECTURA";
        if (!stat.error) stat.error = missatgeErrorSenseSecrets(e).slice(0, 300);
        Logger.log("Feed RSS omès per error de lectura (" + nomFont(urlFeed) + "): " + stat.error);
      }
    });

    // Propietat auxiliar no enumerada: els articles i el contracte de retorn continuen sent un array.
    llistaNoticies.estadistiquesFeeds = estadistiquesFeeds;
    return llistaNoticies;
  }
