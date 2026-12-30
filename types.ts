
export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export type StudentCount = 1 | 2 | 3 | 4 | 5;
export type Duration = '30 min' | '1h' | '2h' | '3h';

export interface User {
  id?: string;        // uid do Firebase Auth (preenchido pelo App.tsx)
  name: string;
  email: string;
  username?: string;
  role?: 'admin' | 'teacher';
  photo?: string;
  age?: number;
  gender?: string;
  bio?: string;
  joinedAt?: number;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface Section {
  title: string;
  description: string;
  teacherNotes?: string;
  studentContent?: string;
  isConversation?: boolean;
  durationMinutes?: number;
  backgroundQuestions?: string[];
}

export interface AudioConfig {
  enabled: boolean;
  gender: 'male' | 'female';
  accent: 'american' | 'british';
  voiceName: string;
}

// Entrada da lista de vocabulario do Student Worksheet.
// Uma palavra em ingles pode ter mais de um significado em portugues,
// por isso "translations" e uma lista (ex: "play" = jogar, brincar, tocar).
export interface VocabEntry {
    word: string;
    translations: string[];
}

export interface LessonPlan {
  id: string;
  createdAt: number;
  authorName: string;
  // uid do Firebase Auth de quem criou a aula. Gravados pelo
  // saveLessonPlanSafely em toda aula salva — é por eles (e não pelo
  // authorName, que muda quando o professor edita o perfil) que sabemos
  // de quem a aula é. Ver isPlanOwnedBy() em services/storageService.ts.
  userId?: string;
  authorId?: string;
  title: string;
  level: CEFRLevel;
  studentCount: StudentCount;
  duration: Duration;
  grammarTopic: string;
  vocabularyFocus: string;
  isQuickLesson?: boolean;
  illustrationImage?: string; 
  visualPrompt?: string;
  quiz?: QuizQuestion[];
  sections: Section[];
  icebreaker?: string;
  closingActivity?: string;
  homework?: string;
  audioConfig?: AudioConfig;
    // Cache das traducoes do vocabulario para o Student Worksheet.
    // Geramos uma vez (custa uma chamada de IA) e salvamos aqui no plano -
    // os proximos downloads do worksheet saem instantaneos e de graca.
    vocabTranslations?: VocabEntry[];
}

export interface UserStats {
  totalLessons: number;
  levelDistribution: Record<CEFRLevel, number>;
}

// ── Inspirações semanais ──────────────────────────────────────
// Geradas no servidor (gemini-background, action generateInspirations)
// todo domingo às 18h e lidas pelo app em inspirations/current.

export type InspirationCategoryId =
  | 'business'
  | 'science-tech'
  | 'health'
  | 'politics'
  | 'culture-history'
  | 'travel'
  | 'trending'
  | 'entertainment'
  | 'kids'
  | 'teens';

export interface InspirationProposal {
  id: string;                       // ex: "business-3"
  title: string;                    // em inglês
  hook: string;                     // 2 frases em inglês
  level: CEFRLevel;                 // nível sugerido
  vocabulary: string[];             // 6-8 palavras em inglês
  conversationQuestions: string[];  // 3 perguntas em inglês
  grammarIdea: string;              // ponto gramatical sugerido (inglês)
  whyNow: string;                   // por que agora (português)
  isTrending: boolean;              // ligado a um fato da semana?
}

export interface InspirationCategory {
  id: InspirationCategoryId;
  label: string;
  emoji: string;
  proposals: InspirationProposal[];
}

export interface InspirationHeadline {
  topic: string;  // manchete curta em inglês
  why: string;    // por que está em alta (português)
}

export interface WeeklyInspirations {
  weekId: string;        // "AAAA-MM-DD" (data da geração, fuso de Brasília)
  generatedAt: number;   // timestamp ms
  validUntil: number;    // próximo domingo 18h (ms)
  model: string;
  groundingUsed: boolean; // true = pesquisa no Google funcionou nesta semana
  headlines: InspirationHeadline[];
  categories: InspirationCategory[];
}

// Resumo de uma semana, guardado em inspirations/index (lista "Insights
// antigos"). É leve de propósito: a lista carrega 1 documento pequeno e o
// conteúdo completo de cada semana (~40 KB) só é lido quando o professor
// abre aquela semana.
export interface InspirationWeekSummary {
  weekId: string;
  generatedAt: number;
  total: number;
  groundingUsed: boolean;
  headlines: InspirationHeadline[];
}

export interface InspirationsIndex {
  weeks: InspirationWeekSummary[]; // mais recente primeiro
  updatedAt: number;
}

// O que a aba Inspirações envia ao Quick Lesson via navigate(..., { state })
// para pré-preencher o formulário.
export interface InspirationPrefill {
  title: string;
  level: CEFRLevel;
  vocabularyFocus: string;
  extraInfo: string;
  grammarIdea?: string;
}

// ── Minhas Turmas ─────────────────────────────────────────────
// Cada turma é um documento na coleção "turmas" do Firestore.
// Dentro dela, `slots` é o "caminho": um quadradinho por aula, na ordem
// da sequência gramatical oficial (data/grammarCurriculum.ts).
// A mesma pasta acompanha a turma por vários níveis: ao terminar o A1,
// "Iniciar A2" acrescenta o caminho do A2 depois da linha de chegada.

export type TurmaStatus = 'ativa' | 'trancada' | 'encerrada';
export type Weekday = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

// Resumo da aula que ocupa um quadradinho. Guardamos uma cópia pequena
// (título, imagem) para o caminho abrir sem precisar baixar cada aula.
export interface TurmaSlotPlan {
  id: string;
  title: string;
  image?: string;            // sempre URL do Storage, nunca base64
  isQuickLesson?: boolean;
  level?: CEFRLevel;
  grammarTopic?: string;
  source: 'quick' | 'library' | 'suggestion' | 'gestao';
  addedAt: number;
}

export interface TurmaSlot {
  id: string;                     // estável, não muda se o caminho for reorganizado
  level?: CEFRLevel;              // nível a que o quadradinho pertence (ausente nas turmas antigas = 1º nível)
  grammarTopic: string;           // tema gramatical deste quadradinho
  curriculumIndex: number | null; // posição na sequência oficial (0 = 1º tema) ou null para tema livre
  isExtra?: boolean;              // "extra class" inserida pelo professor (reforço ou tema fora do cronograma)
  plan?: TurmaSlotPlan;           // aula escolhida para este quadradinho
  taught?: boolean;               // aula já foi dada
  taughtAt?: string;              // 'AAAA-MM-DD'
  outsideLpg?: boolean;           // dada sem uma aula do LPG (ex.: antes da turma existir aqui)
  note?: string;                  // anotação livre do professor
  gestao?: string;                // veio da chamada da Gestão (id da aula lá, ou 'antes'); gravado só pelo servidor
}

export interface Turma {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;               // padrão: "Seg/Qua - 21h"
  autoName: boolean;          // true = nome acompanha dias/horário automaticamente
  level: CEFRLevel;           // nível ATUAL da turma (o último iniciado)
  levels?: CEFRLevel[];       // níveis do caminho, na ordem (ex.: ['A1', 'A2'])
  weekdays: Weekday[];
  time: string;               // 'HH:MM'
  studentCount: StudentCount;
  modalidade?: string;        // 'VIP' | 'Dupla' | 'Grupo', vinda da Gestão (sem ela, sai do nº de alunos)
  alunos?: string[];          // primeiros nomes, vindos da Gestão
  status: TurmaStatus;
  startDate?: string;         // 'AAAA-MM-DD'
  notes?: string;
  slots: TurmaSlot[];
  gestaoId?: string;          // turma ligada à Freedom Gestão (dias, horário, nível e alunos vêm de lá)
  nivelDaGestao?: string;     // último nível visto lá (pode ser A0 ou Kids)
  nomeDaGestao?: string;      // último nome gerado; enquanto `name` for igual, ele acompanha a Gestão
  criadaPelaGestao?: boolean; // pasta criada pela sincronização
  previousTurmaId?: string;   // legado: elo entre pastas de níveis diferentes (não é mais criado)
  nextTurmaId?: string;
  createdAt: number;
  updatedAt: number;
}

// O que a turma envia ao Quick Lesson via navigate(..., { state })
// quando o professor clica em "Gerar Quick Lesson" num quadradinho vazio.
export interface TurmaSlotPrefill {
  turmaId: string;
  turmaName: string;
  slotId: string;
  slotNumber: number;          // posição no caminho, começando em 1
  level: CEFRLevel;
  grammarTopic: string;
  studentCount: StudentCount;
}

// O que o Quick Lesson / a turma enviam para a tela da aula, para ela
// mostrar o atalho "← Voltar para a turma".
export interface FromTurmaState {
  turmaId: string;
  turmaName: string;
  slotNumber?: number;
  justLinked?: boolean;        // true = a aula acabou de ser criada e entrou no caminho
  linkFailed?: boolean;        // true = a aula foi salva, mas não conseguimos ligar à turma
}
