/**
 * Live diagnostic probe for nvidia/nemotron-3-ultra-550b-a55b via NVIDIA Integrate API.
 * Usage (PowerShell):
 *   $env:NVIDIA_API_KEY="nvapi-..." ; node test/test-nemotron-ultra.mjs
 */

const API_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const MODEL_ID = "nvidia/nemotron-3-ultra-550b-a55b";

const apiKey = (process.env.NVIDIA_API_KEY || "").trim();
if (!apiKey) {
  console.error("ERROR: NVIDIA_API_KEY is not set in environment.");
  console.error('Run in PowerShell: $env:NVIDIA_API_KEY="nvapi-..."; node test/test-nemotron-ultra.mjs');
  process.exit(2);
}

async function runProbe(label, extraFields) {
  const started = Date.now();
  let firstChunkMs = null;
  let content = "";
  let reasoning = "";

  const payload = {
    model: MODEL_ID,
    messages: [
      {
        role: "system",
        content: "You are a professional Spanish-English interpreter. Translate directly into Spanish.",
      },
      {
        role: "user",
        content: "Please press or say 8 to verify this call. Thank you, goodbye.",
      },
    ],
    temperature: 0.5,
    top_p: 0.9,
    max_tokens: 4096,
    stream: true,
    ...extraFields,
  };

  console.log(`\n=== Probe: ${label} ===`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    console.log(`HTTP ${res.status} (${Date.now() - started}ms)`);
    if (!res.ok) {
      const body = await res.text();
      console.error("Error body:", body);
      return { ok: false, status: res.status, elapsedMs: Date.now() - started };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (firstChunkMs === null) firstChunkMs = Date.now() - started;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === "data: [DONE]") continue;
        if (trimmed.startsWith("data: ")) {
          try {
            const parsed = JSON.parse(trimmed.slice(6));
            const delta = parsed.choices?.[0]?.delta;
            if (delta?.reasoning_content) reasoning += delta.reasoning_content;
            if (delta?.content) content += delta.content;
          } catch {
          }
        }
      }
    }

    const totalMs = Date.now() - started;
    console.log(`TTFT: ${firstChunkMs}ms | Total: ${totalMs}ms`);
    console.log(`reasoning_content chars: ${reasoning.length}`);
    console.log(`content (${content.length} chars): ${content}`);
    return { ok: Boolean(content.trim()), status: res.status, firstChunkMs, totalMs, reasoningChars: reasoning.length, content };
  } catch (err) {
    console.error(`Failed after ${Date.now() - started}ms:`, err.message || err);
    return { ok: false, error: err.message || String(err) };
  } finally {
    clearTimeout(timeout);
  }
}

const withDisable = await runProbe("with chat_template_kwargs.enable_thinking=false", {
  chat_template_kwargs: { enable_thinking: false },
});
const withoutKwargs = await runProbe("without chat_template_kwargs (baseline)", {});

console.log("\n=== Summary ===");
console.log("With enable_thinking=false:", withDisable.ok ? "OK" : "FAILED", withDisable);
console.log("Baseline (no kwargs):", withoutKwargs.ok ? "OK" : "FAILED", withoutKwargs);

if (!withDisable.ok && !withoutKwargs.ok) {
  process.exit(1);
}
