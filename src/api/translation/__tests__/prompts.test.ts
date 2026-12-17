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

  it("preserves imperative handling, completeness (no dropped words), and contextual ASR/homophone repair", () => {
    const prompt = buildSystemPrompt("es", "en");

    expect(prompt).toContain("IMPERATIVES STAY IMPERATIVE");
    expect(prompt).toContain("Por favor, presione o diga 7 para verificar esta llamada");
    expect(prompt).toContain("COMPLETENESS, FIDELITY & DATA PRESERVATION (NEVER DROP WORDS)");
    expect(prompt).toContain('NEVER omit "Por favor"');
    expect(prompt).toContain("ASR ERRORS, HOMOPHONES & CONTEXTUAL SENSE REPAIR");
    expect(prompt).toContain("PREDICT FROM CONTEXT & SOUND");
    expect(prompt).toContain("If the speaker is talking about an actual third party");
    expect(prompt).toContain('"I\'m his mad teacher and in science" -> "I\'m his math teacher and science" -> "soy su docente de matemáticas y ciencias"');
    expect(prompt).toContain('"bring to you attention dad he\'s actually a good kid"');
    expect(prompt).toContain("STRICT REPAIR BOUNDARIES");
  });
});
