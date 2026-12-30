// SPDX-License-Identifier: MPL-2.0
  function escaparHTML(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function nomFont(url) {
    const match = String(url || "")
      .match(/^https?:\/\/([^/]+)/i);
    return match
      ? match[1].replace(/^www\./i, "")
      : "Font original";
  }

  function urlSegura(url) {
    const u = String(url || "").trim();
    return /^https?:\/\//i.test(u) ? u : "";
  }

  function paragrafsHTML(text) {
    return String(text || "")
      .split(/\n{2,}/)
      .map(p => p.trim())
      .filter(Boolean)
      .map(p =>
        `<p style="margin:8px 0 12px;line-height:1.65;color:#333;">



          ${escaparHTML(p)}



        </p>`
      )
      .join("");
  }

  function llistaHTML(items) {
    return (items || []).map(item =>
      `<li style="margin:7px 0;line-height:1.5;">



        ${escaparHTML(item)}



      </li>`
    ).join("");
  }

  function targetaNoticiesHTML(stories, noticies, idioma) {

    return (stories || []).map((story, index) => {

      const font = noticies[Number(story.id) - 1];

      const titol = String((idioma === "en" ? story.title_en : story.title_ca) || "");

      const resum = String((idioma === "en" ? story.summary_en : story.summary_ca) || "");

      const url = font ? urlSegura(font.enllac) : "";
      const articleId = Number(story.id);
      const localAnchor = "news-" + articleId + "-" + idioma;
      const otherLanguage = idioma === "en" ? "ca" : "en";
      const otherAnchor = "news-" + articleId + "-" + otherLanguage;
      // Enllaços interns amb target explícit per millorar la compatibilitat amb clients de correu mòbils.
      const crossLanguageLink = idioma === "en"
        ? `<p style="font-size:12px;line-height:1.4;margin:8px 0 0;"><a href="#${otherAnchor}" target="_self" style="color:#3D2638;text-decoration:underline;font-weight:600;">Read in Catalan →</a></p>`
        : `<p style="font-size:12px;line-height:1.4;margin:8px 0 0;"><a href="#${otherAnchor}" target="_self" style="color:#3D2638;text-decoration:underline;font-weight:600;">Llegir en anglès →</a></p>`;

      const nom = font ? nomFont(font.enllac) : "Font original";

      const tier = story.visual_tier || (index === 0 ? "lead" : (index <= 2 ? "prominent" : "standard"));

      const headlineSize = tier === "lead" ? 27 : (tier === "prominent" ? 22 : 18);

      const cardStyle = tier === "lead"

        ? "background:#F2F6FA;padding:20px 22px;margin:16px 0 24px;border-left:5px solid #C6A15B;border-radius:5px;"

        : (tier === "prominent"

            ? "padding:16px 0 20px;margin:8px 0;border-bottom:1px solid #D9E2EC;"

            : "padding:13px 0 17px;margin:5px 0;border-bottom:1px solid #E5E7EB;");

      const topLabel = tier === "lead"

        ? (idioma === "en" ? "THE LEAD STORY" : "LA NOTÍCIA PRINCIPAL")

        : (tier === "prominent" ? (idioma === "en" ? "KEY STORY" : "NOTÍCIA DESTACADA") : "");

      const enllac = url

        ? `<p style="font-size:12px;line-height:1.4;margin:12px 0 0;color:#526579;">

            <a href="${escaparHTML(url)}" style="color:#3D2638;text-decoration:none;font-weight:600;">

              ${escaparHTML(nom)} · ${idioma === "en" ? "Read original article ↗" : "Llegeix la notícia original ↗"}

            </a>

          </p>`

        : "";

      return `

        <div style="${cardStyle}">
          <a id="${localAnchor}" name="${localAnchor}" style="display:block;height:1px;line-height:1px;font-size:1px;">&#8203;</a>
          ${topLabel ? `<p style="font-size:10px;letter-spacing:1.2px;font-weight:bold;color:${tier === "lead" ? "#C6A15B" : "#62758A"};margin:0 0 7px;">${topLabel}</p>` : ""}

          <h3 style="font-size:${headlineSize}px;line-height:1.25;color:#3D2638;margin:0 0 12px;font-weight:700;">

          <span style="color:#C6A15B;">${String(index + 1).padStart(2, "0")} ·</span> ${escaparHTML(titol)}
          
          </h3>

          ${paragrafsHTML(resum)}

          ${enllac}
          ${crossLanguageLink}

        </div>

      `;

    }).join("");

  }

  function seccioHTML(titol, contingut) {

    const titolHTML = escaparHTML(titol).replace(
      /^(\d{2}\s*·)/,
      '<span style="color:#C6A15B;">$1</span>'
    );

    return `


      <h2 style="font-size:21px;color:#3D2638;


                  margin:28px 0 12px;">



      ${titolHTML}

      </h2>


      ${contingut}

    `;

  }

  function dataCatalana(data) {

    const zona = Session.getScriptTimeZone();

    const dia = Number(Utilities.formatDate(data, zona, "d"));

    const mes = Number(Utilities.formatDate(data, zona, "M"));

    const any = Utilities.formatDate(data, zona, "yyyy");

    const diaSetmana = Number(Utilities.formatDate(data, zona, "u"));

    const dies = ["dilluns", "dimarts", "dimecres", "dijous", "divendres", "dissabte", "diumenge"];

    const mesos = ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"];

    return dies[diaSetmana - 1] + ", " + dia + " de " + mesos[mes - 1] + " de " + any;

  }

  function construirEmailHTML(data, noticies, dataAvui, numeroEdicio, titularParaulesClau, incloureMapa) {

    const lectura = Number(data.reading_time_min) || calcularTempsLectura(data);

    const totalEntradesRSS = noticies.length;

    const totalFontsRSS = new Set(
      noticies.map(n => n.fontRSS).filter(Boolean)
    ).size;

    const totalSeleccionades = data.stories.length;

    const resumExecutiu = `
      <div style="background:#F2F6FA;padding:18px 20px;margin:22px 0 28px;border-left:4px solid #C6A15B;">

        <p style="font-size:10px;line-height:1.4;letter-spacing:1.3px;font-weight:bold;color:#3D2638;margin:0 0 8px;">EL MÉS IMPORTANT D'AVUI</p>

        <ul style="padding-left:20px;margin:0;color:#243447;font-size:15px;line-height:1.55;">
          ${llistaHTML(data.executive_ca)}
        </ul>

      </div>
    `;

    const historiaCa = `
      <div style="background:#FBF7EF;padding:18px 20px;margin:10px 0 24px;border-left:4px solid #B58B4B;border-radius:4px;">

        <p style="font-size:10px;line-height:1.4;letter-spacing:1.2px;font-weight:bold;color:#886A37;margin:0 0 7px;">UNA HISTÒRIA QUE VAL LA PENA CONÈIXER</p>

        <h3 style="font-size:21px;line-height:1.3;color:#49391F;margin:0 0 10px;">${escaparHTML(data.history.title_ca)}</h3>

        ${paragrafsHTML(data.history.summary_ca)}

      </div>
    `;

    const confirmats = (data.outlook && Array.isArray(data.outlook.confirmed_ca))
      ? data.outlook.confirmed_ca
      : [];

    const escenaris = (data.outlook && Array.isArray(data.outlook.scenarios_ca))
      ? data.outlook.scenarios_ca
      : [];

    const perspectives = `
      <div style="margin:8px 0 22px;">

        <h3 style="font-size:17px;line-height:1.35;color:#3D2638;margin:0 0 8px;">Esdeveniments confirmats</h3>

        <ul style="padding-left:20px;margin:0 0 20px;color:#303B49;font-size:14px;line-height:1.6;">${llistaHTML(confirmats)}</ul>

        <h3 style="font-size:17px;line-height:1.35;color:#3D2638;margin:18px 0 8px;">Possibles escenaris</h3>

        <ul style="padding-left:20px;margin:0;color:#303B49;font-size:14px;line-height:1.6;">${llistaHTML(escenaris)}</ul>

      </div>
    `;

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <meta http-equiv="X-UA-Compatible" content="IE=edge">
        </head>

        <body style="margin:0;background:#EEF2F6;font-family:Arial,Helvetica,sans-serif;color:#263445;line-height:1.6;">

          <div style="width:100%;max-width:820px;box-sizing:border-box;margin:0 auto;background:#FFFFFF;padding:24px 26px;">

            <div style="background:#3D2638;color:#FFFFFF;padding:28px 26px 22px;border-radius:8px;">

              <p style="font-size:10px;line-height:1.4;letter-spacing:2px;font-weight:bold;color:#C6A15B;margin:0 0 10px;">${escaparHTML((Array.isArray(titularParaulesClau) ? titularParaulesClau.join(" · ") : String(titularParaulesClau || DEFAULT_KEYWORDS.join(" · "))).trim() || DEFAULT_KEYWORDS.join(" · "))}</p>

              <h1 style="font-size:32px;line-height:1.12;letter-spacing:-0.5px;margin:0 0 10px;color:#FFFFFF;font-weight:700;">DUAL RADAR - Understand your World.</h1>

              <p style="font-size:12px;line-height:1.5;color:#C8D7E6;margin:0 0 18px;">
                ${totalEntradesRSS} titulars recollits ·
                ${totalFontsRSS} fonts amb articles ·
                ${totalSeleccionades} notícies seleccionades
              </p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid #C6A15B;">

                <tr>
                  <td colspan="2" style="padding-top:12px;font-size:11px;line-height:1.4;color:#edf2f7;letter-spacing:0.5px;">
                    EDICIÓ NÚM. ${String(numeroEdicio).padStart(3, "0")}
                  </td>
                </tr>

                <tr>
                  <td width="52%" valign="top" style="padding-top:10px;padding-right:12px;font-size:12px;line-height:1.5;color:#D5E0EB;">
                    ${escaparHTML(dataAvui)}
                  </td>

                  <td width="48%" align="right" valign="top" style="padding-top:10px;padding-left:12px;font-size:12px;line-height:1.5;color:#C6A15B;font-weight:bold;">
                    ◷ LECTURA ESTIMADA: ${lectura} MIN
                  </td>
                </tr>

              </table>

            </div>

            ${resumExecutiu}

            <div style="box-sizing:border-box;background:#FBF7EF;border:1.5px solid #C6A15B;border-radius:10px;padding:16px 20px;margin:0 0 24px;color:#3D2638;">
              <p style="font-size:14px;line-height:1.5;font-weight:600;color:#3D2638;margin:0 0 8px;">Al acabar, respon aquesta enquesta (és un minut) per a ajudar-me a millorar la qualitat del diari! </p>
              <p style="font-size:13px;line-height:1.4;margin:0;">
                <a href="https://forms.gle/QGSXSWcBFus2NopZ6" target="_blank" style="color:#3D2638;text-decoration:underline;font-weight:700;">Respondre l'enquesta</a>
              </p>
            </div>

            ${seccioHTML("01 · WORLD NEWS", targetaNoticiesHTML(data.stories, noticies, "en"))}

            ${incloureMapa ? `
              <div style="margin:26px 0 30px;text-align:center;">
                <img src="cid:dualRadarNewsMap" alt="World map showing the locations of the news stories, numbered to match the briefing"
                    width="640" style="display:block;width:100%;max-width:100%;height:auto;border:0;margin:0 auto;">
              </div>
            ` : ""}

            <hr style="border:0;border-top:1px solid #D9E2EC;margin:30px 0 24px;">

            ${seccioHTML("02 · LES NOTÍCIES EN CATALÀ", targetaNoticiesHTML(data.stories, noticies, "ca"))}

            ${seccioHTML("03 · UNA PÍNDOLA D'HISTÒRIA", historiaCa)}

            <hr style="border:0;border-top:1px solid #D9E2EC;margin:28px 0 22px;">

            ${seccioHTML("04 · QUÈ HEM DE SEGUIR ELS PRÒXIMS DIES?", perspectives)}

            <p style="font-size:11px;line-height:1.5;color:#7A8795;border-top:1px solid #E5E7EB;margin:28px 0 0;padding-top:12px;">
              Briefing generat amb IA a partir de fonts informatives. Consulta els articles originals enllaçats a cada notícia per ampliar-ne la informació.
            </p>

          </div>

        </body>
      </html>
    `;
  }

  function construirTextPla(data, noticies, dataAvui, numeroEdicio) {

    const lectura = Number(data.reading_time_min) || calcularTempsLectura(data);

    const lines = [

      "DUAL RADAR - UNDERSTAND YOUR WORLD.",

      dataAvui,

      "Edició número: " + String(numeroEdicio).padStart(3, "0"),

      "Lectura estimada: " + lectura + " minuts",

      "",

      "EL MÉS IMPORTANT D'AVUI"

    ];
    (data.executive_ca || []).forEach(x => lines.push("- " + x));
    function afegirNoticies(idioma) {

      lines.push("");

      lines.push(idioma === "en" ? "01 · WORLD NEWS" : "02 · LES NOTÍCIES EN CATALÀ");

      (data.stories || []).forEach((story, index) => {

        const font = noticies[Number(story.id) - 1];

        lines.push("");

        lines.push((index + 1) + ". " + (idioma === "en" ? story.title_en : story.title_ca));

        lines.push(idioma === "en" ? story.summary_en : story.summary_ca);

        if (font && font.enllac) lines.push("Font: " + font.enllac);

      });

    }
    afegirNoticies("en");

    afegirNoticies("ca");
    lines.push("");

    lines.push("03 · UNA PÍNDOLA D'HISTÒRIA");

    lines.push(data.history.title_ca);

    lines.push(data.history.summary_ca);
    lines.push("");

    lines.push("04 · QUÈ HEM DE SEGUIR ELS PRÒXIMS DIES?");

    lines.push("");

    lines.push("ESDEVENIMENTS CONFIRMATS");

    ((data.outlook && data.outlook.confirmed_ca) || []).forEach(x => lines.push("- " + x));

    lines.push("");

    lines.push("POSSIBLES ESCENARIS");

    ((data.outlook && data.outlook.scenarios_ca) || []).forEach(x => lines.push("- " + x));
    return lines.join("\n");

  }

  function comptarParaules(text) {

    const coincidencies = String(text || "").match(/[A-Za-zÀ-ÖØ-öø-ÿ0-9]+(?:['’\-][A-Za-zÀ-ÖØ-öø-ÿ0-9]+)*/g);

    return coincidencies ? coincidencies.length : 0;

  }

  function calcularTempsLectura(data) {

    let paraulesAnglès = 0;

    let paraulesCatalà = 0;
    (data.stories || []).forEach(story => {

      paraulesAnglès += comptarParaules(story.title_en) + comptarParaules(story.summary_en);

      paraulesCatalà += comptarParaules(story.title_ca) + comptarParaules(story.summary_ca);

    });
    paraulesCatalà += (data.executive_ca || []).reduce((total, item) => total + comptarParaules(item), 0);

    if (data.history) {

      paraulesCatalà += comptarParaules(data.history.title_ca) + comptarParaules(data.history.summary_ca);

    }

    if (data.outlook) {

      paraulesCatalà += (data.outlook.confirmed_ca || []).reduce((total, item) => total + comptarParaules(item), 0);

      paraulesCatalà += (data.outlook.scenarios_ca || []).reduce((total, item) => total + comptarParaules(item), 0);

    }
    return Math.max(1, Math.ceil(paraulesAnglès / 220 + paraulesCatalà / 230));

  }
