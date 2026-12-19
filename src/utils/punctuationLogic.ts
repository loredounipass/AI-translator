// Multi-language question word detection
// NOTE: single-word auxiliaries that are equally common as non-question starters
// ('yo', french 'a', portuguese 'a') are intentionally excluded: they produced
// false '?' on plain declarative dictation
export const questionWords = new Set([
  'what', 'who', 'where', 'when', 'why', 'how', 'which', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'can', 'could', 'will', 'would', 'shall', 'should', 'may', 'might', 'am', 'has', 'have', 'had',
  'que', 'qué', 'quien', 'quién', 'quienes', 'quiénes', 'donde', 'dónde', 'cuando', 'cuándo', 'como', 'cómo', 'por', 'cuál', 'cual', 'cuáles', 'cuales', 'cuánto', 'cuánta', 'cuántos', 'cuántas', 'puede', 'puedes', 'podría', 'podrías', 'es', 'son', 'era', 'eran', 'tiene', 'tienes', 'hace', 'hacen',
  'qui', 'quoi', 'où', 'quand', 'comment', 'pourquoi', 'combien', 'quel', 'quelle', 'est-ce', 'lequel', 'laquelle', 'lesquels', 'lesquelles', 'peux', 'peut', 'pourrait', 'est', 'sont', 'avez',
  'quem', 'onde', 'quando', 'quanto', 'quanta', 'quantos', 'quantas', 'qual', 'quais', 'pode', 'poderia', 'é', 'são', 'tem',
  'wer', 'was', 'wo', 'wann', 'warum', 'wie', 'welcher', 'welche', 'welches', 'welchem', 'kann', 'kannst', 'könnte', 'könnten', 'ist', 'sind', 'war', 'waren', 'haben', 'hast',
  'chi', 'cosa', 'dove', 'perché', 'quale', 'quali', 'quanto', 'quanta', 'può', 'puoi', 'potrebbe', 'è', 'sono', 'ha', 'hai',
  'kim', 'ne', 'nerede', 'neden', 'niçin', 'nasıl', 'hangi', 'kaç',
  'هل', 'ما', 'من', 'أين', 'متى', 'لماذا', 'كيف', 'كم',
  'क्या', 'कौन', 'कहाँ', 'कब', 'क्यों', 'कैसे', 'कितना',
  '누구', '무엇', '어디', '언제', '왜', '어떻게',
  'なに', 'だれ', 'どこ', 'いつ', 'なぜ', 'どう', 'どの',
]);

// Exclamation patterns: interjections, imperatives, emotional markers
export const exclamationPatterns = /^(oh|wow|hey|stop|help|run|go|no|yes|sí|oye|alto|corre|ayuda|mira|cuidado|bravo|vamos|arrête|allez|achtung|hilfe|fermati|aiuto|pare|socorro|dur|imdat)$/i;

// Frases introductorias comunes que suelen llevar coma despues al inicio de oracion
export const INTRO_PHRASES = [
  'bueno', 'mira', 'o sea', 'entonces', 'escucha', 'oye',
  'ademas', 'sin embargo', 'por lo tanto', 'en fin', 'es decir',
  'claro', 'pues', 'a ver', 'dejame', 'mire', 'verdad', 'digamos'
];

// GAP 3 FIX: longest phrases first so multi-word intros ("o sea", "sin embargo",
// "por lo tanto") are matched before any shorter prefix.
export const INTRO_PHRASES_SORTED = [...INTRO_PHRASES].sort((a, b) => b.length - a.length);

// GAP 1 FIX: clitic object pronouns that commonly precede a conjugated verb in
// questions ("me puedes decir..."). 'se' is intentionally EXCLUDED: it is very
// common in declarative impersonal/reflexive constructions ("se puede entrar por
// aqui"), so stripping it would create false questions.
export const CLITIC_PRONOUNS = new Set(['me', 'te', 'nos', 'os', 'le', 'les']);

// GAP 1 FIX: interrogatives that are UNAMBIGUOUS question words (never used as
// conjunctions/relatives). 'que', 'como' and 'por que' are excluded because they
// also work as conjunctions ("no se donde vive" is declarative, "me dices cuando
// vienes" only becomes a question when a clitic starts it).
export const PURE_INTERROGATIVES = new Set([
  // Spanish
  'donde', 'dónde', 'cuando', 'cuándo', 'quien', 'quién', 'quienes', 'quiénes',
  'cuanto', 'cuánto', 'cuanta', 'cuánta', 'cuantos', 'cuántos', 'cuantas', 'cuántas',
  // English
  'where', 'when', 'who', 'whom', 'whose', 'why',
  // French
  'où', 'quand', 'pourquoi', 'combien',
  // Portuguese
  'onde', 'quando', 'quem',
  // German
  'wo', 'wann', 'wer', 'warum',
]);

// GAP 2 FIX: Spanish "que" + these words forms an EXCLAMATION ("¡Qué calor!"),
// not a question. Checked BEFORE the generic question-word logic that would give
// "?" (since "que" is also a question word). "que hora" stays a question because
// "hora" is not in this set.
export const QUE_EXCLAMATION_WORDS = new Set([
  'calor', 'frio', 'frío', 'susto', 'miedo', 'pena', 'alegria', 'alegría',
  'gusto', 'bien', 'mal', 'bonito', 'bonita', 'guapo', 'guapa', 'feo', 'fea',
  'sucio', 'sucia', 'caro', 'cara', 'barato', 'barata', 'fuerte', 'rapido',
  'rápido', 'lento', 'lenta', 'grande', 'pequeno', 'pequeño', 'verguenza',
  'vergüenza', 'lastima', 'lástima', 'asco', 'sorpresa', 'lindo', 'linda',
  'hermoso', 'hermosa', 'temporal', 'clima',
]);

