import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import FredGuide from '../components/FredGuide';
import TurmaFormModal from '../components/TurmaFormModal';
import { Turma, TurmaStatus, User } from '../types';
import { listAllTurmas, listMyTurmas } from '../services/turmasService';
import {
  STATUS_META, STATUS_ORDER, formatWeekdaysLong, formatTime, slotLevel, slotState, studentsLabel, turmaLevels, turmaProgress,
} from '../services/turmaHelpers';

/**
 * Aba "Minhas Turmas": uma pasta por turma.
 * Cada pasta mostra um mini-mapa do caminho (um pontinho por aula) para o
 * professor ver de longe em que ponto cada turma está.
 */
interface TurmasProps {
  user: User;
}

type Filter = TurmaStatus | 'todas';

const Turmas: React.FC<TurmasProps> = ({ user }) => {
  const navigate = useNavigate();
  const isAdmin = user.role === 'admin';
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [turmas, setTurmas] = useState<Turma[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('ativa');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    setTurmas(null);
    setError('');
    const load = scope === 'all' && isAdmin ? listAllTurmas() : listMyTurmas(user.id!);
    load
      .then(list => { if (alive) setTurmas(list); })
      .catch(e => { console.error(e); if (alive) { setTurmas([]); setError('Não foi possível carregar as turmas. Verifique sua conexão e recarregue a página.'); } });
    return () => { alive = false; };
  }, [scope, user.id, isAdmin]);

  const counts = STATUS_ORDER.reduce((acc, s) => ({ ...acc, [s]: (turmas || []).filter(t => t.status === s).length }), {} as Record<TurmaStatus, number>);
  const visible = (turmas || []).filter(t => filter === 'todas' || t.status === filter);
  const hasAny = (turmas || []).length > 0;

  // Na primeira visita sem turmas ativas, mas com outras, mostra todas.
  useEffect(() => {
    if (turmas && filter === 'ativa' && counts.ativa === 0 && turmas.length > 0) setFilter('todas');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turmas]);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 animate-fadeIn">
      <FredGuide message="Cada pasta é uma turma, e dentro dela está o caminho da turma, nível a nível, na sequência gramatical da Freedom. Preencha os quadradinhos com aulas, use o + da estrada para extra classes e marque as aulas que já deu: no fim do ano você vê tudo o que cada turma estudou." />

      {/* ── Cabeçalho ─────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6 mb-8">
        <div>
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-freedom-gray leading-none">
            Minhas <span className="text-freedom-orange">Turmas</span>
          </h1>
          <p className="text-gray-400 font-bold text-[10px] uppercase tracking-widest mt-3">
            O caminho de cada turma, nível a nível
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {isAdmin && (
            <div className="flex bg-gray-100 p-1 rounded-2xl border border-gray-200">
              {(['mine', 'all'] as const).map(s => (
                <button key={s} type="button" onClick={() => setScope(s)}
                  className={`px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${scope === s ? 'bg-white text-freedom-orange shadow-md' : 'text-gray-400 hover:text-gray-600'}`}>
                  {s === 'mine' ? 'Minhas' : 'Todos os teachers'}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setCreating(true)}
            className="bg-freedom-orange text-white px-7 py-3 rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg hover:scale-105 transition-all active:scale-95 border-b-4 border-orange-800">
            + Nova turma
          </button>
        </div>
      </div>

      {/* ── Filtro por status ─────────────────────────────────── */}
      {hasAny && (
        <div className="flex flex-wrap gap-2 mb-8">
          {[...STATUS_ORDER, 'todas' as const].map(f => {
            const active = filter === f;
            const n = f === 'todas' ? (turmas || []).length : counts[f];
            return (
              <button key={f} type="button" onClick={() => setFilter(f)}
                className={`flex items-center gap-2 px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest border transition-all ${
                  active ? 'bg-freedom-gray text-white border-freedom-gray shadow-md' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-400'
                }`}>
                {f !== 'todas' && <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[f].dot}`} />}
                {f === 'todas' ? 'Todas' : `${STATUS_META[f].label}s`}
                <span className={active ? 'text-freedom-orange' : 'text-gray-300'}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      {error && <p className="bg-red-50 border border-red-200 text-red-600 text-sm font-bold rounded-2xl px-5 py-4 mb-6">{error}</p>}

      {/* ── Pastas ────────────────────────────────────────────── */}
      {turmas === null ? (
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-freedom-orange border-t-transparent rounded-full animate-spin" />
        </div>
      ) : !hasAny ? (
        <EmptyState onCreate={() => setCreating(true)} />
      ) : visible.length === 0 ? (
        <p className="text-center text-gray-400 font-bold text-sm uppercase tracking-widest py-16">
          Nenhuma turma {filter !== 'todas' ? STATUS_META[filter].label.toLowerCase() : ''} por aqui.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-10 pt-3">
          {visible.map(t => (
            <FolderCard key={t.id} turma={t} showOwner={scope === 'all'} />
          ))}
          <button type="button" onClick={() => setCreating(true)}
            className="group min-h-[240px] rounded-3xl border-2 border-dashed border-gray-200 hover:border-freedom-orange flex flex-col items-center justify-center text-gray-300 hover:text-freedom-orange transition-colors">
            <span className="text-4xl font-light">+</span>
            <span className="text-[10px] font-black uppercase tracking-widest mt-2">Nova turma</span>
          </button>
        </div>
      )}

      <TurmaFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={id => { setCreating(false); navigate(`/turmas/${id}`); }}
      />
    </div>
  );
};

// ── Uma pasta ─────────────────────────────────────────────────
const FolderCard: React.FC<{ turma: Turma; showOwner: boolean }> = ({ turma, showOwner }) => {
  const p = turmaProgress(turma);                       // nível atual
  const meta = STATUS_META[turma.status];
  const pastLevels = turmaLevels(turma).slice(0, -1);   // níveis que a turma já percorreu nesta pasta
  const next = p.nextIndex >= 0 ? turma.slots[p.nextIndex] : null;
  const muted = turma.status !== 'ativa';

  return (
    <Link to={`/turmas/${turma.id}`} className="group relative block">
      {/* Aba da pasta */}
      <div className={`absolute -top-3 left-0 h-6 w-[42%] rounded-t-2xl ${meta.tab} transition-colors`} />
      <div className={`relative bg-white rounded-3xl rounded-tl-none border border-gray-100 shadow-sm group-hover:shadow-2xl group-hover:-translate-y-1 transition-all p-6 flex flex-col min-h-[240px] ${muted ? 'opacity-80 group-hover:opacity-100' : ''}`}>
        <div className="flex items-center justify-between mb-4">
          <span className="flex items-center gap-2">
            <span className="bg-freedom-gray text-freedom-orange px-3 py-1 rounded-full text-[11px] font-black tracking-widest">{turma.level}</span>
            {pastLevels.length > 0 && (
              <span className="text-gray-400 text-[9px] font-black uppercase tracking-widest" title="Níveis anteriores desta turma">{pastLevels.join(' → ')} →</span>
            )}
          </span>
          <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest ${meta.pill}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
        </div>

        <h3 className="text-2xl font-extrabold tracking-tight text-freedom-gray leading-tight group-hover:text-freedom-orange transition-colors">{turma.name}</h3>
        <p className="text-gray-400 text-[11px] font-bold mt-1">
          {formatWeekdaysLong(turma.weekdays)} · {formatTime(turma.time)} · {studentsLabel(turma.studentCount)}
        </p>
        {showOwner && <p className="text-freedom-orange text-[10px] font-black uppercase tracking-widest mt-1">Teacher {turma.ownerName?.split(' ')[0]}</p>}

        {/* Mini-mapa do caminho do nível atual */}
        <div className="flex flex-wrap gap-[3px] mt-5" aria-hidden>
          {turma.slots.map((s, i) => {
            if (slotLevel(turma, s) !== turma.level) return null;
            const st = slotState(s);
            return (
              <span key={s.id}
                className={`w-2.5 h-2.5 rounded-[3px] ${
                  st === 'dada' ? 'bg-green-500' : st === 'planejada' ? 'bg-freedom-orange' : 'bg-gray-200'
                } ${i === p.nextIndex ? 'ring-2 ring-offset-1 ring-freedom-orange' : ''}`} />
            );
          })}
        </div>

        <div className="mt-auto pt-5">
          <div className="flex items-baseline justify-between text-[10px] font-black uppercase tracking-widest">
            <span className="text-freedom-gray">{p.taught}/{p.total} aulas do {turma.level} dadas</span>
            {p.planned > 0 && <span className="text-freedom-orange">{p.planned} {p.planned === 1 ? 'pronta' : 'prontas'}</span>}
          </div>
          <div className="h-1.5 bg-gray-100 rounded-full mt-2 overflow-hidden">
            <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${p.percent}%` }} />
          </div>
          <p className="text-[11px] font-bold text-gray-500 mt-3 truncate">
            {next
              ? <>Próxima: <span className="text-freedom-gray">{p.nextNumber}. {next.grammarTopic}</span></>
              : <span className="text-green-600">🏁 {turma.level} concluído</span>}
          </p>
        </div>
      </div>
    </Link>
  );
};

const EmptyState: React.FC<{ onCreate: () => void }> = ({ onCreate }) => (
  <div className="relative bg-[#141414] rounded-[2.5rem] overflow-hidden px-8 py-16 text-center">
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(247,147,30,0.25),transparent_60%)]" />
    <div className="relative">
      <div className="mx-auto w-28 relative mb-8">
        <div className="absolute -top-3 left-0 h-6 w-12 rounded-t-xl bg-freedom-orange" />
        <div className="h-20 rounded-2xl rounded-tl-none bg-freedom-orange/90 shadow-2xl flex items-center justify-center text-3xl">📁</div>
      </div>
      <h2 className="text-white text-2xl md:text-3xl font-extrabold tracking-tight">Crie a pasta da sua primeira turma</h2>
      <p className="text-white/50 text-sm font-medium max-w-lg mx-auto mt-3">
        Informe nível, dias e horário. A plataforma monta o caminho do nível na sequência gramatical da escola, e cada quadradinho vira uma aula.
      </p>
      <button type="button" onClick={onCreate}
        className="mt-8 bg-freedom-orange text-white px-8 py-4 rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg hover:scale-105 transition-transform">
        + Nova turma
      </button>
    </div>
  </div>
);

export default Turmas;
