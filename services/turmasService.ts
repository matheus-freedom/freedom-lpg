import { db, auth } from './firebase';
import {
  collection, doc, getDoc, getDocs, query, where, setDoc, updateDoc,
  deleteDoc, runTransaction, deleteField,
} from 'firebase/firestore';
import { CEFRLevel, LessonPlan, StudentCount, Turma, TurmaSlot, TurmaSlotPlan, TurmaStatus, Weekday } from '../types';
import { getSavedPlans } from './storageService';
import { buildPathForLevel, buildTurmaName, newId, nextLevel, normalizeTurma, sortTurmas, sortWeekdays, todayISO, turmaLevels } from './turmaHelpers';

/**
 * ─── Minhas Turmas · acesso ao Firestore ───────────────────────────────────
 *
 * Coleção "turmas": um documento por turma, com o caminho inteiro (array
 * `slots`) dentro dele. Uma turma de 30 aulas ocupa ~15 KB — longe do
 * limite de 1 MB — e abrir a pasta custa 1 leitura só.
 *
 * Toda alteração de quadradinho passa por `mutateSlots`, que usa uma
 * TRANSAÇÃO: lê a versão mais recente da turma, aplica a mudança e grava.
 * Sem isso, duas abas abertas (ou o Quick Lesson terminando enquanto o
 * professor mexe na turma) poderiam apagar a alteração uma da outra.
 */

const TURMAS = 'turmas';
const PLANS = 'plans';

// O Firestore recusa campos `undefined`, inclusive dentro de objetos.
// O "vai e volta" pelo JSON remove todos eles de uma vez.
const clean = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));

// Toda turma lida do banco passa por normalizeTurma: turmas criadas antes
// do caminho com vários níveis ganham `levels` e `slot.level` na leitura.
const fromSnap = (id: string, data: any): Turma => normalizeTurma({ ...data, id, slots: data.slots || [] } as Turma);

const getOwnerName = async (uid: string): Promise<string> => {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    const name = snap.exists() ? (snap.data().name || '').trim() : '';
    return name || auth.currentUser?.displayName || 'Teacher';
  } catch {
    return auth.currentUser?.displayName || 'Teacher';
  }
};

// ── Leitura ──────────────────────────────────────────────────

export const listMyTurmas = async (uid: string): Promise<Turma[]> => {
  const snap = await getDocs(query(collection(db, TURMAS), where('ownerId', '==', uid)));
  return sortTurmas(snap.docs.map(d => fromSnap(d.id, d.data())));
};

/** Só para o admin: turmas de todos os professores. */
export const listAllTurmas = async (): Promise<Turma[]> => {
  const snap = await getDocs(collection(db, TURMAS));
  return sortTurmas(snap.docs.map(d => fromSnap(d.id, d.data())));
};

export const getTurma = async (id: string): Promise<Turma | null> => {
  const snap = await getDoc(doc(db, TURMAS, id));
  return snap.exists() ? fromSnap(snap.id, snap.data()) : null;
};

// ── Criar / editar / excluir ──────────────────────────────────

export interface TurmaInput {
  name: string;
  autoName: boolean;
  level: CEFRLevel;
  weekdays: Weekday[];
  time: string;
  studentCount: StudentCount;
  status: TurmaStatus;
  startDate?: string;
  notes?: string;
}

/**
 * Cria a pasta da turma com o caminho do nível.
 * `startAt` = índice do tema em que a turma está hoje (0 = começando agora).
 */
export const createTurma = async (input: TurmaInput, startAt = 0): Promise<Turma> => {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado');

  const now = Date.now();
  const weekdays = sortWeekdays(input.weekdays);
  const turma: Turma = {
    ...input,
    id: newId('t'),
    ownerId: user.uid,
    ownerName: await getOwnerName(user.uid),
    weekdays,
    name: input.autoName ? buildTurmaName(weekdays, input.time) : input.name.trim(),
    notes: input.notes?.trim() || undefined,
    startDate: input.startDate || undefined,
    levels: [input.level],
    slots: buildPathForLevel(input.level, startAt),
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, TURMAS, turma.id), clean(turma));
  return turma;
};

