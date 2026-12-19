import { translationMemory } from "../translationMemory";

// translationMemory usa estado a nivel de modulo (memoryBuffer + cacheMap).
// Se limpia entre tests para aislar cada caso.
beforeEach(() => {
  translationMemory.clear();
});

// ---------------------------------------------------------------------------
// Comportamiento correcto: cache O(1) exact-match
// ---------------------------------------------------------------------------
describe("translationMemory: basic cache (get/add)", () => {
  it("returns undefined for unknown text", () => {
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBeUndefined();
  });

  it("caches and returns an exact match", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("hello");
  });

  it("scopes the cache per model (different model = miss)", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    expect(translationMemory.get("hola", "es", "en", "modelB")).toBeUndefined();
  });

  it("scopes the cache per language pair", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    expect(translationMemory.get("hola", "es", "fr", "modelA")).toBeUndefined();
  });

  it("falls back to the global '*' interpretation for any model", () => {
    translationMemory.add("hola", "manual", "es", "en", "*");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("manual");
    expect(translationMemory.get("hola", "es", "en", "modelB")).toBe("manual");
  });

  it("prefers the model-specific entry over the global '*'", () => {
    translationMemory.add("hola", "manual", "es", "en", "*");
    translationMemory.add("hola", "auto", "es", "en", "modelA");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("auto");
  });

  it("trims source/translated when caching and looking up", () => {
    translationMemory.add("  hola  ", "  hello  ", "es", "en", "modelA");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("hello");
  });

  it("ignores empty or trivial source/translated", () => {
    translationMemory.add("", "hello", "es", "en", "modelA");
    translationMemory.add("hola", "", "es", "en", "modelA");
    translationMemory.add("12345", "hello", "es", "en", "modelA"); // trivial (digits)
    expect(translationMemory.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Comportamiento correcto: remove / clear
// ---------------------------------------------------------------------------
describe("translationMemory: remove and clear", () => {
  it("removes a pair from the buffer and cache", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    translationMemory.remove("hola", "es", "en");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBeUndefined();
    expect(translationMemory.size).toBe(0);
  });

  it("clear() empties the buffer and cache", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    translationMemory.clear();
    expect(translationMemory.size).toBe(0);
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Comportamiento correcto: eviction LRU (MAX_MEMORY_ITEMS = 50)
// ---------------------------------------------------------------------------
describe("translationMemory: LRU eviction", () => {
  it("evicts the oldest item beyond MAX_MEMORY_ITEMS (50)", () => {
    for (let i = 0; i < 51; i++) {
      translationMemory.add(`text${i}`, `trans${i}`, "es", "en", "modelA");
    }
    expect(translationMemory.size).toBe(50);
    // El mas antiguo (text0) fue expulsado y su clave de cache borrada
    expect(translationMemory.get("text0", "es", "en", "modelA")).toBeUndefined();
    // El mas reciente (text50) sigue presente
    expect(translationMemory.get("text50", "es", "en", "modelA")).toBe("trans50");
  });
});

// ---------------------------------------------------------------------------
// Comportamiento correcto: contexto few-shot (getRelevant / buildMemoryMessages)
// ---------------------------------------------------------------------------
describe("translationMemory: few-shot context", () => {
  it("returns pairs for the matching language direction", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    const relevant = translationMemory.getRelevant("es", "en");
    expect(relevant).toHaveLength(1);
    expect(relevant[0].source).toBe("hola");
    expect(relevant[0].translated).toBe("hello");
  });

  it("aligns and returns reverse-direction pairs", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    const relevant = translationMemory.getRelevant("en", "es");
    expect(relevant).toHaveLength(1);
    expect(relevant[0].source).toBe("hello");
    expect(relevant[0].translated).toBe("hola");
  });

  it("skips pairs from unrelated language pairs", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    expect(translationMemory.getRelevant("fr", "de")).toHaveLength(0);
  });

  it("builds user/assistant message pairs", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    const messages = translationMemory.buildMemoryMessages("es", "en");
    expect(messages).toEqual([
      { role: "user", content: "hola" },
      { role: "assistant", content: "hello" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// FALLOS CORREGIDOS: cacheMap se mantiene sincronizado con memoryBuffer
// (antes: el dedup por source+langs huérfana claves de cacheMap -> memory leak
//  y traducciones eliminadas que resurgían vía get()).
// ---------------------------------------------------------------------------
describe("translationMemory: cacheMap stays in sync with the buffer (fixed)", () => {
  it("FIX 1: a removed translation does NOT resurface for another model", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    translationMemory.add("hola", "hi", "es", "en", "modelB"); // reemplaza el item de modelA
    translationMemory.remove("hola", "es", "en");
    expect(translationMemory.size).toBe(0);
    // La clave huérfana "modelA|..." ya no existe -> la traducción eliminada no resurge
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBeUndefined();
    expect(translationMemory.get("hola", "es", "en", "modelB")).toBeUndefined();
  });

  it("FIX 2: cacheMap does not accumulate orphaned entries across model switches", () => {
    for (let i = 0; i < 60; i++) {
      translationMemory.add("hola", `trans${i}`, "es", "en", `model${i}`);
    }
    expect(translationMemory.size).toBe(1); // el buffer deduplica a 1 item
    // Las claves de modelos viejos se borraron al reemplazar -> sin huérfanas
    expect(translationMemory.get("hola", "es", "en", "model0")).toBeUndefined();
    expect(translationMemory.get("hola", "es", "en", "model59")).toBe("trans59");
  });

  it("FIX: global '*' interpretations survive model-specific replacements", () => {
    translationMemory.add("hola", "manual", "es", "en", "*");
    translationMemory.add("hola", "auto", "es", "en", "modelA"); // splice del item "*"
    // La clave "*" se preserva -> la interpretación global sigue sirviendo de fallback
    expect(translationMemory.get("hola", "es", "en", "modelB")).toBe("manual");
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("auto");
  });

  it("FIX: re-adding the same model does not delete the freshly set key", () => {
    translationMemory.add("hola", "hello", "es", "en", "modelA");
    translationMemory.add("hola", "hello again", "es", "en", "modelA"); // mismo modelo
    expect(translationMemory.get("hola", "es", "en", "modelA")).toBe("hello again");
  });

  it("FIX: eviction still removes model-specific keys (cacheMap bounded)", () => {
    for (let i = 0; i < 55; i++) {
      translationMemory.add(`text${i}`, `trans${i}`, "es", "en", "modelA");
    }
    expect(translationMemory.size).toBe(50);
    // text0..text4 fueron expulsados -> sus claves se borraron
    expect(translationMemory.get("text0", "es", "en", "modelA")).toBeUndefined();
    expect(translationMemory.get("text54", "es", "en", "modelA")).toBe("trans54");
  });
});