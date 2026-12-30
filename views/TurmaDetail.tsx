import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import TurmaPath from '../components/TurmaPath';
import SlotSheet from '../components/SlotSheet';
import TurmaFormModal from '../components/TurmaFormModal';
import ConfirmDialog from '../components/ConfirmDialog';
import ExtraClassModal from '../components/ExtraClassModal';
import { CEFRLevel, LessonPlan, Turma, TurmaStatus, User } from '../types';
import {
  deleteTurma, getPlansByLevel, getTurma, setTurmaStatus, startNextLevel,
} from '../services/turmasService';
import {
  STATUS_META, STATUS_ORDER, SAME_TOPIC_MIN, formatDateBR, formatTime, formatWeekdaysLong,
  nextLevel, slotPositions, slotState, turmaStudentsLabel, suggestPlans, turmaLevels, turmaProgress,
} from '../services/turmaHelpers';

/**
 * Pasta de uma turma: cabeçalho com status e progresso, o caminho de
 * quadradinhos e o diário com as aulas já dadas.
 *
 * A pasta acompanha a turma por vários níveis: depois da chegada do nível
 * atual há o botão esmaecido "Iniciar <próximo nível>", que acrescenta o
 * caminho seguinte aqui mesmo.
 */
interface TurmaDetailProps {
  user: User;
}

type PlansByLevel = Partial<Record<CEFRLevel, LessonPlan[]>>;

