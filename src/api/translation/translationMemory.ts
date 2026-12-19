import { isTrivialText } from "./filters";

export interface TranslationPair {
  source: string;
  translated: string;
  sourceLang: string;
  targetLang: string;
  modelId: string;
  timestamp: number;
}

const MAX_MEMORY_ITEMS = 50;
const MAX_PAIRS_PER_REQUEST = 10;

// O(N) buffer — used to build few-shot context messages for the model
const memoryBuffer: TranslationPair[] = [];

// O(1) Map — used for instant exact-match cache lookups (keyed PER MODEL so that
// switching models forces a fresh translation instead of reusing another model's result)
const cacheMap = new Map<string, string>();

const getCacheKey = (source: string, sourceLang: string, targetLang: string, modelId: string): string =>
  `${modelId}|${sourceLang}:${targetLang}:${source.trim()}`;


// MEMORIA DE TRADUCCIÓN — BUFFER EN MEMORIA + CACHE O(1)
export const translationMemory = {

  // OBTENER TRADUCCIÓN EXACTA EN O(1). Primero el modelo activo; si no hay, cae en
  // un par global "*" (interpretaciones agregadas manualmente, válidas para todo modelo).
  get(source: string, sourceLang: string, targetLang: string, modelId: string): string | undefined {
    return (
      cacheMap.get(getCacheKey(source, sourceLang, targetLang, modelId)) ??
      cacheMap.get(getCacheKey(source, sourceLang, targetLang, "*"))
    );
  },


  // AÑADIR UN NUEVO PAR DE TRADUCCIÓN AL BUFFER DE MEMORIA Y AL CACHE O(1)
  add(source: string, translated: string, sourceLang: string, targetLang: string, modelId: string): void {
    if (!source.trim() || !translated.trim()) return;
    if (isTrivialText(source, sourceLang, targetLang)) return;

    // Update O(1) cache (model-scoped)
    const key = getCacheKey(source, sourceLang, targetLang, modelId);
    cacheMap.set(key, translated.trim());

    // Update O(N) context buffer (shared across models for terminology consistency)
    const existingIndex = memoryBuffer.findIndex(
      (p) => p.source === source.trim() && p.sourceLang === sourceLang && p.targetLang === targetLang
    );
    if (existingIndex !== -1) {
      const removed = memoryBuffer.splice(existingIndex, 1)[0];
      // FIX (bug 1+2): keep cacheMap in sync with the buffer. When a pair is
      // replaced, delete the OLD item's model-specific cache key so it cannot be
      // orphaned (orphaned keys leak memory AND make removed translations resurface
      // via get()). Preserve global "*" interpretations, and never delete the key
      // we just set (same modelId => same key).
      if (removed.modelId !== "*" && removed.modelId !== modelId) {
        cacheMap.delete(getCacheKey(removed.source, removed.sourceLang, removed.targetLang, removed.modelId));
      }
    }

    memoryBuffer.push({
      source: source.trim(),
      translated: translated.trim(),
      sourceLang,
      targetLang,
      modelId,
      timestamp: Date.now(),
    });

    while (memoryBuffer.length > MAX_MEMORY_ITEMS) {
      const removed = memoryBuffer.shift();
      // FIX (bug 2): preserve global "*" interpretations on eviction; delete
      // model-specific keys so cacheMap never grows beyond the buffer.
      if (removed && removed.modelId !== "*") {
        cacheMap.delete(getCacheKey(removed.source, removed.sourceLang, removed.targetLang, removed.modelId));
      }
    }
  },


  // OBTENER PARES DE TRADUCCIÓN RELEVANTES PARA UN PAR DE IDIOMAS
  getRelevant(
    sourceLang: string,
    targetLang: string,
    currentText?: string,
    limit: number = MAX_PAIRS_PER_REQUEST
  ): TranslationPair[] {
    const current = currentText?.trim();
    const currentWordCount = current ? current.split(/\s+/).length : 0;
    const isShortInput = currentWordCount > 0 && currentWordCount <= 4;

    const relevant: TranslationPair[] = [];

    for (const p of memoryBuffer) {
      let alignedSource: string;

      if (p.sourceLang === sourceLang && p.targetLang === targetLang) {
        alignedSource = p.source;
      } else if (p.sourceLang === targetLang && p.targetLang === sourceLang) {
        alignedSource = p.translated;
      } else {
        continue;
      }

      if (alignedSource === current) continue;

      if (isShortInput) {
        const pairWordCount = alignedSource.split(/\s+/).length;
        if (Math.abs(pairWordCount - currentWordCount) > 2) continue;
      }

      if (p.sourceLang === sourceLang && p.targetLang === targetLang) {
        relevant.push(p);
      } else {
        relevant.push({
          source: p.translated,
          translated: p.source,
          sourceLang,
          targetLang,
          modelId: p.modelId,
          timestamp: p.timestamp,
        });
      }
    }

    return relevant.slice(-limit);
  },


  // CONSTRUIR ARRAY DE MENSAJES PARA INYECTAR EN LA CONVERSACIÓN DEL MODELO
  buildMemoryMessages(
    sourceLang: string,
    targetLang: string,
    currentText?: string,
    limit: number = MAX_PAIRS_PER_REQUEST
  ): Array<{ role: string; content: string }> {
    const pairs = this.getRelevant(sourceLang, targetLang, currentText, limit);
    if (pairs.length === 0) return [];

    const messages: Array<{ role: string; content: string }> = [];
    for (const pair of pairs) {
      messages.push({ role: "user", content: pair.source });
      messages.push({ role: "assistant", content: pair.translated });
    }
    return messages;
  },


  // ELIMINAR UN TEXTO DE ORIGEN ESPECÍFICO DEL BUFFER DE MEMORIA
  remove(sourceText: string, sourceLang?: string, targetLang?: string): void {
    const trimmed = sourceText.trim();
    for (let i = memoryBuffer.length - 1; i >= 0; i--) {
      const pair = memoryBuffer[i];
      const langsMatch =
        sourceLang === undefined ||
        targetLang === undefined ||
        (pair.sourceLang === sourceLang && pair.targetLang === targetLang);
      if (pair.source === trimmed && langsMatch) {
        const removed = memoryBuffer.splice(i, 1)[0];
        const removedKey = getCacheKey(removed.source, removed.sourceLang, removed.targetLang, removed.modelId);
        cacheMap.delete(removedKey);
      }
    }
  },


  // LIMPIAR TODO EL BUFFER DE MEMORIA Y EL CACHE (REINICIO)
  clear(): void {
    memoryBuffer.length = 0;
    cacheMap.clear();
  },


  // OBTENER EL TAMAÑO ACTUAL DEL BUFFER DE MEMORIA
  get size(): number {
    return memoryBuffer.length;
  }
};
