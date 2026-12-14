import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Modal from './Modal';
import { CEFRLevel, FromTurmaState, LessonPlan, Turma, TurmaSlotPrefill, TurmaSlotPlan } from '../types';
import {
  slotState, suggestPlans, planToSlotPlan, todayISO, formatDateBR, SAME_TOPIC_MIN,
} from '../services/turmaHelpers';
import {
  assignPlanToSlot, removePlanFromSlot, markSlotTaught, unmarkSlotTaught, setSlotNote,
  addExtraSlot, removeExtraSlot, getPlansByLevel, getAllPlansCached,
} from '../services/turmasService';

/**
 * Janela que abre ao clicar num quadradinho do caminho.
 *
 * Quadradinho vazio → as 3 opções pedidas:
 *   ⚡ Gerar Quick Lesson   (abre o formulário já com nível + tema + alunos)
 *   📚 Importar da Freedom Library
 *   💡 Ver sugestões        (aulas do mesmo tema e nível que já existem)
 *
 * Quadradinho com aula → abrir, apresentar, marcar como dada, trocar.
 * Quadradinho dado → data da aula, desmarcar.
 */

interface SlotSheetProps {
  turma: Turma;
  slotIndex: number | null;
  canEdit: boolean;
  /** Aulas do nível da turma, carregadas pela página (null = ainda carregando). */
  levelPlans: LessonPlan[] | null;
  onClose: () => void;
  onTurmaUpdated: (turma: Turma) => void;
  onToast: (message: string) => void;
}

type View = 'main' | 'library' | 'suggestions';

const LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
const PAGE = 24;

const SOURCE_LABEL: Record<TurmaSlotPlan['source'], string> = {
  quick: 'Criada pelo Quick Lesson para esta turma',
  library: 'Importada da Freedom Library',
  suggestion: 'Escolhida nas sugestões',
};

const authorFirstName = (authorName?: string) =>
  (authorName || 'Teacher').split('·')[0].trim().split(' ')[0] || 'Teacher';

