import { CEFRLevel, LessonPlan, StudentCount, Turma, TurmaSlot, TurmaSlotPlan, TurmaStatus, Weekday } from '../types';
import { GRAMMAR_CURRICULUM } from '../data/grammarCurriculum';

/**
 * ─── Minhas Turmas · funções "puras" ───────────────────────────────────────
 *
 * Tudo aqui é cálculo, sem Firebase: montar o nome automático da turma,
 * criar o caminho a partir do currículo, medir o progresso e decidir quais
 * aulas da biblioteca combinam com cada quadradinho.
 *
 * Por que separar: estas regras são as que mais podem mudar (ex.: o formato
 * do nome) e são fáceis de testar sozinhas. O acesso ao banco fica em
 * turmasService.ts.
 */

// ── Dias da semana ────────────────────────────────────────────
// A ordem do array é a ordem de exibição (segunda → domingo).
export const WEEKDAYS: { id: Weekday; short: string; long: string; jsDay: number }[] = [
  { id: 'seg', short: 'Seg', long: 'Segunda', jsDay: 1 },
  { id: 'ter', short: 'Ter', long: 'Terça',   jsDay: 2 },
  { id: 'qua', short: 'Qua', long: 'Quarta',  jsDay: 3 },
  { id: 'qui', short: 'Qui', long: 'Quinta',  jsDay: 4 },
  { id: 'sex', short: 'Sex', long: 'Sexta',   jsDay: 5 },
  { id: 'sab', short: 'Sáb', long: 'Sábado',  jsDay: 6 },
  { id: 'dom', short: 'Dom', long: 'Domingo', jsDay: 0 },
];

const weekdayOrder = (d: Weekday) => WEEKDAYS.findIndex(w => w.id === d);

export const sortWeekdays = (days: Weekday[]): Weekday[] =>
  [...new Set(days)].sort((a, b) => weekdayOrder(a) - weekdayOrder(b));

/** "21:00" → "21h" · "19:30" → "19h30" · "" → "" */
export const formatTime = (time: string): string => {
  if (!time) return '';
  const [h, m] = time.split(':');
  const hour = String(parseInt(h, 10));
  return m && m !== '00' ? `${hour}h${m}` : `${hour}h`;
};

/** Nome padrão da turma: dias abreviados + horário. Ex.: "Seg/Qua - 21h". */
export const buildTurmaName = (weekdays: Weekday[], time: string): string => {
  const days = sortWeekdays(weekdays).map(d => WEEKDAYS[weekdayOrder(d)].short).join('/');
  const hour = formatTime(time);
  if (days && hour) return `${days} - ${hour}`;
  return days || hour || 'Nova turma';
};

/** "Segunda e Quarta" · "Segunda, Quarta e Sexta" */
export const formatWeekdaysLong = (weekdays: Weekday[]): string => {
  const names = sortWeekdays(weekdays).map(d => WEEKDAYS[weekdayOrder(d)].long);
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
};

/** A turma tem aula no dia da semana de `date`? */
export const hasClassOn = (turma: Turma, date = new Date()): boolean =>
  turma.weekdays.some(d => WEEKDAYS[weekdayOrder(d)]?.jsDay === date.getDay());

// ── Modalidade (VIP / Dupla / Grupo) ──────────────────────────
// A escola trabalha com essas três modalidades; o número de alunos
// também alimenta o campo "Students" do Quick Lesson.
export const modalityLabel = (count: StudentCount): string =>
  count === 1 ? 'VIP' : count === 2 ? 'Dupla' : 'Grupo';

export const studentsLabel = (count: StudentCount): string =>
  `${modalityLabel(count)} · ${count} ${count === 1 ? 'aluno' : 'alunos'}`;

/** "Dupla · Leandro e Marina"; sem os nomes (pasta feita à mão), "Dupla · 2 alunos". */
export const turmaStudentsLabel = (t: Pick<Turma, 'studentCount' | 'alunos' | 'modalidade'>): string => {
  const modalidade = t.modalidade || modalityLabel(t.studentCount);
  const nomes = t.alunos || [];
  if (nomes.length === 0) return t.modalidade ? `${modalidade} · sem alunos` : studentsLabel(t.studentCount);
  const lista = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
  return `${modalidade} · ${lista}`;
};