/** Edita os dados da turma (não o caminho). O nível não muda por aqui. */
export const updateTurmaInfo = async (id: string, input: Omit<TurmaInput, 'level'>): Promise<void> => {
  const weekdays = sortWeekdays(input.weekdays);
  const updates: Record<string, any> = {
    weekdays,
    time: input.time,
    studentCount: input.studentCount,
    status: input.status,
    autoName: input.autoName,
    name: input.autoName ? buildTurmaName(weekdays, input.time) : input.name.trim(),
    startDate: input.startDate ? input.startDate : deleteField(),
    notes: input.notes?.trim() ? input.notes.trim() : deleteField(),
    updatedAt: Date.now(),
  };
  await updateDoc(doc(db, TURMAS, id), updates);
};

export const setTurmaStatus = async (id: string, status: TurmaStatus): Promise<void> => {
  await updateDoc(doc(db, TURMAS, id), { status, updatedAt: Date.now() });
};

export const deleteTurma = async (turma: Turma): Promise<void> => {
  await deleteDoc(doc(db, TURMAS, turma.id));
  // Desfaz os elos com a turma do nível anterior/seguinte, se existirem.
  // Se falhar (a outra turma já não existe), não tem problema.
  if (turma.previousTurmaId) {
    updateDoc(doc(db, TURMAS, turma.previousTurmaId), { nextTurmaId: deleteField() }).catch(() => {});
  }
  if (turma.nextTurmaId) {
    updateDoc(doc(db, TURMAS, turma.nextTurmaId), { previousTurmaId: deleteField() }).catch(() => {});
  }
};

// ── O caminho (quadradinhos) ─────────────────────────────────

/**
 * Aplica `change` à lista de quadradinhos dentro de uma transação e devolve
 * a turma atualizada. `change` recebe uma cópia e pode alterá-la à vontade.
 */
const mutateSlots = async (turmaId: string, change: (slots: TurmaSlot[]) => TurmaSlot[] | void): Promise<Turma> => {
  const ref = doc(db, TURMAS, turmaId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Turma não encontrada.');
    const current = fromSnap(snap.id, snap.data());
    const copy: TurmaSlot[] = clean(current.slots);
    const result = change(copy) || copy;
    const updatedAt = Date.now();
    tx.update(ref, { slots: clean(result), updatedAt });
    return { ...current, slots: result, updatedAt };
  });
};

const findSlot = (slots: TurmaSlot[], slotId: string): TurmaSlot => {
  const slot = slots.find(s => s.id === slotId);
  if (!slot) throw new Error('Este quadradinho não existe mais. Recarregue a página.');
  return slot;
};

/** Coloca uma aula no quadradinho (substitui a anterior, se houver). */
export const assignPlanToSlot = (turmaId: string, slotId: string, plan: TurmaSlotPlan) =>
  mutateSlots(turmaId, slots => {
    const slot = findSlot(slots, slotId);
    slot.plan = plan;
    // Se o quadradinho estava marcado como "dado fora do LPG", agora tem aula do LPG.
    delete slot.outsideLpg;
  });

export const removePlanFromSlot = (turmaId: string, slotId: string) =>
  mutateSlots(turmaId, slots => {
    delete findSlot(slots, slotId).plan;
  });

/** Marca como dada. Sem aula do LPG no quadradinho, fica registrado como "fora do LPG". */
export const markSlotTaught = (turmaId: string, slotId: string, date: string = todayISO()) =>
  mutateSlots(turmaId, slots => {
    const slot = findSlot(slots, slotId);
    slot.taught = true;
    slot.taughtAt = date || todayISO();
    if (slot.plan) delete slot.outsideLpg;
    else slot.outsideLpg = true;
  });

export const unmarkSlotTaught = (turmaId: string, slotId: string) =>
  mutateSlots(turmaId, slots => {
    const slot = findSlot(slots, slotId);
    delete slot.taught;
    delete slot.taughtAt;
    delete slot.outsideLpg;
  });

