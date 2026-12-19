/* eslint-disable @typescript-eslint/no-var-requires */
// ---------------------------------------------------------------------------
// CALIDAD DEL AI STT (ASR) — CAPA DE SERVIDOR
//
// Este suite testea api/_utils/asrHandler.js (el "motor de transcripcion"):
// como se parsea la respuesta del proveedor (NVIDIA SSE / Google), como se
// limpia el texto (tags, <thinking>, meta-texto) y como se normaliza el
// modelo/idioma. Se ubica bajo src/ porque el jest de CRA solo descubre tests
// dentro de src/ (roots), pero importa el handler real de api/.
//
// Las brechas de calidad se marcan con "GAP" y se afirma el comportamiento
// REAL actual (baseline de regresion).
// ---------------------------------------------------------------------------

jest.mock("https");
const asrHandler = require("../../../api/_utils/asrHandler");
const https = require("https");

const makeRes = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  send: jest.fn().mockReturnThis(),
  setHeader: jest.fn().mockReturnThis(),
  end: jest.fn().mockReturnThis(),
});

// Captura el payload enviado al proveedor para inspeccionarlo en los tests
let lastPayload: string | null = null;

// Simula la respuesta del proveedor (NVIDIA o Google) a traves de https.request
const mockProviderResponse = (statusCode: number, body: string) => {
  lastPayload = null;
  https.request.mockImplementation((_opts: any, callback: any) => {
    const dataHandlers: Array<(c: any) => void> = [];
    let endHandler: any = null;
    const proxyRes: any = {
      statusCode,
      on: (event: string, handler: any) => {
        if (event === "data") dataHandlers.push(handler);
        if (event === "end") endHandler = handler;
        return proxyRes;
      },
    };
    callback(proxyRes);
    dataHandlers.forEach((h) => h(Buffer.from(body)));
    if (endHandler) endHandler();
    return {
      on: jest.fn(),
      setTimeout: jest.fn(),
      end: jest.fn((p: string) => {
        lastPayload = p;
      }),
      destroy: jest.fn(),
    };
  });
};

const nvidiaReq = (overrides: Record<string, any> = {}) => ({
  body: {
    provider: "nvidia",
    apiKey: "test-key",
    audio: "Zm9vYmFy",
    language: "es",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    ...overrides,
  },
});

const sse = (...contents: string[]) =>
  contents
    .map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}`)
    .concat("data: [DONE]")
    .join("\n");

// ---------------------------------------------------------------------------
describe("asrHandler: NVIDIA SSE parsing", () => {
  it("concatenates delta.content across SSE chunks", async () => {
    mockProviderResponse(200, sse("Hola ", "mundo"));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });

  it("ignores malformed SSE lines without breaking the rest", async () => {
    const body = [
      'data: {"choices":[{"delta":{"content":"Hola"}}]}',
      "data: {broken json",
      'data: {"choices":[{"delta":{"content":" mundo"}}]}',
      "data: [DONE]",
    ].join("\n");
    mockProviderResponse(200, body);
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });

  it("handles 'data:' lines WITHOUT a space after the colon", async () => {
    // El spec SSE permite un espacio opcional tras "data:"; algunos proveedores
    // envian "data:{...}" y antes se ignoraban en silencio.
    const body = [
      'data:{"choices":[{"delta":{"content":"Hola"}}]}',
      'data:{"choices":[{"delta":{"content":" mundo"}}]}',
      "data:[DONE]",
    ].join("\n");
    mockProviderResponse(200, body);
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });
});

// ---------------------------------------------------------------------------
describe("asrHandler: Google parsing", () => {
  it("extracts candidates[0].content.parts[0].text", async () => {
    mockProviderResponse(
      200,
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hola mundo" }] } }] })
    );
    const res = makeRes();
    await asrHandler(
      { body: { provider: "google", apiKey: "k", audio: "Zm9v", language: "es", model: "google/gemini-3.5-flash" } },
      res,
      100
    );
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });
});

// ---------------------------------------------------------------------------
describe("asrHandler: meta / prompt-leakage filtering", () => {
  it("empties the text when the model reports no speech", async () => {
    mockProviderResponse(200, sse("There's no speech in the audio."));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "" });
  });

  it("empties the text when the model leaks the system prompt", async () => {
    mockProviderResponse(200, sse("YOUR ROLE AS THE AI is to transcribe the audio exactly as spoken."));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "" });
  });

  it("GAP: legitimate dictation containing 'not provided' is wrongly emptied", async () => {
    // /not provided/i NO esta anclado: cualquier transcript que lo contenga se
    // descarta -> PERDIDA DE DATOS. Deberia preservarse el texto.
    mockProviderResponse(200, sse("The document was not provided by the caller."));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "" }); // comportamiento actual (bug)
  });

  it("GAP: 'I can't hear you' dictation is wrongly emptied", async () => {
    // /I (can'?t|cannot|don'?t) (hear|detect|find)/i no esta anclado: un
    // interprete que dicta "I can't hear you" pierde la transcripcion.
    mockProviderResponse(200, sse("Sir, I can't hear you, please repeat."));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "" }); // comportamiento actual (bug)
  });
});

// ---------------------------------------------------------------------------
describe("asrHandler: tag extraction and thinking removal", () => {
  it("extracts text wrapped in <output> tags", async () => {
    mockProviderResponse(200, sse("<output>Hola mundo</output>"));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });

  it("removes <thinking> blocks and keeps the transcription", async () => {
    mockProviderResponse(200, sse("<thinking>let me think</thinking>Hola mundo"));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.json).toHaveBeenCalledWith({ text: "Hola mundo" });
  });
});

// ---------------------------------------------------------------------------
describe("asrHandler: model / language normalization", () => {
  it("falls back to the default model for unknown nvidia models", async () => {
    mockProviderResponse(200, sse("ok"));
    const res = makeRes();
    await asrHandler(nvidiaReq({ model: "nvidia/unknown-model" }), res, 100);
    expect(JSON.parse(lastPayload!).model).toBe("nvidia/nemotron-3-nano-omni-30b-a3b-reasoning");
  });

  it("normalizes language 'auto' to the multi-language instruction", async () => {
    mockProviderResponse(200, sse("ok"));
    const res = makeRes();
    await asrHandler(nvidiaReq({ language: "auto" }), res, 100);
    expect(JSON.parse(lastPayload!).messages[0].content).toContain(
      "Detect the spoken language automatically."
    );
  });

  it("uses the primary-language instruction for a specific language", async () => {
    mockProviderResponse(200, sse("ok"));
    const res = makeRes();
    await asrHandler(nvidiaReq({ language: "es" }), res, 100);
    expect(JSON.parse(lastPayload!).messages[0].content).toContain("The primary spoken language is es");
  });
});

// ---------------------------------------------------------------------------
describe("asrHandler: validation and error handling", () => {
  it("rejects a payload over MAX_ASR_BODY with 413", async () => {
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 16 * 1024 * 1024);
    expect(res.status).toHaveBeenCalledWith(413);
  });

  it("rejects a missing API key with 401", async () => {
    const res = makeRes();
    await asrHandler({ body: { provider: "nvidia", audio: "Zm9v", language: "es" } }, res, 100);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("rejects missing audio with 400", async () => {
    const res = makeRes();
    await asrHandler({ body: { provider: "nvidia", apiKey: "k", language: "es" } }, res, 100);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("forwards the provider error body on non-200", async () => {
    mockProviderResponse(429, JSON.stringify({ error: "rate limited" }));
    const res = makeRes();
    await asrHandler(nvidiaReq(), res, 100);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith({ error: "rate limited" });
  });
});