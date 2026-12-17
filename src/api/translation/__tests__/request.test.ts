import { AI_MODELS, DEFAULT_MODEL } from "../../../utils/constants";
import { isReasoningModel } from "../constants";
import { buildTranslationRequestBody } from "../request";

describe("Nemotron 3.5 Super VL configuration and request builder", () => {
  it("removes DiffusionGemma and sets Nemotron 3.5 Super VL as default", () => {
    expect((AI_MODELS as Record<string, unknown>)["nvidia-diffusiongemma"]).toBeUndefined();
    expect(Object.values(AI_MODELS).some((m) => m.id.includes("diffusiongemma"))).toBe(false);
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
    expect(isReasoningModel(model.id)).toBe(false);
  });

  it("builds NVIDIA payload with chat_template_kwargs.enable_thinking=false and adapted sampling", () => {
    const model = AI_MODELS["nvidia-nemotron-3-5-super-vl"];
    const { requestBody, isReasoning } = buildTranslationRequestBody(
      {
        modelId: model.id,
        messages: [
          { role: "system", content: "sys" },
          { role: "user", content: "Hello world" },
        ],
        temperature: model.temperature,
        topP: model.topP,
        maxInputTokens: model.maxInputTokens,
        maxOutputTokens: model.maxOutputTokens,
        maxOutputTokensCap: model.maxOutputTokensCap,
        reasoningEffort: model.reasoningEffort,
        chatTemplateKwargs: model.chatTemplateKwargs,
        apiKey: "nvapi-test",
        provider: model.apiProvider,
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

  it("preserves reasoning_effort for thinker models and anthropic system extraction", () => {
    const muse = AI_MODELS["meta-muse"];
    const { requestBody: museBody, isReasoning: museReasoning } = buildTranslationRequestBody(
      {
        modelId: muse.id,
        messages: [{ role: "user", content: "Hola" }],
        temperature: muse.temperature,
        topP: muse.topP,
        maxOutputTokens: muse.maxOutputTokens,
        maxOutputTokensCap: muse.maxOutputTokensCap,
        reasoningEffort: muse.reasoningEffort,
        chatTemplateKwargs: muse.chatTemplateKwargs,
        provider: muse.apiProvider,
      },
      true
    );

    expect(museReasoning).toBe(true);
    expect(museBody.reasoning_effort).toBe("low");
    expect(museBody.chat_template_kwargs).toBeUndefined();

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
});
