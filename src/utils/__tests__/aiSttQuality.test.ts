import { mergeSharedOverlap } from "../dictationMerge";
import { isFatalError, isMobileDevice } from "../aiSttLogic";

// ---------------------------------------------------------------------------
// CALIDAD DEL AI STT (ASR) — CAPA DE CLIENTE
//
// El modelo de AI STT devuelve chunks YA PUNTUADOS. El cliente los ensambla
// con mergeSharedOverlap (cola serial, en orden hablado). Este suite evalua:
//  - ensamblado de chunks (orden, dedup, code-switching)  <- calidad de texto
//  - clasificacion de errores (isFatalError)
//  - deteccion de dispositivo movil (isMobileDevice)  <- ASR es desktop-only
//
// (blobToWavBase64 se extrajo a aiSttLogic.ts para testeabilidad; sus tests
//  de audio requieren mock de AudioContext y son trabajo futuro.)
// ---------------------------------------------------------------------------

// Simula el ensamblado de una sesion AI STT, fiel al hook real:
//  - sendAudioChunk recorta cada chunk (data.text.trim()) y omite los vacios
//  - onChunkRef fusiona con mergeSharedOverlap en orden serial
const runAiSttSession = (chunks: string[]): string => {
  let text = "";
  for (const raw of chunks) {
    const chunk = raw.trim();
    if (!chunk) continue;
    text = mergeSharedOverlap(text, chunk);
  }
  return text;
};

// ---------------------------------------------------------------------------
describe("AI STT quality: chunk assembly", () => {
  it("assembles pre-punctuated model chunks in spoken order", () => {
    expect(runAiSttSession(["Hola buenas. ", "¿Cómo estás?"]))
      .toBe("Hola buenas. ¿Cómo estás?");
  });

  it("deduplicates words repeated across chunk boundaries", () => {
    // El ASR repite la ultima palabra entre ventanas consecutivas
    expect(runAiSttSession(["me gusta el", "el pescado frito"]))
      .toBe("me gusta el pescado frito");
  });

  it("preserves code-switching (foreign words kept as spoken)", () => {
    // El prompt del ASR exige mantener nombres/marcas en su idioma original
    expect(runAiSttSession(["Quiero ir al", "downtown area today"]))
      .toBe("Quiero ir al downtown area today");
  });

  it("ignores empty chunks without adding stray spaces", () => {
    expect(runAiSttSession(["Hola.", "", "mundo."]))
      .toBe("Hola. mundo.");
  });

  it("keeps the stable head byte-identical when appending a new chunk", () => {
    const before = "primera oracion completa.";
    const after = mergeSharedOverlap(before, "segunda oracion tambien.");
    expect(after.startsWith(before)).toBe(true);
  });

  it("drops a chunk fully already present at the end of the text", () => {
    expect(mergeSharedOverlap("hola mundo", "hola mundo")).toBe("hola mundo");
  });
});

// ---------------------------------------------------------------------------
// REGRESSION: word-gluing at chunk boundaries (the ES<->EN "edge case").
// mergeSharedOverlap used to accept a 1-character "overlap", so two adjacent
// words that merely shared a boundary letter got glued without a space:
//   "...me parece" + "excelente..."  ->  "...parecexcelente..."
//   "hola" + "amigo"                 ->  "holamigo"
// Only a WHOLE-WORD repetition (a real ASR repeat across chunks) may be
// deduplicated; a coincidental single-letter match must join with a space.
// ---------------------------------------------------------------------------
describe("AI STT quality: no word-gluing at chunk boundaries", () => {
  it("does not glue 'parece' + 'excelente' when a chunk boundary splits them", () => {
    expect(
      mergeSharedOverlap("Creo que este modelo me parece", "excelente asi que no vamos")
    ).toBe("Creo que este modelo me parece excelente asi que no vamos");
  });

  it("does not glue words on a 1-character coincidence", () => {
    expect(mergeSharedOverlap("hola", "amigo")).toBe("hola amigo");
    expect(mergeSharedOverlap("una casa", "azul")).toBe("una casa azul");
  });

  it("still deduplicates a genuine whole-word repetition", () => {
    expect(mergeSharedOverlap("me gusta el", "el pescado frito")).toBe(
      "me gusta el pescado frito"
    );
  });

  it("assembles a multi-chunk session without gluing any boundary", () => {
    expect(
      runAiSttSession([
        "Creo que este modelo me parece",
        "excelente asi que no vamos a adivinar",
      ])
    ).toBe("Creo que este modelo me parece excelente asi que no vamos a adivinar");
  });
});

// ---------------------------------------------------------------------------
describe("AI STT quality: error classification (isFatalError)", () => {
  it("treats API key / auth errors as fatal", () => {
    expect(isFatalError("Invalid API key")).toBe(true);
    expect(isFatalError("401 Unauthorized")).toBe(true);
    expect(isFatalError("403 Forbidden")).toBe(true);
    expect(isFatalError("API key requerida para ASR (nvidia)")).toBe(true);
  });

  it("treats transient errors as non-fatal", () => {
    expect(isFatalError("network timeout")).toBe(false);
    expect(isFatalError("500 internal server error")).toBe(false);
    expect(isFatalError("ASR request timed out")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("AI STT quality: mobile detection (isMobileDevice)", () => {
  const realNavigator = global.navigator;

  const setNavigator = (userAgent: string, maxTouchPoints = 0) => {
    Object.defineProperty(global, "navigator", {
      value: { userAgent, maxTouchPoints },
      configurable: true,
      writable: true,
    });
  };

  afterEach(() => {
    Object.defineProperty(global, "navigator", {
      value: realNavigator,
      configurable: true,
      writable: true,
    });
  });

  it("blocks phones and tablets (ASR is desktop-only)", () => {
    setNavigator("Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X)");
    expect(isMobileDevice()).toBe(true);
    setNavigator("Mozilla/5.0 (Linux; Android 13; SM-G991B)");
    expect(isMobileDevice()).toBe(true);
    setNavigator("Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)");
    expect(isMobileDevice()).toBe(true);
  });

  it("allows desktop browsers (incl. touch-screen Windows laptops)", () => {
    setNavigator("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    expect(isMobileDevice()).toBe(false);
    setNavigator("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
    expect(isMobileDevice()).toBe(false);
    // Windows touch laptop: UA has no Mac/mobile tokens -> stays allowed
    setNavigator("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10);
    expect(isMobileDevice()).toBe(false);
  });
});