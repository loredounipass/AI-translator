import { getAdaptiveMaxTokens, isReasoningModel } from "./constants";

export type ChatTemplateKwargs = Record<string, boolean | string | number>;

export interface BaseTranslationRequestOptions {
  modelId: string;
  messages: any[];
  temperature?: number | null;
  topP?: number | null;
  apiKey?: string;
  provider?: string;
  signal?: AbortSignal;
  textLength?: number;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  maxOutputTokensCap?: number;
  // Esfuerzo de razonamiento (flat reasoning_effort) declarado en el registro.
  reasoningEffort?: "low" | "medium" | "high";
  // Argumentos del chat template (p. ej. { enable_thinking: false } en NVIDIA integrate).
  chatTemplateKwargs?: ChatTemplateKwargs;
  // Piso mínimo de timeout (ms) para modelos muy grandes aunque no piensen.
  minTimeoutMs?: number;
}

export interface BuiltTranslationRequest {
  requestBody: Record<string, any>;
  isReasoning: boolean;
  textLen: number;
}

/**
 * Construye el payload común para peticiones estándar y de streaming a partir de
 * las opciones derivadas del registro de modelos (src/utils/constants.ts).
 */
export const buildTranslationRequestBody = (
  options: BaseTranslationRequestOptions,
  stream: boolean
): BuiltTranslationRequest => {
  const textLen = options.textLength || 0;
  // Los límites de tokens provienen del registro de modelos, no se hardcodean aquí.
  const maxOutputLimit = options.maxOutputTokens;
  const outputBudgetCap = options.maxOutputTokensCap ?? maxOutputLimit;
  const thinkingDisabled = options.chatTemplateKwargs?.enable_thinking === false;
  const isReasoning = thinkingDisabled ? false : isReasoningModel(options.modelId);
  // Solo los verdaderos modelos de razonamiento (reasoning/think) rechazan el
  // muestreo personalizado. Nemotron Lightning/Ultra/Super VL mantienen sus parámetros.
  const omitsSampling =
    !thinkingDisabled && (options.modelId.includes("reasoning") || options.modelId.includes("think"));
  const adaptiveTokens = getAdaptiveMaxTokens(textLen, outputBudgetCap, isReasoning);

  const requestBody: Record<string, any> = {
    model: options.modelId,
    messages: options.messages,
    max_tokens: maxOutputLimit ? Math.min(adaptiveTokens, maxOutputLimit) : adaptiveTokens,
    stream,
  };

  // NOTA: NO se envían max_input_tokens / max_output_tokens. La API de integración
  // de NVIDIA (/v1/chat/completions) los rechaza con HTTP 400 ("Unsupported parameter(s)").
  // El límite de salida ya lo controla max_tokens.

  if (options.apiKey) requestBody.apiKey = options.apiKey;
  if (options.provider) requestBody.provider = options.provider;

  // Esfuerzo de razonamiento: solo modelos que lo declaran en el registro (opt-in).
  // Flat param de NVIDIA integrate ("reasoning_effort"); la forma anidada
  // "reasoning: {effort}" es rechazada con 400.
  if (options.reasoningEffort) {
    requestBody.reasoning_effort = options.reasoningEffort;
  }

  // Kwargs del chat template (opt-in desde el registro, p. ej. enable_thinking: false).
  if (options.chatTemplateKwargs) {
    requestBody.chat_template_kwargs = options.chatTemplateKwargs;
  }

  // Los modelos de razonamiento suelen rechazar o ignorar parámetros de muestreo
  // personalizados; no se envían para evitar 4xx del proveedor.
  if (!omitsSampling && options.temperature !== null && options.temperature !== undefined) {
    requestBody.temperature = options.temperature;
  }

  if (!omitsSampling && options.topP !== null && options.topP !== undefined) {
    requestBody.top_p = options.topP;
  }

  if (options.provider === "anthropic") {
    const sysMsg = requestBody.messages.find((m: any) => m.role === "system");
    if (sysMsg) {
      requestBody.system = sysMsg.content;
      requestBody.messages = requestBody.messages.filter((m: any) => m.role !== "system");
    }
  }

  return { requestBody, isReasoning, textLen };
};
