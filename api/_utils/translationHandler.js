const https = require("https");
const { PROVIDERS, MAX_TRANSLATE_BODY } = require("./config");
const { checkRateLimit, cleanupRateLimiter } = require("./rateLimiter");

// Agente HTTPS compartido con keepAlive. Se declara a nivel de modulo para que
// persista entre invocaciones dentro de la misma instancia (warm) del serverless:
// asi la conexion TLS ya establecida se reutiliza en peticiones sucesivas al mismo
// hostname del proveedor, ahorrando el handshake (~100-300 ms) de cada request.
const KEEPALIVE_AGENT = new https.Agent({
  keepAlive: true,
  maxSockets: 128,
  keepAliveMsecs: 60000,
});

module.exports = async (req, res, contentLength) => {
  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : (req.body?.apiKey || "");
  let provider = (req.body && req.body.provider) || "";
  if (!provider) {
    provider = "nvidia";
  }

  const providerConfig = PROVIDERS[provider];
  if (!providerConfig) {
    return res.status(400).json({ error: `Provider desconocido: ${provider}` });
  }

  if (!apiKey) {
    return res.status(401).json({ error: `API key requerida para ${provider}` });
  }

  const cleanBody = { ...req.body };
  delete cleanBody.apiKey;
  delete cleanBody.provider;

  if (contentLength > MAX_TRANSLATE_BODY) {
    return res.status(413).json({ error: "Payload too large" });
  }

  cleanupRateLimiter(Date.now());
  if (!checkRateLimit(req)) {
    return res.status(429).json({ error: "Too Many Requests" });
  }

  const isStreaming = cleanBody.stream === true;

  let textLength = 0;
  if (cleanBody.messages && cleanBody.messages.length > 0) {
    const lastMsg = cleanBody.messages[cleanBody.messages.length - 1];
    textLength = lastMsg.content ? lastMsg.content.length : 0;
  }

  // Modelos de razonamiento (Nemotron Omni, etc.) pueden tardar mucho en su
  // "thinking" oculto incluso con texto corto; se les da un piso de timeout mayor
  // para evitar abort prematuro (504). Coherente con getAdaptiveTimeout en el cliente.
  // Excepcion: Nemotron Bolt es instruct pese a llevar "nemotron" en el id
  // (registro: reasoning:false), y los modelos con enable_thinking:false tampoco piensan.
  const modelId = typeof cleanBody.model === "string" ? cleanBody.model.toLowerCase() : "";
  const thinkingDisabled = cleanBody.chat_template_kwargs?.enable_thinking === false;
  const isLargeModel = modelId.includes("ultra") || modelId.includes("550b");
  const isReasoning =
    !thinkingDisabled &&
    !modelId.includes("bolt") &&
    (modelId.includes("nemotron") || modelId.includes("reasoning") || modelId.includes("think"));

  let timeoutMs = 30000;
  if (isReasoning || isLargeModel) timeoutMs = textLength > 2000 ? 180000 : 120000;
  if (textLength > 5000) timeoutMs = Math.max(timeoutMs, 120000);
  else if (textLength > 2000) timeoutMs = Math.max(timeoutMs, 90000);
  else if (textLength > 500) timeoutMs = Math.max(timeoutMs, 60000);

  const clientTimeout = req.headers['x-request-timeout'];
  if (clientTimeout && !isNaN(parseInt(clientTimeout))) {
    timeoutMs = Math.max(timeoutMs, parseInt(clientTimeout));
  }
  if (isStreaming) {
    return new Promise((resolve) => {
      const bodyStr = JSON.stringify(cleanBody);
      const headers = {
        host: providerConfig.hostname,
        [providerConfig.authHeaderName]: providerConfig.authHeader(apiKey),
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(bodyStr),
        ...(providerConfig.extraHeaders || {}),
      };

      const options = {
        hostname: providerConfig.hostname,
        path: providerConfig.path,
        method: "POST",
        headers,
        agent: KEEPALIVE_AGENT,
      };

      const proxyReq = https.request(options, (proxyRes) => {
        const safeHeaders = {};
        // Strip transfer-encoding and content-length to let Node.js automatically manage them safely
        const allowedHeaders = ['content-type', 'cache-control', 'content-encoding'];
        for (const key of allowedHeaders) {
          if (proxyRes.headers[key]) safeHeaders[key] = proxyRes.headers[key];
        }
        res.writeHead(proxyRes.statusCode, safeHeaders);
        proxyRes.pipe(res);
        proxyRes.on('end', () => resolve());
      });
      proxyReq.on("error", (err) => {
        if (!res.headersSent) res.status(502).json({ error: "Proxy stream error" });
        else res.end();
        resolve();
      });
      proxyReq.setTimeout(timeoutMs, () => { 
        proxyReq.destroy(); 
        if (!res.headersSent) res.status(504).json({ error: "Translation request timed out" });
        else res.end();
        resolve();
      });
      proxyReq.end(bodyStr);
    });
  }

  return new Promise((resolve) => {
    const bodyStr = JSON.stringify(cleanBody);
    const headers = {
      host: providerConfig.hostname,
      [providerConfig.authHeaderName]: providerConfig.authHeader(apiKey),
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(bodyStr),
      ...(providerConfig.extraHeaders || {}),
    };

    const options = {
      hostname: providerConfig.hostname,
      path: providerConfig.path,
      method: "POST",
      headers,
      agent: KEEPALIVE_AGENT,
    };

    const proxyReq = https.request(options, (proxyRes) => {
      const chunks = [];
      proxyRes.on("data", (chunk) => chunks.push(chunk));
      proxyRes.on("end", () => {
        try {
          const proxyBody = Buffer.concat(chunks);
          let data;
          if (proxyRes.statusCode === 200) {
            data = JSON.parse(proxyBody.toString());
          } else {
            try { data = JSON.parse(proxyBody.toString()); } catch { data = proxyBody.toString(); }
          }
          res.status(proxyRes.statusCode).json(data);
          resolve();
        } catch {
          res.status(502).json({ error: "Invalid provider response" });
          resolve();
        }
      });
    });
    proxyReq.on("error", () => {
      if (!res.headersSent) res.status(500).json({ error: "Proxy error" });
      resolve();
    });
    proxyReq.setTimeout(timeoutMs, () => {
      proxyReq.destroy();
      if (!res.headersSent) res.status(504).json({ error: "Translation request timed out" });
      resolve();
    });
    proxyReq.end(bodyStr);
  });
};
