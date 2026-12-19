import { computeInterimNext, applyClosingPunctuation } from "../dictationMerge";
import { addPunctuation } from "../punctuationLogic";

// ---------------------------------------------------------------------------
// CALIDAD DEL SPEECH-TO-TEXT NATIVO (Web Speech API / react-speech-recognition)
//
// El navegador devuelve transcripts TIPICAMENTE EN MINUSCULAS Y SIN PUNTUACION.
// Este suite simula sesiones de dictado COMPLETAS exactamente como las
// maneja useTranslationTextFieldLogic y evalua la calidad del TEXTO FINAL:
//
//   interim  -> computeInterimNext   (escritura estable, SIN puntuacion)
//   cierre   -> applyClosingPunctuation -> addPunctuation (marca terminal)
//
// Las 5 brechas de calidad detectadas en la auditoria fueron CORREGIDAS en
// punctuationLogic.ts (GAP 1-4) y useTranslationTextFieldLogic.ts (GAP 5).
// Esta suite afirma el comportamiento CORREGIDO y agrega tests de seguridad
// para verificar que las correcciones NO introducen falsos positivos.
// ---------------------------------------------------------------------------

// Reproduce el ciclo de vida de una sesion de dictado nativo:
//  - textAtMicStart = prefix (texto ya escrito antes de pulsar el microfono)
//  - micPrefixLen   = prefix.length
//  - cada interim reescribe via computeInterimNext
//  - al cerrar, applyClosingPunctuation puntua SOLO la cola dictada
const runNativeSession = (prefix: string, interimStream: string[]): string => {
  // GAP 5 FIX (refleja el hook): el texto al iniciar el mic se recorta de
  // espacios finales para que el prefijo no genere un doble espacio.
  const base = prefix.trimEnd();
  let text = base;
  const micPrefixLen = base.length;
  for (const interim of interimStream) {
    const fullText = (base ? base + " " : "") + interim;
    const next = computeInterimNext(text, fullText);
    if (next !== null) text = next;
  }
  const body = (interimStream[interimStream.length - 1] ?? "").trim();
  if (!body) return text;
  return applyClosingPunctuation(text, Math.min(micPrefixLen, text.length), body);
};

// ---------------------------------------------------------------------------
// CALIDAD: formato de la oracion (lo que el usuario ve al terminar de dictar)
// ---------------------------------------------------------------------------
describe("Native STT quality: sentence formatting", () => {
  it("capitalizes the first letter of a declarative dictation", () => {
    expect(runNativeSession("", ["yo quiero ir al mercado a comprar pan"]))
      .toBe("Yo quiero ir al mercado a comprar pan.");
  });

  it("capitalizes and punctuates a question whose first word is interrogative", () => {
    expect(runNativeSession("", ["donde esta la estacion de tren"]))
      .toBe("Donde esta la estacion de tren?");
  });

  it("capitalizes an exclamation", () => {
    expect(runNativeSession("", ["cuidado con el perro"]))
      .toBe("Cuidado con el perro!");
  });

  it("adds a comma after a single-word introductory phrase", () => {
    expect(runNativeSession("", ["bueno el informe ya esta listo"]))
      .toBe("Bueno, el informe ya esta listo.");
  });

  it("keeps the interpreter vocative and capitalizes the sentence", () => {
    expect(runNativeSession("", ["interpreter digame que paso"]))
      .toBe("Interpreter digame que paso.");
  });

  it("preserves inverted question marks and forces the matching ending", () => {
    expect(runNativeSession("", ["¿como estas hoy"]))
      .toBe("¿como estas hoy?");
  });
});

// ---------------------------------------------------------------------------
// CALIDAD: estabilidad del interim (sin parpadeo ni reescritura del head)
// ---------------------------------------------------------------------------
describe("Native STT quality: interim stability", () => {
  it("never shows trailing punctuation while the user is still listening", () => {
    const stream = ["yo", "yo quiero", "yo quiero ir", "yo quiero ir al mercado"];
    let text = "";
    for (const interim of stream) {
      const next = computeInterimNext(text, interim);
      if (next !== null) text = next;
      expect(/[.!?]$/.test(text)).toBe(false);
    }
  });

  it("keeps the stable head when the browser revises a word mid-sentence", () => {
    // El navegador primero escucha "casa" y luego corrige a "caza"
    const result = runNativeSession("", [
      "yo quiero una casa grande",
      "yo quiero una caza grande",
    ]);
    expect(result).toBe("Yo quiero una caza grande.");
  });

  it("does not duplicate words when an interim only extends the text", () => {
    const result = runNativeSession("", ["hola", "hola mundo", "hola mundo cruel"]);
    expect(result).toBe("Hola mundo cruel.");
  });
});

