import languages from "../lib/languages.json";

// LENGUAJES DISPONIBLES Y POR DEFECTO
export const AVAILABLE_LANGUAGES = languages.data
export const DEFAULT_SOURCE_LANGUAGE = "en"
export const DEFAULT_TARGET_LANGUAGE = "es"


// INTERFAZ DE CONFIGURACIÓN DEL MODELO DE IA
export interface AIModel {
  id: string;
  name: string;
  provider: string;
  apiProvider: string;
  free: boolean;
  modelType: "chat" | "translation-only";
  // Pensador (thinker) o instruct instantaneo. Fuente de verdad para el badge de la UI
  // y para isReasoningModel (presupuesto/timeout/retries). Explicito por modelo porque
  // la heuristica del id falla con Nemotron Bolt y modelos con thinking desactivado.
  reasoning?: boolean;
  temperature?: number | null;
  topP?: number | null;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  maxOutputTokensCap?: number;
  // Esfuerzo de razonamiento para modelos que razonan (flat param reasoning_effort).
  // Opt-in: solo se envia a la API si el modelo lo declara.
  reasoningEffort?: "low" | "medium" | "high";
  // Argumentos opcionales del chat template (p. ej. { enable_thinking: false } en
  // NVIDIA integrate para desactivar el razonamiento en modelos híbridos).
  chatTemplateKwargs?: Record<string, boolean | string | number>;
  // Piso mínimo de timeout (ms) para modelos muy grandes (p. ej. 550B) aunque tengan thinking desactivado.
  minTimeoutMs?: number;
  stream?: boolean;
}


// REGISTRO DE MODELOS DE IA DISPONIBLES
export const AI_MODELS: Record<string, AIModel> = {
  // Nemotron 3.5 Super VL: thinking desactivado via chat_template_kwargs
  // (enable_thinking: false) para inferencia directa sin CoT. Se omiten
  // parallel_tool_calls (no se envian tools) y seed del spec original;
  // max_tokens 16384 -> maxOutputTokens/maxOutputTokensCap, timeout adaptativo.
  "nvidia-nemotron-3-5-super-vl": {
    id: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    name: "Nemotron 3.5 Super VL 120B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 1,
    topP: 0.95,
    maxInputTokens: 32000,
    maxOutputTokens: 16384,
    maxOutputTokensCap: 16384,
    chatTemplateKwargs: { enable_thinking: false },
    stream: true,
  },
  "nvidia-nemotron-3-5-lightning": {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b",
    name: "Nemotron 3.5 Lightning 30B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.7,
    topP: 0.9,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    chatTemplateKwargs: { enable_thinking: false },
    stream: true,
  },
  // Nemotron Bolt: instruct instantaneo, se mantiene enable_thinking: false para
  // asegurar respuestas directas sin thinking oculto. Se omite timeout del spec:
  // aqui es adaptativo (getAdaptiveTimeout). max_tokens 32768 -> maxOutputTokens.
  "nvidia-nemotron-bolt": {
    id: "nvidia/nemotron-3.5-bolt-e4b",
    name: "Nemotron 3.5 Bolt E4B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 1.0,
    topP: 0.95,
    maxInputTokens: 32000,
    maxOutputTokens: 32768,
    maxOutputTokensCap: 32768,
    chatTemplateKwargs: { enable_thinking: false },
    stream: true,
  },
  "nvidia-nemotron-omni": {
    id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    name: "Nemotron Omni 30B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.6,
    topP: 0.9,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    chatTemplateKwargs: { enable_thinking: false },
    stream: true,
  },
  "nvidia-nemotron-3-ultra": {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    name: "Nemotron 3 Ultra 550B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.5,
    topP: 0.9,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    chatTemplateKwargs: { enable_thinking: false },
    minTimeoutMs: 120000,
    stream: true,
  },
  "nvidia-qwen4-35b-a3b": {
    id: "qwen/qwen4-35b-a3b",
    name: "Qwen4 35B A3B",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.5,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    chatTemplateKwargs: { enable_thinking: false },
    stream: true,
  },

  "nvidia-riva-v2": {
    id: "nvidia/riva-translate-4b-instruct-v2",
    name: "Riva Translate 4B v2",
    provider: "NVIDIA",
    apiProvider: "nvidia",
    free: true,
    modelType: "translation-only",
    reasoning: false,
    temperature: 0.0,
    topP: 0.9,
    // Riva tiene ventana TOTAL de 8192 tokens: max_tokens debe ser menor que el total
    // (probado: con 42000 -> HTTP 400 "cannot be greater than max_total_tokens=8192").
    maxInputTokens: 8192,
    maxOutputTokens: 4096,
    maxOutputTokensCap: 4096,
    stream: false,
  },
  "google-gemini-3-5-flash": {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google",
    apiProvider: "google",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.2,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "google-gemini-3-1-pro": {
    id: "gemini-3.1-pro",
    name: "Gemini 3.1 Pro",
    provider: "Google",
    apiProvider: "google",
    free: false,
    modelType: "chat",
    reasoning: false,
    temperature: 0.2,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "google-gemini-3-5-flash-lite": {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google",
    apiProvider: "google",
    free: true,
    modelType: "chat",
    reasoning: false,
    temperature: 0.2,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "openai-gpt-4o-mini": {
    id: "gpt-4o-mini",
    name: "GPT-4o Mini",
    provider: "OpenAI",
    apiProvider: "openai",
    free: false,
    modelType: "chat",
    reasoning: false,
    temperature: 0.0,
    topP: 1.0,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "openai-gpt-4.1-nano": {
    id: "gpt-4.1-nano",
    name: "GPT-4.1 Nano",
    provider: "OpenAI",
    apiProvider: "openai",
    free: false,
    modelType: "chat",
    reasoning: false,
    temperature: 0.0,
    topP: 1.0,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "anthropic-sonnet-5-5": {
    id: "claude-3-5-sonnet-20241022",
    name: "Sonnet 5.5",
    provider: "Anthropic",
    apiProvider: "anthropic",
    free: false,
    modelType: "chat",
    reasoning: false,
    temperature: 0.2,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
  "anthropic-haiku-4-5": {
    id: "claude-3-5-haiku-20241022",
    name: "Haiku 4.5",
    provider: "Anthropic",
    apiProvider: "anthropic",
    free: false,
    modelType: "chat",
    reasoning: false,
    temperature: 0.2,
    topP: 1,
    maxInputTokens: 32000,
    maxOutputTokens: 42000,
    stream: true,
  },
};


// MODELO POR DEFECTO
export const DEFAULT_MODEL = "nvidia-nemotron-3-5-super-vl";