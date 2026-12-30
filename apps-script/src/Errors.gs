// SPDX-License-Identifier: MPL-2.0
  // Elimina qualsevol credencial que pugui aparèixer dins d'una URL d'error.
  function missatgeErrorSenseSecrets(error) {
    const message = String(error && error.message ? error.message : error || "Error desconegut");
    return message
      .replace(/([?&]key=)[^&\s"'<>]*/gi, "$1[REDACTED]")
      .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]");
  }

  function crearErrorSenseSecrets(error) {
    const safe = new Error(missatgeErrorSenseSecrets(error));
    if (error && typeof error === "object") {
      if (error.retryable !== undefined) safe.retryable = error.retryable;
      if (error.httpStatus !== undefined) safe.httpStatus = error.httpStatus;
      if (error.retryAfterMs !== undefined) safe.retryAfterMs = error.retryAfterMs;
    }
    return safe;
  }