// ---------------------------------------------------------------------------
// CALIDAD: sesiones con texto previo ya escrito
// ---------------------------------------------------------------------------
describe("Native STT quality: session with existing text", () => {
  it("punctuates only the new tail; the head survives byte-identical", () => {
    // El texto al iniciar el mic NO termina en espacio: el hook agrega uno solo
    expect(runNativeSession("Hola.", ["cual es su nombre"]))
      .toBe("Hola. Cual es su nombre?");
  });

  it("appends after a head that does NOT end in punctuation", () => {
    expect(runNativeSession("Texto sin cerrar", ["y ademas esto"]))
      .toBe("Texto sin cerrar Y ademas esto.");
  });
});

// ---------------------------------------------------------------------------
// CALIDAD: brechas CORREGIDAS (antes de la auditoria cada una fallaba)
// ---------------------------------------------------------------------------
describe("Native STT quality: fixed gaps (corrected behavior)", () => {
  it("GAP 1 FIXED: a question whose interrogative word is NOT first now gets '?'", () => {
    // clitico "me" + interrogativo "donde" en cualquier posicion -> pregunta
    expect(runNativeSession("", ["me puedes decir donde esta el banco"]))
      .toBe("Me puedes decir donde esta el banco?");
  });

  it("GAP 2 FIXED: a Spanish exclamation starting with 'que' now gets '!'", () => {
    // "que calor" es exclamativo -> "!" en vez de "?"
    expect(runNativeSession("", ["que calor hace hoy"]))
      .toBe("Que calor hace hoy!");
  });

  it("GAP 3 FIXED: multi-word intro phrases ('o sea') now get a comma", () => {
    expect(runNativeSession("", ["o sea tu nunca me escuchas"]))
      .toBe("O sea, tu nunca me escuchas.");
  });

  it("GAP 3 FIXED: 'sin embargo' and 'por lo tanto' also get a comma", () => {
    expect(runNativeSession("", ["sin embargo yo pienso lo contrario"]))
      .toBe("Sin embargo, yo pienso lo contrario.");
    expect(runNativeSession("", ["por lo tanto no vine"]))
      .toBe("Por lo tanto, no vine.");
  });

  it("GAP 4 FIXED: known proper nouns are restored to uppercase", () => {
    expect(addPunctuation("viaje a europa en mayo")).toBe("Viaje a Europa en mayo.");
    expect(addPunctuation("vivo en espana")).toBe("Vivo en Espana.");
  });

  it("GAP 5 FIXED: a prefix ending in space does not produce a double space", () => {
    expect(runNativeSession("Hola. ", ["cual es su nombre"]))
      .toBe("Hola. Cual es su nombre?");
  });
});

// ---------------------------------------------------------------------------
// CALIDAD: seguridad de las correcciones (sin falsos positivos)
// ---------------------------------------------------------------------------
describe("Native STT quality: no false positives from the fixes", () => {
  it("GAP 1 safety: a declarative with an embedded question stays a period", () => {
    // "quiero saber donde vive" contiene "donde" pero NO empieza con clitico,
    // asi que el detector de preguntas no engaña
    expect(runNativeSession("", ["quiero saber donde vive"]))
      .toBe("Quiero saber donde vive.");
  });

  it("GAP 1 safety: 'me puede doler' (declarative, no interrogative) stays a period", () => {
    expect(runNativeSession("", ["me puede doler la cabeza"]))
      .toBe("Me puede doler la cabeza.");
  });

  it("GAP 2 safety: 'que hora es' (question) stays '?' not '!'", () => {
    // "hora" no esta en QUE_EXCLAMATION_WORDS -> sigue siendo pregunta
    expect(runNativeSession("", ["que hora es"]))
      .toBe("Que hora es?");
  });

  it("GAP 4 safety: common nouns are not capitalized", () => {
    // "luna" y "cielo" son sustantivos comunes, no nombres propios
    expect(addPunctuation("la luna brilla en el cielo")).toBe("La luna brilla en el cielo.");
  });
});