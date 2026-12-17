/**
 * ─── Títulos das aulas ────────────────────────────────────────────────────
 *
 * O título aparece no card da Freedom Library, no carrossel da Home, no
 * caminho das turmas, na Student Worksheet e na capa da apresentação. Ele
 * deve dizer DO QUE a aula trata (o tema), e não o nível nem a gramática:
 * essas duas informações já aparecem no card em campos próprios (o selo do
 * nível e a linha "Grammar: ...") e a busca da biblioteca já procura pelo
 * tema gramatical.
 *
 * Proibido no título:
 *   - nível CEFR ("A1", "B2"...);
 *   - rótulos como "Power Lesson", "Quick Power Lesson", "English Lesson";
 *   - o nome da gramática ("... with Going To", "... and the Present Perfect").
 *
 * Duas camadas cuidam disso:
 *   1. O prompt da IA (services/geminiService.ts) pede um título sobre o tema.
 *   2. cleanLessonTitle(), aqui embaixo, é a rede de segurança: se mesmo assim
 *      o título vier fora da regra, ele é limpo antes de a aula ser salva e,
 *      se não sobrar um bom título, usamos o título do texto de leitura.
 *
 * Tudo aqui é função pura (sem Firebase), para poder testar isoladamente.
 */

// ── Nível CEFR ─────────────────────────────────────────────────────────────
const LEVEL_TEST = /\b(?:A1|A2|B1|B2|C1|C2)\b/;
const LEVEL_REMOVE = /\b(?:CEFR\s+)?(?:A1|A2|B1|B2|C1|C2)\b(?:\s+level\b)?/gi;

// ── Rótulos de "tipo de aula" ──────────────────────────────────────────────
// "lesson" sozinho NÃO é proibido ("A Lesson in Humility" é um tema). Só
// contam os rótulos que descrevem o formato da aula.
const LESSON_LABEL_TEST =
  /\b(?:quick\s+)?power\s+lessons?\b|\bquick\s+lessons?\b|\benglish\s+lessons?\b|\b(?:A1|A2|B1|B2|C1|C2)\s+(?:\w+\s+)?lessons?\b/i;
const LESSON_LABEL_REMOVE =
  /\b(?:quick\s+)?power\s+lessons?\b|\bquick\s+lessons?\b|\benglish\s+lessons?\b|\blessons?\b/gi;
// Palavras que sobram de um rótulo ("A1 English:", "B1 Business Power Lesson:")
const LABEL_LEFTOVER = /^(?:english|quick|power|business|grammar|class|lesson|level|cefr|\s|&|\|)*$/i;

// ── Terminologia gramatical ────────────────────────────────────────────────
const SHORT_FORMS =
  "to be|be|will|would|can|could|should|must|might|may|have to|has to|need to|need|get|make|do|" +
  "going to|used to|had better|would rather|wish|if only|was|were|will be|there is|there are|have got|have";