const TurmaDetail: React.FC<TurmaDetailProps> = ({ user }) => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [turma, setTurma] = useState<Turma | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [plansByLevel, setPlansByLevel] = useState<PlansByLevel>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [insertAfter, setInsertAfter] = useState<number | null>(null);
  const [levelFilter, setLevelFilter] = useState<CEFRLevel | 'all'>('all');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'startNext' | null>(null);
  const [toast, setToast] = useState('');

  // Carrega a aulas de um nível (para sugestões e para atualizar títulos/imagens).
  const loadLevelPlans = (level: CEFRLevel) =>
    getPlansByLevel(level).then(plans => setPlansByLevel(prev => ({ ...prev, [level]: plans })));

  // Carrega a turma e, em seguida, as aulas de cada nível do caminho.
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setTurma(null);
    setNotFound(false);
    setPlansByLevel({});
    setSelected(null);
    setInsertAfter(null);
    setLevelFilter('all');
    getTurma(id)
      .then(t => {
        if (!alive) return;
        if (!t) { setNotFound(true); return; }
        setTurma(t);
        turmaLevels(t).forEach(l => { loadLevelPlans(l); });
      })
      .catch(e => { console.error(e); if (alive) setNotFound(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // A mensagem de confirmação some sozinha depois de alguns segundos.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  // O quadradinho guarda uma cópia do título/imagem da aula. Se a aula foi
  // editada depois, mostramos a versão atual da biblioteca.
  const displayTurma = useMemo<Turma | null>(() => {
    if (!turma) return null;
    const byId = new Map<string, LessonPlan>();
    (Object.values(plansByLevel) as LessonPlan[][]).forEach(list => list.forEach(p => byId.set(p.id, p)));
    if (byId.size === 0) return turma;
    return {
      ...turma,
      slots: turma.slots.map(s => {
        const fresh = s.plan && byId.get(s.plan.id);
        if (!fresh) return s;
        const image = fresh.illustrationImage && !fresh.illustrationImage.startsWith('data:') ? fresh.illustrationImage : s.plan!.image;
        return { ...s, plan: { ...s.plan!, title: fresh.title || s.plan!.title, image } };
      }),
    };
  }, [turma, plansByLevel]);

  const positions = useMemo(() => (turma ? slotPositions(turma) : []), [turma]);

  // Quantas aulas prontas da biblioteca combinam com cada quadradinho vazio.
  const suggestionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!turma) return counts;
    turma.slots.forEach((s, i) => {
      const level = positions[i]?.level;
      const plans = level && plansByLevel[level];
      if (!plans || slotState(s) !== 'vazia') return;
      counts[s.id] = suggestPlans(plans, level, s.grammarTopic).filter(x => x.score >= SAME_TOPIC_MIN).length;
    });
    return counts;
  }, [turma, plansByLevel, positions]);

  if (notFound) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center">
        <p className="text-5xl mb-4">📁</p>
        <h2 className="text-freedom-gray font-extrabold text-2xl tracking-tight">Turma não encontrada</h2>
        <p className="text-gray-400 font-bold text-sm mt-2">Ela pode ter sido excluída.</p>
        <Link to="/turmas" className="inline-block mt-6 text-freedom-orange font-black text-xs uppercase tracking-widest hover:underline">← Minhas turmas</Link>
      </div>
    );
  }

  if (!turma || !displayTurma) {
    return (
      <div className="flex items-center justify-center py-40">
        <div className="w-12 h-12 border-4 border-freedom-orange border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const canEdit = turma.ownerId === user.id;
  const levels = turmaLevels(turma);
  const multiLevel = levels.length > 1;
  const p = turmaProgress(turma);                     // nível atual
  const next = p.nextIndex >= 0 ? displayTurma.slots[p.nextIndex] : null;
  const upLevel = nextLevel(turma.level);
  const plannedPct = p.total ? Math.round((p.planned / p.total) * 100) : 0;
  const taughtAll = turma.slots.filter(s => s.taught).length;
  const selectedLevel = selected !== null ? positions[selected]?.level : undefined;

  const diary = displayTurma.slots
    .map((s, i) => ({ s, i }))
    .filter(x => x.s.taught)
    .sort((a, b) => (b.s.taughtAt || '').localeCompare(a.s.taughtAt || '') || b.i - a.i);

  const changeStatus = async (status: TurmaStatus) => {
    if (status === turma.status) return;
    try {
      await setTurmaStatus(turma.id, status);
      setTurma({ ...turma, status, updatedAt: Date.now() });
      setToast(`Turma marcada como ${STATUS_META[status].label.toLowerCase()}`);
    } catch (e) {
      console.error(e);
      setToast('Não foi possível mudar o status. Verifique sua conexão.');
    }
  };

  // "Iniciar A2": se ainda faltam aulas do nível atual, pede confirmação.
  const handleStartNext = () => {
    if (!upLevel) return;
    if (p.taught < p.total) setConfirm('startNext');
    else doStartNext();
  };

  const doStartNext = async () => {
    try {
      const updated = await startNextLevel(turma.id);
      setConfirm(null);
      setTurma(updated);
      setLevelFilter('all');
      loadLevelPlans(updated.level);
      setToast(`Caminho do ${updated.level} criado. Boa jornada!`);
      // Leva a tela até o primeiro quadradinho do nível novo.
      const firstNew = updated.slots.find(s => s.level === updated.level);
      if (firstNew) {
        setTimeout(() => {
          document.querySelector(`[data-slot-id="${firstNew.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 250);
      }
    } catch (e) {
      console.error(e);
      setConfirm(null);
      setToast(e instanceof Error ? e.message : 'Não foi possível iniciar o próximo nível.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 animate-fadeIn">
      <Link to="/turmas" className="inline-block text-freedom-orange font-black text-[10px] uppercase tracking-[0.2em] hover:underline mb-4">
        ← Minhas turmas
      </Link>

      {/* ── Cabeçalho (estilo Cinema) ─────────────────────────── */}
      <header className="relative bg-[#141414] rounded-[2.5rem] overflow-hidden text-white p-7 md:p-10 mb-8 shadow-2xl">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_0%_0%,rgba(247,147,30,0.28),transparent_55%)]" />
        <div className="relative grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-4">
              <span className="bg-freedom-orange text-white px-3 py-1 rounded-full text-[11px] font-black tracking-widest">{turma.level}</span>
              {multiLevel && (
                <span className="text-white/40 text-[10px] font-black uppercase tracking-widest">
                  {levels.slice(0, -1).join(' → ')} →
                </span>
              )}
              {canEdit ? (
                <div className="flex bg-white/5 border border-white/10 p-0.5 rounded-full">
                  {STATUS_ORDER.map(s => (
                    <button key={s} type="button" onClick={() => changeStatus(s)}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest transition-all ${
                        turma.status === s ? 'bg-white text-freedom-gray' : 'text-white/40 hover:text-white'
                      }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[s].dot}`} />
                      {STATUS_META[s].label}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-[9px] font-black uppercase tracking-widest">
                  <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[turma.status].dot}`} />{STATUS_META[turma.status].label}
                </span>
              )}
            </div>

            <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight leading-none">{turma.name}</h1>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-4 text-white/60 text-xs font-bold">
              <span>📅 {formatWeekdaysLong(turma.weekdays)}</span>
              <span>🕘 {formatTime(turma.time)}</span>
              <span>👥 {turmaStudentsLabel(turma)}</span>
              {turma.startDate && <span>🚩 Início {formatDateBR(turma.startDate)}</span>}
              {!canEdit && <span className="text-freedom-orange">Teacher {turma.ownerName}</span>}
            </div>
            {turma.notes && <p className="text-white/50 text-sm font-medium mt-4 max-w-2xl italic">"{turma.notes}"</p>}

            <div className="flex flex-wrap gap-2 mt-6">
              {/* Elos antigos entre pastas de níveis diferentes (versão anterior) */}
              {turma.previousTurmaId && (
                <Link to={`/turmas/${turma.previousTurmaId}`} className="bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors">
                  ← Pasta do nível anterior
                </Link>
              )}
              {turma.nextTurmaId && (
                <Link to={`/turmas/${turma.nextTurmaId}`} className="bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors">
                  Pasta do nível seguinte →
                </Link>
              )}
              {canEdit && (
                <>
                  <button type="button" onClick={() => setEditing(true)} className="bg-white/5 hover:bg-white/10 border border-white/10 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors">
                    ✎ Editar turma
                  </button>
                  {/* Pasta ligada à Gestão voltaria na sincronização seguinte, sem as
                      aulas e anotações do professor. Só a feita à mão se exclui. */}
                  {!turma.gestaoId && (
                    <button type="button" onClick={() => setConfirm('delete')} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest text-white/30 hover:text-red-400 transition-colors">
                      Excluir
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Progresso + próxima aula */}
          <div className="flex flex-col gap-4">
            <div className="bg-white/5 border border-white/10 rounded-3xl p-5">
              <p className="text-white/40 text-[9px] font-black uppercase tracking-[0.25em]">Progresso no {turma.level}</p>
              <p className="mt-2 leading-none">
                <span className="text-5xl font-extrabold tracking-tight">{p.taught}</span>
                <span className="text-white/40 text-xl font-extrabold">/{p.total}</span>
                <span className="text-white/50 text-xs font-bold ml-2">{p.taught === 1 ? 'aula dada' : 'aulas dadas'}</span>
              </p>
              <div className="h-2 bg-white/10 rounded-full mt-4 overflow-hidden flex">
                <div className="h-full bg-green-500" style={{ width: `${p.percent}%` }} />
                <div className="h-full bg-freedom-orange" style={{ width: `${plannedPct}%` }} />
              </div>
              <div className="flex gap-4 mt-2 text-[10px] font-bold text-white/50">
                <span><span className="inline-block w-2 h-2 rounded-sm bg-green-500 mr-1.5" />{p.taught} {p.taught === 1 ? 'dada' : 'dadas'}</span>
                <span><span className="inline-block w-2 h-2 rounded-sm bg-freedom-orange mr-1.5" />{p.planned} {p.planned === 1 ? 'pronta' : 'prontas'}</span>
                <span><span className="inline-block w-2 h-2 rounded-sm bg-white/20 mr-1.5" />{p.empty} {p.empty === 1 ? 'vazia' : 'vazias'}</span>
              </div>
            </div>

            {next ? (
              <button type="button" onClick={() => setSelected(p.nextIndex)}
                className="text-left bg-freedom-orange hover:bg-orange-500 rounded-3xl p-5 transition-colors shadow-lg shadow-orange-900/30 group">
                <p className="text-white/70 text-[9px] font-black uppercase tracking-[0.25em]">Próxima aula · {p.nextNumber}</p>
                <p className="text-white font-extrabold text-lg leading-tight mt-1">{next.grammarTopic}</p>
                <p className="text-white/80 text-[11px] font-bold mt-1 truncate">
                  {next.plan ? next.plan.title : 'Quadradinho vazio — clique para preparar'}
                </p>
              </button>
            ) : (
              <div className="bg-green-600 rounded-3xl p-5">
                <p className="text-white font-extrabold text-lg">🏁 {turma.level} concluído!</p>
                {upLevel && canEdit ? (
                  <button type="button" onClick={handleStartNext}
                    className="mt-3 bg-white text-green-700 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-green-50 transition-colors">
                    Iniciar {upLevel} →
                  </button>
                ) : (
                  <p className="text-white/80 text-[11px] font-bold mt-1">Todas as aulas do caminho foram dadas.</p>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── O caminho ─────────────────────────────────────────── */}
      <section className="bg-white rounded-[2.5rem] border border-gray-100 shadow-sm p-5 sm:p-8 md:p-10 mb-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-title text-lg text-freedom-gray uppercase tracking-tighter">
              {multiLevel ? 'Caminho da turma' : `Caminho do ${turma.level}`}
            </h2>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
              {canEdit
                ? 'Clique num quadradinho para preparar ou registrar a aula · use o + da estrada para inserir uma extra class'
                : 'Sequência gramatical da Freedom'}
            </p>
            {multiLevel && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {(['all', ...levels] as const).map(l => (
                  <button key={l} type="button" onClick={() => setLevelFilter(l)}
                    className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border transition-all ${
                      levelFilter === l ? 'bg-freedom-gray text-white border-freedom-gray' : 'bg-white text-gray-400 border-gray-200 hover:border-gray-400'
                    }`}>
                    {l === 'all' ? 'Todos os níveis' : l}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[10px] font-bold text-gray-500">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-green-500 bg-[#141414]" />Dada</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-green-300 bg-green-50" />Dada fora do LPG</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-freedom-orange bg-[#141414]" />Aula pronta</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-dashed border-gray-300" />Vazia</span>
            <span className="flex items-center gap-1.5"><span className="text-freedom-orange font-black">★</span>Aulas na biblioteca</span>
          </div>
        </div>

        <TurmaPath
          turma={displayTurma}
          nextIndex={p.nextIndex}
          suggestionCounts={suggestionCounts}
          canEdit={canEdit}
          levelFilter={levelFilter}
          onSelect={setSelected}
          onInsertAfter={setInsertAfter}
          onStartNextLevel={handleStartNext}
        />
      </section>

      {/* ── Diário ────────────────────────────────────────────── */}
      <section className="mb-6">
        <div className="mb-4 px-1">
          <h2 className="font-title text-lg text-freedom-gray uppercase tracking-tighter">Diário da turma</h2>
          <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Aulas já dadas, da mais recente para a mais antiga</p>
        </div>
        {diary.length === 0 ? (
          <p className="bg-white rounded-3xl border border-dashed border-gray-200 p-8 text-center text-gray-400 text-sm font-bold">
            Nenhuma aula registrada ainda. Ao marcar uma aula como dada, ela aparece aqui com a data.
          </p>
        ) : (
          <div className="bg-white rounded-3xl border border-gray-100 shadow-sm divide-y divide-gray-50">
            {diary.map(({ s, i }) => (
              <button key={s.id} type="button" onClick={() => setSelected(i)}
                className="w-full flex items-center gap-4 px-5 py-3.5 text-left hover:bg-gray-50 transition-colors first:rounded-t-3xl last:rounded-b-3xl">
                <span className="w-20 shrink-0 text-[11px] font-black text-freedom-gray">{s.taughtAt ? formatDateBR(s.taughtAt) : <span className="text-gray-300">sem data</span>}</span>
                <span className="shrink-0 min-w-[2rem] h-8 px-1.5 rounded-lg bg-green-50 text-green-700 text-xs font-black flex items-center justify-center">
                  {multiLevel ? `${positions[i].level}·${positions[i].number}` : positions[i].number}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-extrabold text-freedom-gray truncate">
                    {s.grammarTopic}
                    {s.isExtra && <span className="ml-2 text-[8px] font-black uppercase tracking-widest text-freedom-orange align-middle">Extra class</span>}
                  </span>
                  <span className="block text-[11px] font-bold text-gray-400 truncate">
                    {s.plan ? s.plan.title : 'Dada fora do LPG'}{s.note ? ` · ${s.note}` : ''}
                  </span>
                </span>
                <span className="text-gray-300 text-xs font-black">›</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* ── Janelas ───────────────────────────────────────────── */}
      <SlotSheet
        turma={displayTurma}
        slotIndex={selected}
        canEdit={canEdit}
        levelPlans={selectedLevel ? plansByLevel[selectedLevel] ?? null : null}
        onClose={() => setSelected(null)}
        onTurmaUpdated={setTurma}
        onToast={setToast}
      />

      <ExtraClassModal
        turma={turma}
        afterIndex={insertAfter}
        onClose={() => setInsertAfter(null)}
        onInserted={(updated, newIndex) => {
          setTurma(updated);
          setInsertAfter(null);
          setToast('Extra class inserida. Agora escolha como preenchê-la.');
          if (newIndex >= 0) setSelected(newIndex);
        }}
      />

      <TurmaFormModal
        open={editing}
        turma={turma}
        onClose={() => setEditing(false)}
        onSaved={async () => {
          setEditing(false);
          const fresh = await getTurma(turma.id);
          if (fresh) setTurma(fresh);
          setToast('Turma atualizada');
        }}
      />

      <ConfirmDialog
        open={confirm === 'startNext'}
        title={`Iniciar o ${upLevel}?`}
        message={<>
          Ainda faltam <b>{p.total - p.taught} {p.total - p.taught === 1 ? 'aula' : 'aulas'} do {turma.level}</b> sem registro.
          O caminho do <b>{upLevel}</b> será criado depois da chegada do {turma.level}, e a turma passa a contar como {upLevel}.
          <span className="block mt-3">As aulas do {turma.level} que faltam continuam no caminho e podem ser registradas depois.</span>
        </>}
        confirmLabel={`Iniciar ${upLevel}`}
        onClose={() => setConfirm(null)}
        onConfirm={doStartNext}
      />

      <ConfirmDialog
        open={confirm === 'delete'}
        tone="danger"
        title="Excluir esta turma?"
        message={<>A pasta <b>{turma.name}</b> e o registro das {taughtAll} aulas dadas serão apagados para sempre. As aulas continuam na Freedom Library. Se a turma só parou, prefira marcar como <b>Trancada</b> ou <b>Encerrada</b>.</>}
        confirmLabel="Excluir turma"
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          try {
            await deleteTurma(turma);
            navigate('/turmas');
          } catch (e) {
            console.error(e);
            setConfirm(null);
            setToast('Não foi possível excluir. Verifique sua conexão.');
          }
        }}
      />

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-freedom-gray text-white px-6 py-3.5 rounded-2xl shadow-2xl text-sm font-bold animate-slideDown max-w-[90vw] text-center" role="status">
          {toast}
        </div>
      )}
    </div>
  );
};

export default TurmaDetail;