// GAP 4 FIX: UNAMBIGUOUS proper nouns (continents, major countries/cities) that
// the browser often returns in lowercase. Capitalized when found. This is a
// LIMITED heuristic: only well-known names are covered, not arbitrary proper
// nouns. Words that are also common nouns (luna, mar, tierra, china) are excluded
// to avoid false capitalization.
export const PROPER_NOUNS = new Set([
  // Continents
  'europa', 'asia', 'africa', 'áfrica', 'america', 'américa', 'oceania', 'oceanía',
  'antartida', 'antártida',
  // Countries (Spanish forms, unambiguous)
  'espana', 'españa', 'mexico', 'méxico', 'francia', 'alemania', 'italia', 'portugal',
  'inglaterra', 'canada', 'brasil', 'argentina', 'chile', 'colombia', 'peru', 'perú',
  'venezuela', 'cuba', 'uruguay', 'paraguay', 'bolivia', 'rusia', 'japon', 'japón',
  'corea', 'india', 'eeuu',
  // Major cities
  'madrid', 'barcelona', 'valencia', 'sevilla', 'bilbao', 'zaragoza', 'malaga', 'málaga',
  'paris', 'londres', 'berlin', 'berlín', 'roma', 'lisboa', 'tokio', 'chicago',
]);

const capitalizeFirst = (s: string): string => {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// GAP 1 FIX helper: true when any word token is a pure interrogative
const containsPureInterrogative = (lower: string): boolean => {
  const tokens = lower.match(/[a-z0-9áéíóúñüçàâäéèêëîïôœùûüÿß]+/gi) || [];
  return tokens.some((w) => PURE_INTERROGATIVES.has(w));
};

// GAP 4 FIX helper: capitalize known proper nouns found inside the text
const capitalizeProperNouns = (text: string): string =>
  text.replace(/[a-záéíóúñüçàâäéèêëîïôœùûüÿß]+/gi, (word) => {
    const lower = word.toLowerCase();
    return PROPER_NOUNS.has(lower)
      ? word.charAt(0).toUpperCase() + word.slice(1)
      : word;
  });

export const addPunctuation = (text: string): string => {
  const trimmed = text.trim();
  if (!trimmed || /[.!?…¿¡。？！]$/.test(trimmed)) return trimmed;

  const lowerTrimmed = trimmed.toLowerCase();

  // Finalize: capitalize first letter + restore known proper nouns (GAP 4)
  const finalize = (s: string): string => capitalizeProperNouns(capitalizeFirst(s));

  // 1. If it contains inverted marks anywhere, enforce matching ending punctuation
  if (trimmed.includes('¿')) return finalize(trimmed + '?');
  if (trimmed.includes('¡')) return finalize(trimmed + '!');

  // 2. Remove common interpreter vocatives to find the TRUE first word of the sentence
  const withoutVocative = lowerTrimmed.replace(/^(interpreter|translator|intérprete|traductor|señor|señora|miss|mister|mr|ms|mrs)[\s,]+/i, '');
  // Extract the first word safely (ES5 compatible, avoiding the 'u' flag and \p{L})
  // Matches the first sequence of letters/numbers including ES/FR/DE accents
  const firstWordMatch = withoutVocative.match(/[a-z0-9áéíóúñüçàâäéèêëîïôœùûüÿß]+/i);
  const firstWord = firstWordMatch ? firstWordMatch[0].toLowerCase() : '';

  // 3. GAP 2 FIX: Spanish "que" + exclamation word -> "!" (before the generic
  //    question check, since "que" is also a question word)
  const queExcl = withoutVocative.match(/^(que|qué)\s+([a-z0-9áéíóúñüçàâäéèêëîïôœùûüÿß]+)/i);
  if (queExcl && QUE_EXCLAMATION_WORDS.has(queExcl[2].toLowerCase())) {
    return finalize(trimmed + '!');
  }

  // 4. GAP 3 FIX: introductory phrases (single OR multi-word): comma after the
  //    FULL phrase. Checked BEFORE the question-word test because some intro
  //    phrases start with a question word ("por lo tanto", "es decir") and must
  //    get a comma, not a "?". Longest phrases first ("o sea" before "o").
  for (const phrase of INTRO_PHRASES_SORTED) {
    if (lowerTrimmed.startsWith(phrase + ' ')) {
      const rest = trimmed.slice(phrase.length + 1).trim();
      if (rest) {
        return finalize(trimmed.slice(0, phrase.length) + ', ' + rest + '.');
      }
    }
  }

  // 5. Question word first
  if (questionWords.has(firstWord)) return finalize(trimmed + '?');

  // 6. Special multi-word question phrases (like por qué, est-ce que)
  const cleanStart = lowerTrimmed.replace(/^[\W_]+/, '');
  if (cleanStart.startsWith('por qué')) return finalize(trimmed + '?');
  if (cleanStart.startsWith('est-ce que') || cleanStart.startsWith("est-ce qu'")) return finalize(trimmed + '?');

  // 7. GAP 1 FIX: clitic pronoun first + a PURE interrogative anywhere in the
  //    sentence -> question ("me puedes decir donde esta el banco"). Requiring
  //    the interrogative avoids false "?" on declaratives like "me puede doler".
  if (CLITIC_PRONOUNS.has(firstWord) && containsPureInterrogative(lowerTrimmed)) {
    return finalize(trimmed + '?');
  }

  // 8. Exclamations
  if (exclamationPatterns.test(firstWord)) return finalize(trimmed + '!');

  // 9. Default: period, capitalized first letter
  return finalize(trimmed + '.');
};