const SlotSheet: React.FC<SlotSheetProps> = ({
  turma, slotIndex, canEdit, levelPlans, onClose, onTurmaUpdated, onToast,
}) => {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('main');
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [taughtDate, setTaughtDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [extraTopic, setExtraTopic] = useState('');
  const [showExtraInput, setShowExtraInput] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const slot = slotIndex !== null ? turma.slots[slotIndex] : null;
  const open = !!slot;

  // Reinicia a janela a cada quadradinho aberto.
  useEffect(() => {
    setView('main');
    setReplacing(false);
    setBusy(false);
    setError('');
    setTaughtDate(slot?.taughtAt || todayISO());
    setNote(slot?.note || '');
    setExtraTopic('');
    setShowExtraInput(false);
    setConfirmRemove(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot?.id]);

  // Onde cada aula já está sendo usada nesta turma (para avisar duplicidade).
  const usedAt = useMemo(() => {
    const map: Record<string, number> = {};
    turma.slots.forEach((s, i) => { if (s.plan) map[s.plan.id] = i + 1; });
    return map;
  }, [turma.slots]);

  if (!slot || slotIndex === null) return <Modal open={false} onClose={onClose}>{null}</Modal>;

  const number = slotIndex + 1;
  const state = slotState(slot);
  const fromTurma: FromTurmaState = { turmaId: turma.id, turmaName: turma.name, slotNumber: number };
  const showOptions = canEdit && (state === 'vazia' || replacing || (state === 'dada' && !slot.plan));

  // Executa uma alteração no banco mostrando "carregando" e tratando erro.
  const run = async (action: () => Promise<Turma>, toast?: string) => {
    setBusy(true);
    setError('');
    try {
      const updated = await action();
      onTurmaUpdated(updated);
      if (toast) onToast(toast);
      return true;
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Não foi possível salvar. Verifique sua conexão.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const choosePlan = async (plan: LessonPlan, source: TurmaSlotPlan['source']) => {
    const ok = await run(
      () => assignPlanToSlot(turma.id, slot.id, planToSlotPlan(plan, source)),
      `Aula ${number} preenchida: ${plan.title}`,
    );
    if (ok) { setView('main'); setReplacing(false); }
  };

  const goQuickLesson = () => {
    const prefill: TurmaSlotPrefill = {
      turmaId: turma.id,
      turmaName: turma.name,
      slotId: slot.id,
      slotNumber: number,
      level: turma.level,
      grammarTopic: slot.grammarTopic,
      studentCount: turma.studentCount,
    };
    navigate('/quick-generate', { state: { turmaSlot: prefill } });
  };

  const sameTopicCount = levelPlans ? suggestPlans(levelPlans, turma.level, slot.grammarTopic).filter(s => s.score >= SAME_TOPIC_MIN).length : null;
  const relatedCount = levelPlans ? suggestPlans(levelPlans, turma.level, slot.grammarTopic).length : null;

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} maxWidth="max-w-3xl" label={`Aula ${number}`}>
      {/* ── Cabeçalho ─────────────────────────────────────── */}
      <div className="bg-[#141414] text-white px-7 pt-8 pb-6 rounded-t-[2rem] relative overflow-hidden">
        {slot.plan?.image && (
          <>
            <img src={slot.plan.image} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'blur(16px)' }} />
            <div className="absolute inset-0 bg-[#141414]/80" />
          </>
        )}
        {!slot.plan?.image && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_10%_0%,rgba(247,147,30,0.25),transparent_60%)]" />}
        <div className="relative pr-10">
          <p className="text-freedom-orange text-[10px] font-black uppercase tracking-[0.3em]">
            Aula {number} de {turma.slots.length} · {turma.level} · {turma.name}
          </p>
          <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight leading-tight mt-2">{slot.grammarTopic}</h2>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <StatePill state={state} outside={!!slot.outsideLpg && !slot.plan} />
            {slot.isExtra && <span className="bg-white/10 text-white/80 px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest">Aula extra</span>}
            {slot.curriculumIndex !== null && (
              <span className="text-white/40 text-[10px] font-bold">Tema {slot.curriculumIndex + 1} da sequência {turma.level}</span>
            )}
          </div>
        </div>
      </div>

      <div className="p-6 md:p-7">
        {error && <p className="bg-red-50 border border-red-200 text-red-600 text-xs font-bold rounded-xl px-4 py-3 mb-5">{error}</p>}

        {view === 'main' && (
          <div className="space-y-6">
            {/* Aula dada: data */}
            {state === 'dada' && (
              <div className="bg-green-50 border border-green-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1">
                  <p className="text-green-800 font-extrabold text-sm">
                    ✓ {slot.outsideLpg && !slot.plan ? 'Dada fora do LPG' : 'Aula dada'}
                    {slot.taughtAt ? ` em ${formatDateBR(slot.taughtAt)}` : ''}
                  </p>
                  {!slot.taughtAt && <p className="text-green-700/70 text-[11px] font-bold">Sem data registrada.</p>}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={taughtDate}
                      onChange={e => setTaughtDate(e.target.value)}
                      className="p-2 border-2 border-green-200 bg-white rounded-xl text-xs font-bold text-freedom-gray outline-none focus:border-green-500"
                    />
                    <button type="button" disabled={busy || !taughtDate || taughtDate === slot.taughtAt}
                      onClick={() => run(() => markSlotTaught(turma.id, slot.id, taughtDate), 'Data atualizada')}
                      className="px-3 py-2 rounded-xl bg-green-600 text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40">
                      Salvar data
                    </button>
                    <button type="button" disabled={busy}
                      onClick={() => run(() => unmarkSlotTaught(turma.id, slot.id), `Aula ${number} voltou a ficar pendente`)}
                      className="px-3 py-2 rounded-xl text-green-700 hover:bg-green-100 text-[10px] font-black uppercase tracking-widest">
                      Desmarcar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Aula escolhida */}
            {slot.plan && !replacing && (
              <div className="flex gap-4 items-stretch">
                <div className="w-24 sm:w-28 shrink-0 aspect-[3/4] rounded-2xl overflow-hidden bg-gradient-to-br from-gray-700 to-black shadow-lg">
                  {slot.plan.image
                    ? <img src={slot.plan.image} alt="" className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-freedom-orange/40 font-black italic text-2xl">{slot.plan.level}</div>}
                </div>
                <div className="flex-1 min-w-0 flex flex-col">
                  <div className="flex items-center gap-2 mb-1">
                    {slot.plan.level && <span className="bg-freedom-orange text-white px-2.5 py-0.5 rounded-full text-[9px] font-black">{slot.plan.level}</span>}
                    {slot.plan.isQuickLesson && <span className="bg-freedom-gray text-freedom-orange px-2.5 py-0.5 rounded-full text-[9px] font-black">QUICK</span>}
                  </div>
                  <h3 className="text-freedom-gray font-extrabold text-lg leading-tight tracking-tight line-clamp-2">{slot.plan.title}</h3>
                  {slot.plan.grammarTopic && <p className="text-gray-500 text-xs font-bold mt-1 truncate">Grammar: {slot.plan.grammarTopic}</p>}
                  <p className="text-gray-400 text-[10px] font-bold uppercase tracking-widest mt-1">{SOURCE_LABEL[slot.plan.source]}</p>
                  <div className="flex flex-wrap gap-2 mt-auto pt-3">
                    <button type="button" onClick={() => navigate(`/lesson/${slot.plan!.id}`, { state: { fromTurma } })}
                      className="bg-white border-2 border-freedom-gray text-freedom-gray px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-gray-100 transition-colors">
                      Abrir aula
                    </button>
                    <button type="button" onClick={() => navigate(`/classroom/${slot.plan!.id}`)}
                      className="bg-freedom-orange text-white px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-md hover:bg-orange-500 transition-colors">
                      ▶ Apresentar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Marcar como dada (aula escolhida, ainda não dada) */}
            {canEdit && state === 'planejada' && !replacing && (
              <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <p className="flex-1 text-freedom-gray font-extrabold text-sm">Já deu esta aula para a turma?</p>
                <div className="flex items-center gap-2">
                  <input type="date" value={taughtDate} onChange={e => setTaughtDate(e.target.value)}
                    className="p-2 border-2 border-gray-200 bg-white rounded-xl text-xs font-bold text-freedom-gray outline-none focus:border-green-500" />
                  <button type="button" disabled={busy || !taughtDate}
                    onClick={() => run(() => markSlotTaught(turma.id, slot.id, taughtDate), `✓ Aula ${number} marcada como dada`)}
                    className="px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-[10px] font-black uppercase tracking-widest shadow-md disabled:opacity-40">
                    ✓ Marcar como dada
                  </button>
                </div>
              </div>
            )}

            {/* As 3 opções */}
            {showOptions && (
              <div>
                {replacing && (
                  <button type="button" onClick={() => setReplacing(false)} className="text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-freedom-gray mb-3">
                    ← Manter a aula atual
                  </button>
                )}
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-3">
                  {replacing ? 'Escolha a nova aula' : state === 'dada' ? 'Quer registrar qual aula foi dada? (opcional)' : 'Como você quer preencher esta aula?'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <OptionCard icon="⚡" title="Gerar Quick Lesson"
                    desc={`Abre o Quick Lesson já com ${turma.level}, ${turma.studentCount} ${turma.studentCount === 1 ? 'aluno' : 'alunos'} e o tema "${slot.grammarTopic}".`}
                    onClick={goQuickLesson} highlight />
                  <OptionCard icon="📚" title="Importar da Freedom Library"
                    desc="Escolha qualquer aula da biblioteca, sua ou de outro teacher."
                    onClick={() => setView('library')} />
                  <OptionCard icon="💡" title="Ver sugestões"
                    desc={sameTopicCount === null ? 'Buscando aulas deste tema…'
                      : sameTopicCount > 0 ? `${sameTopicCount} ${sameTopicCount === 1 ? 'aula pronta' : 'aulas prontas'} de ${slot.grammarTopic} no ${turma.level}.`
                      : relatedCount ? `${relatedCount} ${relatedCount === 1 ? 'aula parecida' : 'aulas parecidas'} no ${turma.level}.`
                      : `Ainda não há aulas deste tema no ${turma.level}.`}
                    badge={sameTopicCount ? String(sameTopicCount) : undefined}
                    onClick={() => setView('suggestions')} />
                </div>
              </div>
            )}

            {/* Ações secundárias */}
            {canEdit && (
              <div className="border-t border-gray-100 pt-5 space-y-3">
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {state === 'vazia' && (
                    <LinkButton disabled={busy} onClick={() => run(() => markSlotTaught(turma.id, slot.id), `Aula ${number} registrada como dada fora do LPG`)}>
                      ✓ Já dei esta aula fora do LPG
                    </LinkButton>
                  )}
                  {state === 'planejada' && !replacing && (
                    <LinkButton disabled={busy} onClick={() => setReplacing(true)}>⇄ Trocar aula</LinkButton>
                  )}
                  {slot.plan && !replacing && (
                    <LinkButton disabled={busy} onClick={() => run(() => removePlanFromSlot(turma.id, slot.id), `Aula ${number} esvaziada`)}>
                      Tirar a aula deste quadradinho
                    </LinkButton>
                  )}
                  {state === 'dada' && slot.plan && !replacing && (
                    <LinkButton disabled={busy} onClick={() => setReplacing(true)}>⇄ Trocar aula</LinkButton>
                  )}
                  <LinkButton disabled={busy} onClick={() => run(() => addExtraSlot(turma.id, slot.id), `Mais uma aula de ${slot.grammarTopic} adicionada depois da aula ${number}`)}>
                    + Mais uma aula deste tema
                  </LinkButton>
                  <LinkButton disabled={busy} onClick={() => setShowExtraInput(v => !v)}>+ Aula extra de tema livre</LinkButton>
                  {slot.isExtra && (
                    <LinkButton danger disabled={busy} onClick={() => setConfirmRemove(true)}>Remover este quadradinho</LinkButton>
                  )}
                </div>

                {showExtraInput && (
                  <div className="flex gap-2 animate-fadeIn">
                    <input autoFocus value={extraTopic} onChange={e => setExtraTopic(e.target.value)}
                      placeholder="Ex.: Review lesson, Mid-term test, Question tags…"
                      className="flex-1 p-2.5 border-2 border-gray-200 rounded-xl text-sm font-medium outline-none focus:border-freedom-orange" />
                    <button type="button" disabled={busy || !extraTopic.trim()}
                      onClick={async () => {
                        const ok = await run(() => addExtraSlot(turma.id, slot.id, extraTopic), `Aula extra "${extraTopic.trim()}" adicionada depois da aula ${number}`);
                        if (ok) { setExtraTopic(''); setShowExtraInput(false); }
                      }}
                      className="px-4 rounded-xl bg-freedom-gray text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40">
                      Adicionar
                    </button>
                  </div>
                )}

                {confirmRemove && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-3 animate-fadeIn">
                    <p className="flex-1 text-red-700 text-xs font-bold">Remover a aula extra {number} do caminho? A aula em si continua na biblioteca.</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setConfirmRemove(false)} className="px-3 py-2 text-[10px] font-black uppercase tracking-widest text-gray-500">Cancelar</button>
                      <button type="button" disabled={busy}
                        onClick={async () => { const ok = await run(() => removeExtraSlot(turma.id, slot.id), `Aula extra removida`); if (ok) onClose(); }}
                        className="px-3 py-2 rounded-lg bg-red-500 text-white text-[10px] font-black uppercase tracking-widest">Remover</button>
                    </div>
                  </div>
                )}

                {/* Anotação */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">Anotação desta aula</label>
                  <textarea value={note} onChange={e => setNote(e.target.value)}
                    onBlur={() => { if (note.trim() !== (slot.note || '')) run(() => setSlotNote(turma.id, slot.id, note), 'Anotação salva'); }}
                    placeholder="Ex.: revisar plural na próxima; dois alunos faltaram."
                    className="w-full p-3 border-2 border-gray-100 bg-gray-50 focus:bg-white rounded-xl text-sm font-medium outline-none focus:border-freedom-orange h-16 resize-none" />
                </div>
              </div>
            )}

            {!canEdit && slot.note && (
              <p className="text-sm text-gray-600 bg-gray-50 rounded-xl p-3"><span className="font-black text-[10px] uppercase tracking-widest text-gray-400 mr-2">Anotação</span>{slot.note}</p>
            )}
            {!canEdit && !slot.plan && state !== 'dada' && (
              <p className="text-sm text-gray-400 font-bold text-center py-4">Quadradinho ainda vazio. Só o professor da turma pode preenchê-lo.</p>
            )}
          </div>
        )}

        {view === 'library' && (
          <LibraryPicker
            turmaLevel={turma.level}
            levelPlans={levelPlans}
            usedAt={usedAt}
            busy={busy}
            onBack={() => setView('main')}
            onPick={plan => choosePlan(plan, 'library')}
          />
        )}

        {view === 'suggestions' && (
          <SuggestionsList
            level={turma.level}
            topic={slot.grammarTopic}
            levelPlans={levelPlans}
            usedAt={usedAt}
            busy={busy}
            onBack={() => setView('main')}
            onPick={plan => choosePlan(plan, 'suggestion')}
            onCreate={goQuickLesson}
          />
        )}
      </div>
    </Modal>
  );
};

// ── Peças pequenas ────────────────────────────────────────────

const StatePill: React.FC<{ state: ReturnType<typeof slotState>; outside: boolean }> = ({ state, outside }) => {
  const meta = state === 'dada'
    ? { text: outside ? '✓ Dada fora do LPG' : '✓ Dada', cls: 'bg-green-500 text-white' }
    : state === 'planejada'
      ? { text: '● Aula pronta', cls: 'bg-freedom-orange text-white' }
      : { text: '○ Vazia', cls: 'bg-white/10 text-white/70' };
  return <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${meta.cls}`}>{meta.text}</span>;
};

const OptionCard: React.FC<{ icon: string; title: string; desc: string; onClick: () => void; highlight?: boolean; badge?: string }> = ({
  icon, title, desc, onClick, highlight, badge,
}) => (
  <button type="button" onClick={onClick}
    className={`group relative text-left p-4 rounded-2xl border-2 transition-all hover:-translate-y-0.5 hover:shadow-lg ${
      highlight ? 'border-freedom-orange bg-orange-50/70 hover:bg-orange-50' : 'border-gray-100 bg-gray-50 hover:border-freedom-orange hover:bg-white'
    }`}>
    {badge && <span className="absolute top-3 right-3 bg-freedom-orange text-white text-[10px] font-black w-6 h-6 rounded-full flex items-center justify-center">{badge}</span>}
    <span className="text-2xl block mb-2">{icon}</span>
    <span className="block font-black text-sm text-freedom-gray leading-tight group-hover:text-freedom-orange transition-colors">{title}</span>
    <span className="block text-[11px] text-gray-500 font-semibold leading-snug mt-1">{desc}</span>
  </button>
);

const LinkButton: React.FC<{ onClick: () => void; children: React.ReactNode; disabled?: boolean; danger?: boolean }> = ({ onClick, children, disabled, danger }) => (
  <button type="button" onClick={onClick} disabled={disabled}
    className={`text-[11px] font-black uppercase tracking-wider transition-colors disabled:opacity-40 ${danger ? 'text-red-400 hover:text-red-600' : 'text-gray-400 hover:text-freedom-orange'}`}>
    {children}
  </button>
);

const LessonRow: React.FC<{ plan: LessonPlan; usedAt?: number; busy: boolean; onPick: () => void; tag?: string }> = ({ plan, usedAt, busy, onPick, tag }) => (
  <div className="flex items-center gap-3 p-2.5 rounded-2xl border border-gray-100 hover:border-orange-200 hover:bg-orange-50/30 transition-colors">
    <div className="w-12 h-16 shrink-0 rounded-xl overflow-hidden bg-gradient-to-br from-gray-700 to-black">
      {plan.illustrationImage
        ? <img src={plan.illustrationImage} alt="" loading="lazy" className="w-full h-full object-cover" />
        : <div className="w-full h-full flex items-center justify-center text-freedom-orange/40 font-black italic text-xs">{plan.level}</div>}
    </div>
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
        <span className="bg-freedom-orange/10 text-freedom-orange px-2 py-0.5 rounded-full text-[9px] font-black">{plan.level}</span>
        {plan.isQuickLesson && <span className="bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full text-[9px] font-black">QUICK</span>}
        {tag && <span className="bg-green-50 text-green-700 px-2 py-0.5 rounded-full text-[9px] font-black">{tag}</span>}
        {usedAt && <span className="bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full text-[9px] font-black">Já usada na aula {usedAt}</span>}
      </div>
      <p className="text-freedom-gray font-extrabold text-sm leading-tight truncate">{plan.title}</p>
      <p className="text-gray-400 text-[10px] font-bold truncate">
        {plan.grammarTopic} · Teacher {authorFirstName(plan.authorName)} · {new Date(plan.createdAt).toLocaleDateString('pt-BR')}
      </p>
    </div>
    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
      <a href={`#/lesson/${plan.id}`} target="_blank" rel="noopener noreferrer"
        className="text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-freedom-gray px-2 py-1">
        Ver ↗
      </a>
      <button type="button" onClick={onPick} disabled={busy}
        className="bg-freedom-gray hover:bg-freedom-orange text-white px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors disabled:opacity-40">
        Usar
      </button>
    </div>
  </div>
);

const Spinner = () => (
  <div className="flex justify-center py-12">
    <div className="w-8 h-8 border-4 border-freedom-orange border-t-transparent rounded-full animate-spin" />
  </div>
);

// ── Importar da Freedom Library ───────────────────────────────

const LibraryPicker: React.FC<{
  turmaLevel: CEFRLevel;
  levelPlans: LessonPlan[] | null;
  usedAt: Record<string, number>;
  busy: boolean;
  onBack: () => void;
  onPick: (plan: LessonPlan) => void;
}> = ({ turmaLevel, levelPlans, usedAt, busy, onBack, onPick }) => {
  const [level, setLevel] = useState<CEFRLevel | 'ALL'>(turmaLevel);
  const [search, setSearch] = useState('');
  const [plans, setPlans] = useState<LessonPlan[] | null>(null);
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    let alive = true;
    setLimit(PAGE);
    if (level === turmaLevel && levelPlans) { setPlans(levelPlans); return; }
    setPlans(null);
    (level === 'ALL' ? getAllPlansCached() : getPlansByLevel(level)).then(p => { if (alive) setPlans(p); });
    return () => { alive = false; };
  }, [level, turmaLevel, levelPlans]);

  const term = search.trim().toLowerCase();
  const filtered = (plans || []).filter(p => !term
    || p.title?.toLowerCase().includes(term)
    || p.grammarTopic?.toLowerCase().includes(term)
    || p.vocabularyFocus?.toLowerCase().includes(term)
    || p.authorName?.toLowerCase().includes(term));

  return (
    <div>
      <button type="button" onClick={onBack} className="text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-freedom-gray mb-4">← Voltar</button>
      <h3 className="text-freedom-gray font-extrabold text-xl tracking-tight mb-4">📚 Importar da Freedom Library</h3>
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <input autoFocus value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE); }}
          placeholder="Buscar por título, gramática, vocabulário ou teacher…"
          className="flex-1 p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium outline-none focus:border-freedom-orange focus:bg-white" />
        <select value={level} onChange={e => setLevel(e.target.value as CEFRLevel | 'ALL')}
          className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold outline-none focus:border-freedom-orange">
          {LEVELS.map(l => <option key={l} value={l}>{l}{l === turmaLevel ? ' (nível da turma)' : ''}</option>)}
          <option value="ALL">Todos os níveis</option>
        </select>
      </div>

      {plans === null ? <Spinner /> : filtered.length === 0 ? (
        <p className="text-center text-gray-400 font-bold text-sm py-10">Nenhuma aula encontrada{term ? ` para "${search}"` : ''}.</p>
      ) : (
        <>
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">{filtered.length} {filtered.length === 1 ? 'aula' : 'aulas'}</p>
          <div className="space-y-2">
            {filtered.slice(0, limit).map(p => (
              <LessonRow key={p.id} plan={p} usedAt={usedAt[p.id]} busy={busy} onPick={() => onPick(p)} />
            ))}
          </div>
          {filtered.length > limit && (
            <button type="button" onClick={() => setLimit(l => l + PAGE)}
              className="w-full mt-3 py-3 rounded-xl bg-gray-50 hover:bg-gray-100 text-[10px] font-black uppercase tracking-widest text-gray-500">
              Mostrar mais ({filtered.length - limit})
            </button>
          )}
        </>
      )}
    </div>
  );
};

