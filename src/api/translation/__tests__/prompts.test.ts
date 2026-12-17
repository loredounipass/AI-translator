import { buildSystemPrompt } from "../prompts";

describe("buildSystemPrompt", () => {
  it("strips Interpreter relay wrappers and prevents self-referential meta-questions", () => {
    const prompt = buildSystemPrompt("es", "en");

    expect(prompt).toContain('Interpreter asking for...');
    expect(prompt).toContain('NEVER output "¿Me pregunta...?"');
    expect(prompt).toContain(
      '"Interpreter, ask him for his first and last name" / "Interpreter asking for his first and last name." -> "¿Cuál es su nombre y apellido?"'
    );
  });

  it("enforces idiomatic identity terms and avoids first/last name calques", () => {
    const prompt = buildSystemPrompt("es", "en");

    expect(prompt).toContain('"first and last name" -> "nombre y apellido" (NEVER "primer y último nombre")');
    expect(prompt).toContain('"last name" / "surname" -> "apellido" (NEVER "último nombre")');
    expect(prompt).toContain('still using natural target-language terms from Rule 3');
  });

  it("preserves imperative handling and word-level ASR repair rules", () => {
    const prompt = buildSystemPrompt("es", "en");

    expect(prompt).toContain("IMPERATIVES STAY IMPERATIVE");
    expect(prompt).toContain("Presione o diga 7 para verificar esta llamada");
    expect(prompt).toContain("ASR ERRORS & WORD-LEVEL REPAIR");
  });
});