export const setSlotNote = (turmaId: string, slotId: string, note: string) =>
  mutateSlots(turmaId, slots => {
    const slot = findSlot(slots, slotId);
    if (note.trim()) slot.note = note.trim();
    else delete slot.note;
  });

/**
 * Insere uma "extra class" logo depois de `afterSlotId` (é o botão "+" da
 * estrada entre duas aulas). Ela pertence ao mesmo nível da aula anterior.
 *  - sem `topic`: reforço — mais uma aula do mesmo tema da aula anterior;
 *  - com `topic`: tema fora do cronograma (revisão, prova, tema de outro nível...).
 * Devolve a turma atualizada e o id do quadradinho novo.
 */
export const insertExtraClass = async (turmaId: string, afterSlotId: string, topic?: string) => {
  const id = newId('s');
  const turma = await mutateSlots(turmaId, slots => {
    const ref = findSlot(slots, afterSlotId);
    const custom = topic?.trim();
    const extra: TurmaSlot = {
      id,
      level: ref.level,
      grammarTopic: custom || ref.grammarTopic,
      curriculumIndex: custom ? null : ref.curriculumIndex,
      isExtra: true,
    };
    slots.splice(slots.indexOf(ref) + 1, 0, extra);
  });
  return { turma, slotId: id };
};

/** Só quadradinhos extras podem sair — os da sequência oficial ficam. */
export const removeExtraSlot = (turmaId: string, slotId: string) =>
  mutateSlots(turmaId, slots => {
    const slot = findSlot(slots, slotId);
    if (!slot.isExtra) throw new Error('Os temas da sequência oficial não podem ser removidos.');
    return slots.filter(s => s.id !== slotId);
  });

/**
 * "Iniciar A2": acrescenta o caminho do próximo nível depois da linha de
 * chegada do nível atual, na MESMA pasta. O caminho anterior continua lá,
 * inclusive com as aulas que ficaram por dar (podem ser registradas depois).
 */
export const startNextLevel = async (turmaId: string): Promise<Turma> => {
  const ref = doc(db, TURMAS, turmaId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Turma não encontrada.');
    const current = fromSnap(snap.id, snap.data());
    const levels = turmaLevels(current);
    const next = nextLevel(current.level);
    if (!next) throw new Error('A turma já está no último nível (C1).');
    if (levels.includes(next)) throw new Error(`O caminho do ${next} já existe nesta turma.`);
    const slots = [...current.slots, ...buildPathForLevel(next)];
    const updatedAt = Date.now();
    const newLevels = [...levels, next];
    tx.update(ref, { level: next, levels: newLevels, slots: clean(slots), updatedAt });
    return { ...current, level: next, levels: newLevels, slots, updatedAt };
  });
};

// ── Aulas da biblioteca (para sugestões e importação) ──────────
// Guardamos o resultado por alguns minutos: abrir vários quadradinhos
// seguidos não baixa a biblioteca de novo a cada clique.

const CACHE_MS = 3 * 60 * 1000;
const levelCache = new Map<CEFRLevel, { at: number; plans: LessonPlan[] }>();
let allCache: { at: number; plans: LessonPlan[] } | null = null;

export const getPlansByLevel = async (level: CEFRLevel, force = false): Promise<LessonPlan[]> => {
  const hit = levelCache.get(level);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.plans;
  try {
    const snap = await getDocs(query(collection(db, PLANS), where('level', '==', level)));
    const plans = snap.docs
      .map(d => d.data() as LessonPlan)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    levelCache.set(level, { at: Date.now(), plans });
    return plans;
  } catch (e) {
    console.error('Erro ao buscar aulas do nível:', e);
    return hit?.plans || [];
  }
};

export const getAllPlansCached = async (force = false): Promise<LessonPlan[]> => {
  if (!force && allCache && Date.now() - allCache.at < CACHE_MS) return allCache.plans;
  const plans = await getSavedPlans();
  allCache = { at: Date.now(), plans };
  return plans;
};

/** Chamado depois de criar uma aula nova, para ela aparecer nas sugestões. */
export const invalidatePlansCache = () => {
  levelCache.clear();
  allCache = null;
};