// ── Ver sugestões ─────────────────────────────────────────────

const SuggestionsList: React.FC<{
  level: CEFRLevel;
  topic: string;
  levelPlans: LessonPlan[] | null;
  usedAt: Record<string, number>;
  busy: boolean;
  onBack: () => void;
  onPick: (plan: LessonPlan) => void;
  onCreate: () => void;
}> = ({ level, topic, levelPlans, usedAt, busy, onBack, onPick, onCreate }) => {
  const scored = levelPlans ? suggestPlans(levelPlans, level, topic) : null;
  const same = scored?.filter(s => s.score >= SAME_TOPIC_MIN) || [];
  const related = scored?.filter(s => s.score < SAME_TOPIC_MIN) || [];

  return (
    <div>
      <button type="button" onClick={onBack} className="text-[10px] font-black uppercase tracking-widest text-gray-400 hover:text-freedom-gray mb-4">← Voltar</button>
      <h3 className="text-freedom-gray font-extrabold text-xl tracking-tight">💡 Sugestões para "{topic}"</h3>
      <p className="text-gray-400 text-xs font-bold mb-5">Aulas do {level} que já existem na biblioteca com este tema gramatical.</p>

      {scored === null ? <Spinner /> : scored.length === 0 ? (
        <div className="text-center py-8 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
          <p className="text-3xl mb-2">🌱</p>
          <p className="text-freedom-gray font-extrabold">Ainda não existe aula de {topic} no {level}.</p>
          <p className="text-gray-400 text-xs font-bold mt-1 mb-4">A primeira pode ser a sua — e depois ela aparece aqui para os outros teachers.</p>
          <button type="button" onClick={onCreate}
            className="bg-freedom-orange text-white px-5 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg hover:bg-orange-500">
            ⚡ Criar com o Quick Lesson
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {same.length > 0 && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-green-700 mb-2">Mesmo tema · {same.length}</p>
              <div className="space-y-2">
                {same.map(s => <LessonRow key={s.plan.id} plan={s.plan} usedAt={usedAt[s.plan.id]} busy={busy} onPick={() => onPick(s.plan)} />)}
              </div>
            </div>
          )}
          {related.length > 0 && (
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Temas parecidos · {related.length}</p>
              <div className="space-y-2">
                {related.map(s => <LessonRow key={s.plan.id} plan={s.plan} usedAt={usedAt[s.plan.id]} busy={busy} onPick={() => onPick(s.plan)} />)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SlotSheet;