const GRAMMAR_PATTERNS: RegExp[] = [
  /\b(?:present|past|future)\s+(?:simple|continuous|progressive|perfect)\b/i,
  /\b(?:simple|perfect)\s+(?:present|past|future)\b/i,
  /\b(?:present|past|future)\s+tenses?\b|\bverb\s+tenses\b/i,
  /\bverb\s+['"‘’“”]?to\s+be\b/i,
  /\bmodals?\b/i,
  /\b(?:(?:zero|first|second|third|mixed|inverted|advanced)\s+)?conditionals?\b/i,
  /\bformal\s+requests?\b/i,
  /\bpassive\s+voice\b/i,
  /\b(?:comparatives?|superlatives?|gerunds?|infinitives?|imperatives?|possessives?|quantifiers?|determiners?|demonstratives?|subjunctive|correlatives?|inversions?|causative|ellipsis)\b/i,
  /\bphrasal\s+verbs?\b|\birregular\s+verbs?\b|\bnoun\s+modifiers?\b/i,
  /\breported\s+speech\b/i,
  /\b(?:relative|participle|concessive|cleft)\s+(?:clauses?|sentences?)\b/i,
  /\bquestion\s+tags?\b|\btag\s+questions?\b|\bembedded\s+questions?\b|\bwh-questions?\b/i,
  /\b(?:discourse|contrast)\s+markers?\b|\breporting\s+verbs?\b|\bdegree\s+modifiers?\b/i,
  /\b(?:personal|reflexive|possessive|subject|object)\s+pronouns?\b|\bpronouns\b/i,
  /\bprepositions?\b/i,
  /\badverbs?\s+of\s+frequency\b|\bfrequency\s+adverbs?\b/i,
  /\b(?:countable|uncountable)\b/i,
  /\bhow\s+much\b.*\bhow\s+many\b/i,
  /\bfor,?\s+since,?\s+(?:and\s+)?ago\b/i,
  /\bgrammar\b/i,
];

// Conectores que costumam "pendurar" a gramática no fim do título.
const CONNECTORS = "with|using|and|featuring|through|practicing|practising|mastering|master|plus";
// Separadores de uma lista de formas: "Could, Should, and Would", "Will x Going to", "Can/Could".
const LIST_SEP = String.raw`\s*(?:,\s*(?:and\s+|&\s*)?|\/|&|\band\b|\bor\b|\bx\b|\bvs\.?)\s*`;

/**
 * Padrões das formas curtas ("will", "used to", "had better"...), que só
 * contam como gramática em três situações — porque "Going to the Beach" ou
 * "What If?" são títulos normais:
 *   - entre aspas: "with 'Should'";
 *   - no fim do trecho, depois de um conector: "... with Will", "... & Would";
 *   - quando o trecho inteiro é só a forma: "Used To".
 * As partes do tema gramatical da própria aula entram na lista também.
 */
const shortFormPatterns = (grammarTopic?: string): RegExp[] => {
  const forms = [SHORT_FORMS, ...grammarTopicPhrases(grammarTopic).map(escapeRegExp)].join("|");
  const list = `(?:${forms})(?:${LIST_SEP}(?:${forms}))*`;
  const tail = String.raw`(?:\s+(?:practice|in action))?[\s!?.]*$`;
  return [
    new RegExp(`['"‘’“”](?:${forms})['"‘’“”]`, "i"),
    new RegExp(String.raw`(?:\b(?:${CONNECTORS})|&)\s+(?:the\s+)?(?:verb\s+)?${list}\b${tail}`, "i"),
    new RegExp(String.raw`^\s*(?:the\s+)?(?:verb\s+)?${list}\b${tail}`, "i"),
  ];
};

// Temas gramaticais que também são um assunto de conversa legítimo.
const TOPICAL_GRAMMAR = new Set(["telling the time", "time"]);

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Partes "fortes" (2+ palavras) do tema gramatical da aula, para procurar no título. */
const grammarTopicPhrases = (grammarTopic?: string): string[] => {
  if (!grammarTopic) return [];
  return grammarTopic
    .replace(/\([^)]*\)/g, " ")
    .replace(/['"‘’“”]/g, "")
    .replace(/\bverb\b/gi, " ")
    .split(/\s*(?:\/|,|\+|&|\bvs\.?|\band\b|\bor\b)\s*/i)
    .map(p => p.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(p => p.split(" ").length >= 2 && !TOPICAL_GRAMMAR.has(p));
};

/** Posição (índice) da primeira menção gramatical no texto, ou -1. */
const findGrammar = (text: string, grammarTopic?: string): number => {
  let first = -1;
  for (const re of [...GRAMMAR_PATTERNS, ...shortFormPatterns(grammarTopic)]) {
    const m = re.exec(text);
    if (!m) continue;
    const i = m.index + (m[0].length - m[0].trimStart().length);
    if (first === -1 || i < first) first = i;
  }
  return first;
};

const wordCount = (s: string) => (s.match(/[A-Za-zÀ-ÿ0-9]+/g) || []).length;

const tidy = (s: string) =>
  s
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,!?.;])/g, "$1")
    .replace(/^[\s,;:|&+\-–—]+/, "")
    .replace(/[\s,;:|&+\-–—(]+$/, "")
    .trim();

// Palavras que ficam "penduradas" no fim quando cortamos a parte gramatical.
const DANGLING_TAIL =
  /(?:[\s,;(&+\-–—'"‘’“”]+|\b(?:power|art|magic|uses?|role)\s+of\b|\bvs\.?|\b(?:with|using|and|featuring|through|via|plus|in|on|of|practicing|practising|mastering|master|the|verb|a|an|for|to|by|exploring|learning|understanding|navigating|quick)\b)+$/i;

const cutDangling = (s: string) => {
  let prev = "";
  let cur = s;
  while (cur !== prev) {
    prev = cur;
    cur = cur.replace(DANGLING_TAIL, "");
  }
  return cur;
};

/** Separa o título nos trechos divididos por ":", "|", " - " ou " / ". */
const splitSegments = (title: string): string[] => title.split(/\s*(?::|\||\s[-–—\/]\s)\s*/);

/** Diz se o título fere a regra (nível, rótulo de aula ou gramática). */
export const titleNeedsFix = (title: string, grammarTopic?: string): boolean => {
  const t = title || "";
  if (LEVEL_TEST.test(t) || LESSON_LABEL_TEST.test(t)) return true;
  // Cada trecho separado: "The Digital Future: Will x Going to" só aparece
  // como gramática olhando o trecho depois dos dois-pontos sozinho.
  return splitSegments(t).some(seg => findGrammar(seg, grammarTopic) >= 0);
};

/** Tira "Reading:", "Reading Text -", "Text:" etc. do título do texto de leitura. */
export const cleanReadingTitle = (readingTitle?: string): string =>
  tidy(
    (readingTitle || "").replace(
      /^\s*(?:reading(?:\s+(?:text|activity|task|passage))?|text|article|story)\s*[:\-–—]\s*/i,
      ""
    )
  );

/** Limpa um trecho do título (os trechos são separados por ":", "|" ou " - "). */
const cleanSegment = (segment: string, grammarTopic?: string): string => {
  const hadLabel = LEVEL_TEST.test(segment) || LESSON_LABEL_TEST.test(segment);
  let s = segment;
  if (hadLabel) {
    s = s.replace(LEVEL_REMOVE, " ").replace(LESSON_LABEL_REMOVE, " ");
    s = tidy(s);
    // "A1 Business Power Lesson" → "Business": sobrou só o rótulo.
    if (LABEL_LEFTOVER.test(s) || wordCount(s) < 2) return "";
  }

  const idx = findGrammar(s, grammarTopic);
  if (idx >= 0) {
    // Mantém só o que vem antes da gramática, sem o conector pendurado:
    // "Fantasy Worlds and the Present Continuous" → "Fantasy Worlds".
    s = cutDangling(s.slice(0, idx));
  }

  // "A C1 Exploration" virou "A Exploration": corrige o artigo (só quando
  // tiramos um nível deste trecho, para não mexer em "Plan A or B").
  if (hadLabel) s = s.replace(/\b([Aa])\s+(?=[AEIOUaeiou])/g, "$1n ");
  return tidy(s);
};

/**
 * Devolve um título que segue a regra. Se o título já está bom, volta igual.
 * Senão: remove nível/rótulos/gramática; se não sobrar um título com pelo
 * menos 2 palavras, usa o título do texto de leitura (sem "Reading:").
 */
export const cleanLessonTitle = (
  title: string,
  opts: { grammarTopic?: string; readingTitle?: string } = {}
): string => {
  const original = tidy(title || "");
  if (original && !titleNeedsFix(original, opts.grammarTopic)) return original;

  const parts = splitSegments(original)
    .map(p => cleanSegment(p, opts.grammarTopic))
    .filter(Boolean);
  let cleaned = tidy(parts.join(": "));
  // Primeira letra maiúscula, sem estragar marcas como "iFood" ou "eBay".
  if (/^[a-z][a-z]/.test(cleaned)) cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

  if (wordCount(cleaned) >= 2 && !titleNeedsFix(cleaned, opts.grammarTopic)) return cleaned;

  const reading = cleanReadingTitle(opts.readingTitle);
  if (wordCount(reading) >= 2 && !titleNeedsFix(reading, opts.grammarTopic)) return reading;

  // Último recurso: pelo menos tira o nível e os rótulos.
  const noLabels = tidy(original.replace(LEVEL_REMOVE, " ").replace(/\b(?:quick\s+)?power\s+lessons?\b|\bquick\s+lessons?\b/gi, " "));
  return noLabels || original;
};