// ── Status ───────────────────────────────────────────────────
export const STATUS_META: Record<TurmaStatus, { label: string; dot: string; pill: string; tab: string }> = {
  ativa:     { label: 'Ativa',     dot: 'bg-green-500', pill: 'bg-green-50 text-green-700 border-green-200', tab: 'bg-freedom-orange' },
  trancada:  { label: 'Trancada',  dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-700 border-amber-200', tab: 'bg-amber-400' },
  encerrada: { label: 'Encerrada', dot: 'bg-gray-400',  pill: 'bg-gray-100 text-gray-500 border-gray-200',  tab: 'bg-gray-300' },
};

export const STATUS_ORDER: TurmaStatus[] = ['ativa', 'trancada', 'encerrada'];

// ── Datas ────────────────────────────────────────────────────
/** Data de hoje no fuso do navegador, no formato 'AAAA-MM-DD'. */
export const todayISO = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** '2026-03-12' → '12/03/2026' */
export const formatDateBR = (iso?: string): string => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

// ── IDs ──────────────────────────────────────────────────────
export const newId = (prefix: string): string => {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return `${prefix}${Date.now().toString(36)}${rand}`;
};

// ── O caminho ─────────────────────────────────────────────────
/**
 * Cria os quadradinhos de um nível: um por tema da sequência oficial.
 * `startAt` (0 = do começo) marca os temas anteriores como "já dados fora
 * do LPG" — é o caso das turmas que já estão no meio do nível quando são
 * cadastradas aqui.
 */
export const buildPathForLevel = (level: CEFRLevel, startAt = 0): TurmaSlot[] =>
  GRAMMAR_CURRICULUM[level].map((topic, i) => {
    const slot: TurmaSlot = { id: newId('s'), level, grammarTopic: topic, curriculumIndex: i };
    if (i < startAt) {
      slot.taught = true;
      slot.outsideLpg = true;
    }
    return slot;
  });

export type SlotState = 'vazia' | 'planejada' | 'dada';

export const slotState = (slot: TurmaSlot): SlotState =>
  slot.taught ? 'dada' : slot.plan ? 'planejada' : 'vazia';

// ── Vários níveis na mesma pasta ──────────────────────────────
// Turmas criadas antes desta versão não têm `levels` nem `slot.level`:
// para elas, o caminho inteiro pertence ao nível da turma.

/** Níveis do caminho, na ordem em que a turma passou por eles. */
export const turmaLevels = (turma: Pick<Turma, 'level' | 'levels'>): CEFRLevel[] =>
  turma.levels && turma.levels.length ? turma.levels : [turma.level];

/** Nível a que um quadradinho pertence. */
export const slotLevel = (turma: Pick<Turma, 'level' | 'levels'>, slot: TurmaSlot): CEFRLevel =>
  slot.level || turmaLevels(turma)[0];

/** Preenche `levels` e `slot.level` quando faltam (turmas antigas). */
export const normalizeTurma = (turma: Turma): Turma => {
  const levels = turmaLevels(turma);
  return {
    ...turma,
    levels,
    slots: (turma.slots || []).map(s => (s.level ? s : { ...s, level: levels[0] })),
  };
};

export interface SlotPosition {
  level: CEFRLevel;
  number: number;       // posição dentro do nível, começando em 1 ("Aula 3 do A2")
  total: number;        // quadradinhos daquele nível
  isLevelStart: boolean;
}

/** Numeração de cada quadradinho dentro do seu nível. */
export const slotPositions = (turma: Pick<Turma, 'level' | 'levels' | 'slots'>): SlotPosition[] => {
  const counts: Partial<Record<CEFRLevel, number>> = {};
  turma.slots.forEach(s => { const l = slotLevel(turma, s); counts[l] = (counts[l] || 0) + 1; });
  const seen: Partial<Record<CEFRLevel, number>> = {};
  return turma.slots.map(s => {
    const level = slotLevel(turma, s);
    const number = (seen[level] = (seen[level] || 0) + 1);
    return { level, number, total: counts[level] || 0, isLevelStart: number === 1 };
  });
};

export interface TurmaProgress {
  level: CEFRLevel;     // nível medido (o atual, por padrão)
  total: number;
  taught: number;
  planned: number;      // com aula escolhida, ainda não dada
  empty: number;
  nextIndex: number;    // índice (no caminho inteiro) do próximo quadradinho não dado do nível; -1 = nível concluído
  nextNumber: number;   // o mesmo, numerado dentro do nível (0 quando concluído)
  percent: number;      // 0–100, aulas dadas
}

/** Progresso de um nível da turma — por padrão, o nível atual. */
export const turmaProgress = (
  turma: Pick<Turma, 'level' | 'levels' | 'slots'>,
  level: CEFRLevel = turma.level,
): TurmaProgress => {
  const all = turma.slots || [];
  const inLevel = all.filter(s => slotLevel(turma, s) === level);
  const taught = inLevel.filter(s => s.taught).length;
  const planned = inLevel.filter(s => !s.taught && s.plan).length;
  const nextIndex = all.findIndex(s => slotLevel(turma, s) === level && !s.taught);
  const nextNumber = nextIndex >= 0 ? inLevel.indexOf(all[nextIndex]) + 1 : 0;
  return {
    level,
    total: inLevel.length,
    taught,
    planned,
    empty: inLevel.length - taught - planned,
    nextIndex,
    nextNumber,
    percent: inLevel.length ? Math.round((taught / inLevel.length) * 100) : 0,
  };
};

/** Próximo nível do CEFR, ou null no C1. */
export const nextLevel = (level: CEFRLevel): CEFRLevel | null => {
  const order: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
  const i = order.indexOf(level);
  return i >= 0 && i < order.length - 1 ? order[i + 1] : null;
};

/** Resumo enxuto de uma aula para guardar dentro do quadradinho. */
export const planToSlotPlan = (plan: LessonPlan, source: TurmaSlotPlan['source']): TurmaSlotPlan => {
  const summary: TurmaSlotPlan = {
    id: plan.id,
    title: plan.title,
    isQuickLesson: !!plan.isQuickLesson,
    level: plan.level,
    grammarTopic: plan.grammarTopic,
    source,
    addedAt: Date.now(),
  };
  // Imagens recém-geradas chegam em base64 (~1 MB). Guardar isso aqui
  // estouraria o limite de 1 MB do documento da turma — só URL entra.
  if (plan.illustrationImage && !plan.illustrationImage.startsWith('data:')) {
    summary.image = plan.illustrationImage;
  }
  return summary;
};

/** Ordem de exibição: ativas → trancadas → encerradas; dentro, pela agenda da semana. */
export const sortTurmas = (turmas: Turma[]): Turma[] =>
  [...turmas].sort((a, b) => {
    const s = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
    if (s !== 0) return s;
    const firstDay = (t: Turma) => Math.min(...(t.weekdays.length ? t.weekdays.map(weekdayOrder) : [99]));
    const d = firstDay(a) - firstDay(b);
    if (d !== 0) return d;
    return (a.time || '').localeCompare(b.time || '');
  });

// ── Sugestões: qual aula da biblioteca serve para qual quadradinho ─────────
//
// Desde set/2026 o Quick Lesson grava o tema exatamente como está no
// currículo ("Simple Past"), então a maioria das aulas novas casa 100%.
// As aulas antigas foram digitadas à mão ("verb to be", "Past simple",
// "Passado simples"...). Para elas, comparamos as PALAVRAS do tema depois
// de normalizar (minúsculas, sem acento, sem plural, PT → EN, sem palavras
// vazias como "verb").

const STOPWORDS = new Set([
  'verb', 'verbs', 'verbo', 'verbos', 'the', 'a', 'an', 'and', 'e', 'vs', 'versus',
  'with', 'de', 'do', 'da', 'dos', 'das', 'of', 'tense', 'tenses', 'tempo', 'grammar',
  'gramatica', 'review', 'revisao', 'uso', 'use', 'usage', 'form', 'forms',
]);

const SYNONYMS: Record<string, string> = {
  progressive: 'continuous', continuo: 'continuous', presente: 'present', passado: 'past',
  futuro: 'future', simples: 'simple', perfeito: 'perfect', preposicoe: 'preposition',
  preposicao: 'preposition', comparativo: 'comparative', superlativo: 'superlative',
  condicional: 'conditional', condicionai: 'conditional', pronome: 'pronoun',
  possessivo: 'possessive', voz: 'voice', passiva: 'passive', modai: 'modal',
};

// Palavras que, sozinhas, mudam o tempo verbal. "Present Perfect Continuous"
// contém todas as palavras de "Present Continuous", mas é outro conteúdo.
const TENSE_MARKERS = new Set(['perfect', 'continuous', 'simple', 'past', 'future', 'present']);

// Plural simples: "comparatives" → "comparative". Não mexe em palavras que
// terminam em s sem ser plural ("continuous", "class", "this").
const stem = (w: string) =>
  w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w) ? w.slice(0, -1) : w;

