import { AI_MODELS, DEFAULT_MODEL } from "../../../utils/constants";
import { getAdaptiveTimeout, isReasoningModel } from "../constants";
import { buildTranslationRequestBody } from "../request";
import { executeTranslationRequest } from "../executor";

describe("Model registry and disable-thinking configuration", () => {
  it("removes DiffusionGemma and Muse Glimmer and sets Nemotron 3.5 Super VL as default", () => {
    const registry = AI_MODELS as Record<string, unknown>;
    expect(registry["nvidia-diffusiongemma"]).toBeUndefined();
    expect(registry["meta-muse"]).toBeUndefined();
    expect(
      Object.values(AI_MODELS).some(
        (m) => m.id.includes("diffusiongemma") || m.id.includes("glimmer")
      )
    ).toBe(false);
    expect(DEFAULT_MODEL).toBe("nvidia-nemotron-3-5-super-vl");
  });

  it("registers Nemotron 3.5 Super VL with adapted parameters and thinking disabled", () => {
    const model = AI_MODELS["nvidia-nemotron-3-5-super-vl"];
    expect(model).toEqual({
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
    });
  });

  it("disables thinking on every registered model and sets enable_thinking=false on NVIDIA chat models", () => {
    for (const [key, model] of Object.entries(AI_MODELS)) {
      expect(model.reasoning).toBe(false);
      expect(isReasoningModel(model.id)).toBe(false);
      expect(model.reasoningEffort).toBeUndefined();

      if (model.apiProvider === "nvidia" && model.modelType === "chat") {
        expect(model.chatTemplateKwargs).toEqual({ enable_thinking: false });
      } else {
        expect(model.chatTemplateKwargs).toBeUndefined();
      }
      expect(key).not.toBe("meta-muse");
    }
  });

  it("builds NVIDIA payload with chat_template_kwargs.enable_thinking=false and adapted sampling", () => {
    const superVl = AI_MODELS["nvidia-nemotron-3-5-super-vl"];
    const { requestBody, isReasoning } = buildTranslationRequestBody(
      {
        modelId: superVl.id,
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "Hello world" },
        ],
        temperature: superVl.temperature,
        topP: superVl.topP,
        maxInputTokens: superVl.maxInputTokens,
        maxOutputTokens: superVl.maxOutputTokens,
        maxOutputTokensCap: superVl.maxOutputTokensCap,
        reasoningEffort: superVl.reasoningEffort,
        chatTemplateKwargs: superVl.chatTemplateKwargs,
        apiKey: "nvapi-test",
        provider: superVl.apiProvider,
        textLength: 11,
      },
      true
    );

    expect(isReasoning).toBe(false);
    expect(requestBody).toEqual({
      model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "Hello world" },
      ],
      max_tokens: 16384,
      stream: true,
      apiKey: "nvapi-test",
      provider: "nvidia",
      chat_template_kwargs: { enable_thinking: false },
      temperature: 1,
      top_p: 0.95,
    });
    expect(requestBody.reasoning_effort).toBeUndefined();
    expect(requestBody.parallel_tool_calls).toBeUndefined();
    expect(requestBody.seed).toBeUndefined();
  });

  it("keeps sampling and disables thinking for Nemotron Omni despite -reasoning in its id", () => {
    const omni = AI_MODELS["nvidia-nemotron-omni"];
    const { requestBody, isReasoning } = buildTranslationRequestBody(
      {
        modelId: omni.id,
        messages: [{ role: "user", content: "Hola" }],
        temperature: omni.temperature,
        topP: omni.topP,
        maxOutputTokens: omni.maxOutputTokens,
        maxOutputTokensCap: omni.maxOutputTokensCap,
        reasoningEffort: omni.reasoningEffort,
        chatTemplateKwargs: omni.chatTemplateKwargs,
        provider: omni.apiProvider,
      },
      true
    );

    expect(isReasoning).toBe(false);
    expect(requestBody.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(requestBody.temperature).toBe(0.6);
    expect(requestBody.top_p).toBe(0.9);
    expect(requestBody.reasoning_effort).toBeUndefined();
  });

  it("preserves optional reasoning_effort fallback and anthropic system extraction", () => {
    const { requestBody: thinkerBody, isReasoning: thinkerFlag } = buildTranslationRequestBody(
      {
        modelId: "custom-reasoning-model",
        messages: [{ role: "user", content: "Hola" }],
        temperature: 0.7,
        maxOutputTokens: 4096,
        reasoningEffort: "low",
        provider: "nvidia",
      },
      true
    );

    expect(thinkerFlag).toBe(true);
    expect(thinkerBody.reasoning_effort).toBe("low");
    expect(thinkerBody.temperature).toBeUndefined();

    const { requestBody: claudeBody } = buildTranslationRequestBody(
      {
        modelId: "claude-3-5-haiku-20241022",
        messages: [
          { role: "system", content: "sys prompt" },
          { role: "user", content: "hi" },
        ],
        maxOutputTokens: 42000,
        provider: "anthropic",
      },
      false
    );

    expect(claudeBody.system).toBe("sys prompt");
    expect(claudeBody.messages).toEqual([{ role: "user", content: "hi" }]);
    expect(claudeBody.stream).toBe(false);
  });

  it("keeps 120s timeout floor for Nemotron 3 Ultra even with thinking disabled", () => {
    const ultra = AI_MODELS["nvidia-nemotron-3-ultra"];
    expect(ultra.minTimeoutMs).toBe(120000);
    expect(getAdaptiveTimeout(25, false, ultra.minTimeoutMs)).toBe(120000);
    expect(getAdaptiveTimeout(25, false)).toBe(30000);
  });

  it("does not retry non-retryable HTTP 400 errors and surfaces detail", async () => {
    const originalFetch = global.fetch;
    let calls = 0;
    global.fetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({ error: { message: "Unsupported parameter" } }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      await expect(
        executeTranslationRequest({
          modelId: "nvidia/nemotron-3-ultra-550b-a55b",
          messages: [{ role: "user", content: "Hello" }],
          maxOutputTokens: 42000,
          provider: "nvidia",
          apiKey: "nvapi-test",
          stream: true,
          onData: () => {},
        })
      ).rejects.toThrow(/HTTP Error: 400 - Unsupported parameter/);
      expect(calls).toBe(1);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
