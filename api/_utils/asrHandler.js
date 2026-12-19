const https = require("https");
const { MAX_ASR_BODY } = require("./config");

module.exports = async (req, res, contentLength) => {
  if (contentLength > MAX_ASR_BODY) {
    return res.status(413).json({ error: "Payload too large" });
  }

  const reqProvider = (req.body && req.body.provider) || "nvidia";
  const apiKey = (req.body && req.body.apiKey) || "";
  if (!apiKey) {
    return res.status(401).json({ error: `API key requerida para ASR (${reqProvider})` });
  }

  let model = req.body.model || "";
  if (reqProvider === "nvidia") {
    const ALLOWED_ASR_MODELS = new Set(['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'nvidia/canary-1b-asr']);
    model = ALLOWED_ASR_MODELS.has(model) ? model : "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
  } else if (reqProvider === "google") {
    model = model.replace("google/", "");
    if (!model) model = "gemini-3.5-flash";
  }

  const { audio, language, mime } = req.body;
  if (!audio) {
    return res.status(400).json({ error: "audio (base64) es requerido" });
  }

  // El cliente manda "auto" en autodeteccion; normalizar a "multi" para no
  // emitir "The spoken language is auto" (no es un idioma valido).
  const lang = (!language || language === "auto" || language === "auto-detect") ? "multi" : language;
  const contentType = mime || "audio/wav";
  const cleanContentType = contentType.split(';')[0];

  // "primary" (no "the language is X"): el declarante puede mezclar idiomas
  // (code-switching). Un idioma unico estricto hacia que el modelo OMITIERA o
  // forzara al espanol los nombres de calle/marcas/palabras en ingles.
  const langInstruction = lang === "multi"
    ? "Detect the spoken language automatically."
    : `The primary spoken language is ${lang}, but the speaker may switch languages mid-sentence.`;

  const contextInstruction = `\nCONTEXT ABOUT THE USER'S JOB (FOR YOUR UNDERSTANDING ONLY):\nThe user you are assisting is a professional over-the-phone interpreter. Their job involves strict training where they must interpret in the 1st person, maintain neutrality, and not break character or assist the parties directly. They use specific 3rd person phrases (e.g. "The interpreter needs repetition") only when necessary.\n\nThat is the USER'S job. YOUR ROLE AS THE AI is to transcribe the text exactly as spoken to help them. You MUST NOT try to do the user's job or intervene in the scenarios.`;

  const systemPromptText = `You are a highly precise speech-to-text transcription engine.
Your ONLY task is to transcribe the audio exactly as spoken.
${langInstruction}${contextInstruction}

CRITICAL RULES:
1. Output ONLY the transcribed text.
2. NO explanations, NO formatting (no markdown, no bold), NO quotes around the text.
3. DO NOT add any conversational filler (e.g., "Here is the transcription:").
4. If there is no speech, return an empty string.
5. CODE-SWITCHING & PROPER NOUNS (MANDATORY): Transcribe every word in the SAME language exactly as it was spoken. When the speaker embeds foreign-language words inside the main language (e.g. English street/place names, addresses, brands, or terms spoken during Spanish speech), KEEP them in their ORIGINAL language and spelling. NEVER translate, localize, phonetically rewrite, or OMIT them. The foreign words must appear in the transcript even if the rest is in another language.`;

  let payloadStr = "";
  let options = {};

  if (reqProvider === "google") {
    payloadStr = JSON.stringify({
      contents: [
        {
          parts: [
            { text: systemPromptText },
            { inlineData: { mimeType: cleanContentType, data: audio } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 1024
      }
    });
    options = {
      hostname: "generativelanguage.googleapis.com",
      path: `/v1beta/models/${model}:generateContent?key=${apiKey}`,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payloadStr),
      },
    };
  } else {
    payloadStr = JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPromptText },
        {
          role: "user",
          content: [
            { type: "audio_url", audio_url: { url: `data:${cleanContentType};base64,${audio}` } }
          ]
        }
      ],
      max_tokens: 512,
      temperature: 0,
      ...(model === "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"
        ? { chat_template_kwargs: { enable_thinking: false } }
        : {}),
      stream: true
    });
    options = {
      hostname: "integrate.api.nvidia.com",
      path: "/v1/chat/completions",
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payloadStr),
      },
    };
  }

  try {
    const { statusCode, raw } = await new Promise((resolve, reject) => {
      const proxyReq = https.request(options, (proxyRes) => {
        const chunks = [];
        proxyRes.on("data", (c) => chunks.push(c));
        proxyRes.on("end", () => {
          resolve({ statusCode: proxyRes.statusCode, raw: Buffer.concat(chunks).toString() });
        });
      });
      proxyReq.on("error", reject);
      proxyReq.setTimeout(45000, () => { proxyReq.destroy(); reject(new Error("ASR request timed out")); });
      proxyReq.end(payloadStr);
    });

    let transcribedText = "";
    
    if (statusCode === 200) {
      if (reqProvider === "google") {
        let parsed;
        try { parsed = JSON.parse(raw); } catch {
          return res.status(statusCode).send(raw);
        }
        const candidate = parsed.candidates && parsed.candidates[0];
        if (candidate && candidate.content && candidate.content.parts && candidate.content.parts[0]) {
          transcribedText = (candidate.content.parts[0].text || "").trim();
        }
      } else {
        // SSE parsing for NVIDIA stream: true. The SSE spec allows an optional
        // single space after "data:", so accept BOTH "data: <payload>" and
        // "data:<payload>" (previously only the spaced form was matched, so a
        // provider sending "data:{...}" would be silently ignored).
        const lines = raw.split("\n");
        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine || !trimmedLine.startsWith("data:")) continue;
          const payload = trimmedLine.slice(5).trim();
          if (payload === "[DONE]") continue;
          try {
            const data = JSON.parse(payload);
            const content = data.choices?.[0]?.delta?.content || data.delta?.text || "";
            transcribedText += content;
          } catch {
            // ignore parse errors for partial chunks
          }
        }
        
        // Extraer texto limpio de etiquetas si las hay (como <thinking> u otras)
        const extractRegex = /<(?:translation|traduccion|interpretacion|output|result|final_translation)>([\s\S]*?)(?:<\/(?:translation|traduccion|interpretacion|output|result|final_translation)>|$)/i;
        const match = transcribedText.match(extractRegex);
        if (match) {
          transcribedText = match[1].replace(/^\s*\n/, "").trim();
        } else {
          transcribedText = transcribedText.replace(/<(?:thinking|think)>[\s\S]*?(?:<\/(?:thinking|think)>|$)/gi, "").trim();
        }
      }
      
      const metaPatterns = [
        /^we need to/i,
        /^the user gave/i,
        /^there'?s no speech/i,
        /^no (?:speech|audio|sound)/i,
        /return empty string/i,
        /not provided/i,
        /no audio content/i,
        /no transcri/i,
        /I (?:can'?t|cannot|don'?t) (?:hear|detect|find)/i,
        /the audio (?:is|appears|seems) (?:empty|silent|blank)/i,
      ];
      
      const promptLeakagePatterns = [
        /professional over-the-phone interpreter/i,
        /interpret in the 1st person/i,
        /maintain neutrality/i,
        /not break character/i,
        /The interpreter needs repetition/i,
        /That is the USER'?S job/i,
        /YOUR ROLE AS THE AI/i,
        /transcribe the audio exactly as spoken/i,
        /Output ONLY the transcribed text/i,
        /NO explanations, NO formatting/i,
        /DO NOT add any conversational filler/i,
      ];
      
      if (metaPatterns.some(p => p.test(transcribedText)) || promptLeakagePatterns.some(p => p.test(transcribedText))) {
        transcribedText = "";
      }
      
      return res.status(200).json({ text: transcribedText });
    }

    let errorData;
    try { errorData = JSON.parse(raw); } catch { errorData = raw; }
    return res.status(statusCode).json(errorData);
  } catch (err) {
    console.error("ASR proxy error:", err);
    return res.status(502).json({ error: "An error occurred while processing the request." });
  }
};
