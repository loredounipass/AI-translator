import axios from "axios";
import { getApiUrl, getAdaptiveTimeout } from "./constants";
import { stripXmlWrapper } from "./filters";
import { BaseTranslationRequestOptions, buildTranslationRequestBody } from "./request";


export type StandardRequestOptions = BaseTranslationRequestOptions;


// EJECUTAR PETICIÓN DE TRADUCCIÓN ESTÁNDAR
export const executeStandardRequest = async (options: StandardRequestOptions): Promise<string> => {
  const targetUrl = getApiUrl(options.provider);
  const { requestBody, isReasoning, textLen } = buildTranslationRequestBody(options, false);

  const response = await axios.post(
    targetUrl,
    requestBody,
    {
      headers: { "Content-Type": "application/json" },
      signal: options.signal,
      timeout: getAdaptiveTimeout(textLen, isReasoning, options.minTimeoutMs),
    }
  );

  const rawContent = response.data?.choices?.[0]?.message?.content || response.data?.content?.[0]?.text;
  if (!rawContent) throw new Error("No se recibió traducción del modelo");

  let translated = stripXmlWrapper(rawContent) || String(rawContent).trim();

  const isLeaking = translated.includes("CONTEXT ABOUT THE USER") || translated.includes("CRITICAL RULES") || translated.includes("MANDATORY");
  if (isLeaking) {
    throw new Error("Prompt Leakage detectado y bloqueado por seguridad.");
  }

  return translated;
};