export const normalizeTopic = (raw: string): string =>
  (raw || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const topicTokens = (raw: string): Set<string> => {
  const core = normalizeTopic(raw).replace(/\([^)]*\)/g, ' '); // ignora o que está entre parênteses
  return new Set(
    core.split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(stem)
      .map(w => SYNONYMS[w] || w)
      .filter(w => !STOPWORDS.has(w)),
  );
};

/**
 * Nota de 0 a 1 para "esta aula serve para este tema?".
 *  1.00  tema idêntico (aulas criadas pelo dropdown)
 *  0.95  mesmas palavras em outra ordem/grafia ("Past simple" = "Simple Past")
 *  0.75  a aula cobre o tema e mais alguma coisa ("Verb to be + jobs")
 *  0.55  temas parecidos (metade ou mais das palavras em comum)
 *  0     não serve
 */
export const topicMatchScore = (slotTopic: string, planTopic: string): number => {
  if (!slotTopic || !planTopic) return 0;
  if (normalizeTopic(slotTopic) === normalizeTopic(planTopic)) return 1;

  const a = topicTokens(slotTopic);
  const b = topicTokens(planTopic);
  if (a.size === 0 || b.size === 0) return 0;

  const inter = [...a].filter(t => b.has(t)).length;
  const aInB = inter === a.size;
  const bInA = inter === b.size;
  if (aInB && bInA) return 0.95;

  if (aInB) {
    // A aula tem palavras a mais. Se alguma delas muda o tempo verbal,
    // é outro conteúdo (Present Continuous ≠ Present Perfect Continuous).
    const extras = [...b].filter(t => !a.has(t));
    return extras.some(t => TENSE_MARKERS.has(t)) ? 0 : 0.75;
  }
  if (bInA && b.size >= 2) {
    const missing = [...a].filter(t => !b.has(t));
    return missing.some(t => TENSE_MARKERS.has(t)) ? 0 : 0.6;
  }

  const union = new Set([...a, ...b]).size;
  return inter >= 2 && inter / union >= 0.5 ? 0.55 : 0;
};

export const SAME_TOPIC_MIN = 0.9;
export const RELATED_TOPIC_MIN = 0.5;

export interface ScoredPlan {
  plan: LessonPlan;
  score: number;
}

/** Aulas do mesmo nível que combinam com o tema, melhores e mais novas primeiro. */
export const suggestPlans = (plans: LessonPlan[], level: CEFRLevel, topic: string): ScoredPlan[] =>
  plans
    .filter(p => p.level === level)
    .map(plan => ({ plan, score: topicMatchScore(topic, plan.grammarTopic) }))
    .filter(s => s.score >= RELATED_TOPIC_MIN)
    .sort((x, y) => y.score - x.score || (y.plan.createdAt || 0) - (x.plan.createdAt || 0));
