import axios from "axios";
import { MAX_RETRIES, BASE_DELAY, wait, isReasoningModel } from "./constants";
import { BaseTranslationRequestOptions } from "./request";
import { executeStreamRequest, StreamRequestOptions } from "./stream";
import { executeStandardRequest, StandardRequestOptions } from "./standard";

export interface TranslationExecutorOptions extends BaseTranslationRequestOptions {
  onData?: (text: string) => void;
  // Preferencia de streaming declarada por el modelo en el registro.
  // Si es false, se fuerza la ruta estándar aunque llegue onData (ej: Riva).
  stream?: boolean;
}

export const executeTranslationRequest = async (options: TranslationExecutorOptions): Promise<string> => {
  let lastError: Error | null = null;
  const isReasoning =
    options.chatTemplateKwargs?.enable_thinking === false
      ? false
      : isReasoningModel(options.modelId);
  const maxRetries = isReasoning ? 2 : MAX_RETRIES;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (attempt > 0) {
      // Backoff exponencial AGRESIVO para uso interactivo (traduccion en vivo): se
      // parte de una base corta (BASE_DELAY/4 = 250 ms) con jitter pequeno, asi una
      // falla transitoria (5xx) se recupera en fracciones de segundo en vez de 1-5 s.
      const interactiveBase = BASE_DELAY / 4;
      let delay = interactiveBase * Math.pow(2, attempt - 1) + Math.random() * interactiveBase;
      // En rate-limit (429) se respeta un poco mas el limite, pero sigue siendo corto.
      if (lastError && axios.isAxiosError(lastError) && lastError.response?.status === 429) {
        delay = interactiveBase + Math.random() * interactiveBase;
      }
      await wait(delay);
      if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }

    try {
      // Se usa streaming solo si el modelo lo permite (options.stream !== false)
      // y el llamante pidió callbacks (onData). Riva (stream:false) va a estándar.
      if (options.onData && options.stream !== false) {
        return await executeStreamRequest(options as StreamRequestOptions);
      } else {
        const result = await executeStandardRequest(options as StandardRequestOptions);
        return result;
      }
    } catch (error) {
      if (axios.isCancel(error)) throw error;
      if (error instanceof DOMException && error.name === "AbortError" && options?.signal?.aborted) {
        throw error;
      }

      const isAuthError =
        (axios.isAxiosError(error) && error.response?.status === 401) ||
        (error instanceof Error && /^HTTP Error:\s*40[13]\b/.test(error.message));

      if (isAuthError) {
        throw new Error("AUTH_ERROR: Invalid or missing API key (401)");
      }

      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (
          status === 429 ||
          (status && status >= 500 && status < 600) ||
          error.code === "ECONNABORTED" ||
          error.code === "ETIMEDOUT"
        ) {
          lastError = error;
          continue;
        }
      }
      if (error instanceof Error) {
        const httpMatch = error.message.match(/^HTTP Error:\s*(\d+)/);
        if (httpMatch) {
          const status = parseInt(httpMatch[1], 10);
          if (status === 429 || (status >= 500 && status < 600)) {
            lastError = error;
            continue;
          }
          throw new Error(`Error en traducción AI: ${error.message}`);
        }
        if (error.message.startsWith("Translation request timed out")) {
          lastError = error;
          continue;
        }
      }

      throw new Error(`Error en traducción AI: ${(error as Error).message}`);
    }
  }

  throw new Error(`Error en traducción AI (after ${maxRetries} retries): ${(lastError as Error).message}`);
};
