import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import { CEFRLevel, StudentCount, Turma, TurmaStatus, Weekday } from '../types';
import { GRAMMAR_CURRICULUM } from '../data/grammarCurriculum';
import { WEEKDAYS, STATUS_META, STATUS_ORDER, buildTurmaName, modalityLabel } from '../services/turmaHelpers';
import { createTurma, updateTurmaInfo } from '../services/turmasService';

/**
 * Formulário de criar / editar turma.
 *
 * O nome nasce automático ("Seg/Qua - 21h") e acompanha os dias e o
 * horário enquanto o professor não digitar outro. Se ele digitar, o nome
 * passa a ser fixo — e dá para voltar ao automático com um clique.
 */
interface TurmaFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Sem `turma` = criar. Com `turma` = editar. */
  turma?: Turma | null;
  onSaved: (turmaId: string) => void;
}

const LEVELS: { id: CEFRLevel; label: string }[] = [
  { id: 'A1', label: 'Beginner' },
  { id: 'A2', label: 'Elementary' },
  { id: 'B1', label: 'Intermediate' },
  { id: 'B2', label: 'Upper Int.' },
  { id: 'C1', label: 'Advanced' },
];
const COUNTS: StudentCount[] = [1, 2, 3, 4, 5];

const FieldLabel: React.FC<{ children: React.ReactNode; hint?: string; missing?: boolean }> = ({ children, hint, missing }) => (
  <label className="block text-freedom-gray font-black mb-2 uppercase text-[10px] tracking-widest">
    {children}
    {missing && <span className="text-red-400 ml-1 normal-case tracking-normal">← obrigatório</span>}
    {hint && <span className="block text-gray-400 font-bold normal-case tracking-normal text-[11px] mt-0.5">{hint}</span>}
  </label>
);

const TurmaFormModal: React.FC<TurmaFormModalProps> = ({ open, onClose, turma, onSaved }) => {
  const editing = !!turma;

  const [level, setLevel] = useState<CEFRLevel | null>(null);
  const [weekdays, setWeekdays] = useState<Weekday[]>([]);
  const [time, setTime] = useState('');
  const [studentCount, setStudentCount] = useState<StudentCount | null>(null);
  const [status, setStatus] = useState<TurmaStatus>('ativa');
  const [autoName, setAutoName] = useState(true);
  const [customName, setCustomName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [startAt, setStartAt] = useState(0);
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Sempre que a janela abre, carrega os dados da turma (edição) ou limpa (criação).
  useEffect(() => {
    if (!open) return;
    setLevel(turma?.level ?? null);
    setWeekdays(turma?.weekdays ?? []);
    setTime(turma?.time ?? '');
    setStudentCount(turma?.studentCount ?? null);
    setStatus(turma?.status ?? 'ativa');
    setAutoName(turma?.autoName ?? true);
    setCustomName(turma && !turma.autoName ? turma.name : '');
    setStartDate(turma?.startDate ?? '');
    setStartAt(0);
    setNotes(turma?.notes ?? '');
    setTried(false);
    setSaving(false);
    setError('');
  }, [open, turma]);

  const autoPreview = buildTurmaName(weekdays, time);
  const displayName = autoName ? autoPreview : (customName || autoPreview);

  const toggleDay = (d: Weekday) =>
    setWeekdays(prev => (prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]));

  const handleLevel = (l: CEFRLevel) => {
    if (editing) return;
    setLevel(l);
    setStartAt(0); // a lista de temas muda com o nível
  };

  const missing = {
    level: !level,
    weekdays: weekdays.length === 0,
    time: !time,
    studentCount: !studentCount,
    name: !autoName && !customName.trim(),
  };
  const valid = !Object.values(missing).some(Boolean);

  const handleSubmit = async () => {
    setTried(true);
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      const input = {
        name: autoName ? autoPreview : customName,
        autoName,
        weekdays,
        time,
        studentCount: studentCount!,
        status,
        startDate: startDate || undefined,
        notes,
      };
      if (editing && turma) {
        await updateTurmaInfo(turma.id, input);
        onSaved(turma.id);
      } else {
        const created = await createTurma({ ...input, level: level! }, startAt);
        onSaved(created.id);
      }
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Não foi possível salvar. Verifique sua conexão.');
      setSaving(false);
    }
  };

  const topics = level ? GRAMMAR_CURRICULUM[level] : [];

  return (
    <Modal open={open} onClose={saving ? () => {} : onClose} maxWidth="max-w-2xl" label={editing ? 'Editar turma' : 'Nova turma'}>
      {/* Cabeçalho com a "etiqueta da pasta" ao vivo */}
      <div className="bg-[#141414] text-white px-7 pt-8 pb-7 relative overflow-hidden rounded-t-[2rem]">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_15%_0%,rgba(247,147,30,0.28),transparent_60%)]" />
        <div className="relative">
          <p className="text-freedom-orange text-[10px] font-black uppercase tracking-[0.3em] mb-3">
            {editing ? 'Editar turma' : 'Nova turma'}
          </p>
          <div className="flex items-end gap-3 flex-wrap">
            <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight leading-none">{displayName}</h2>
            {level && <span className="bg-freedom-orange text-white px-3 py-1 rounded-full text-[10px] font-black tracking-widest mb-1">{level}</span>}
          </div>
          <p className="text-white/50 text-[11px] font-bold mt-3">
            {studentCount ? `${modalityLabel(studentCount)} · ${studentCount} ${studentCount === 1 ? 'aluno' : 'alunos'}` : 'Escolha o número de alunos'}
            {level && !editing && <> · caminho de {topics.length} aulas</>}
          </p>
        </div>
      </div>

      <div className="p-7 space-y-6">
        {editing && turma?.gestaoId && (
          <p className="bg-orange-50 border border-orange-200 text-orange-800 text-xs font-bold rounded-2xl px-4 py-3 leading-relaxed">
            Esta turma vem da Freedom Gestão. Dias, horário, número de alunos e status são atualizados por lá; se você mudar aqui, eles voltam na próxima sincronização. O nome e as anotações são seus.
          </p>
        )}
        {/* Nível */}
        <div>
          <FieldLabel missing={tried && missing.level} hint={editing ? 'O nível não muda por aqui. Para seguir para o próximo, use o botão "Iniciar" depois da linha de chegada no caminho da turma; o caminho deste nível continua guardado na mesma pasta.' : undefined}>
            Nível CEFR
          </FieldLabel>
          <div className="grid grid-cols-5 gap-1.5">
            {LEVELS.map(l => (
              <button
                key={l.id}
                type="button"
                onClick={() => handleLevel(l.id)}
                disabled={editing && level !== l.id}
                className={`py-2.5 rounded-xl transition-all ${
                  level === l.id
                    ? 'bg-freedom-orange text-white shadow-lg shadow-orange-200'
                    : editing
                      ? 'bg-gray-50 text-gray-300 cursor-not-allowed'
                      : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                }`}
              >
                <span className="block font-black text-sm leading-none">{l.id}</span>
                <span className="block text-[8px] font-bold uppercase tracking-wider mt-1 opacity-80">{l.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Dias + horário */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6">
          <div>
            <FieldLabel missing={tried && missing.weekdays}>Dias da semana</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map(d => {
                const on = weekdays.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => toggleDay(d.id)}
                    aria-pressed={on}
                    className={`w-12 py-2.5 rounded-xl font-black text-xs transition-all ${
                      on ? 'bg-freedom-gray text-freedom-orange shadow-md' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                    }`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <FieldLabel missing={tried && missing.time}>Horário</FieldLabel>
            <input
              type="time"
              value={time}
              onChange={e => setTime(e.target.value)}
              className="w-full md:w-36 p-2.5 border-2 border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-black text-sm text-freedom-gray"
            />
          </div>
        </div>

        {/* Alunos */}
        <div>
          <FieldLabel missing={tried && missing.studentCount} hint="Também já entra no campo Students do Quick Lesson.">
            Número de alunos
          </FieldLabel>
          <div className="grid grid-cols-5 gap-1.5">
            {COUNTS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setStudentCount(c)}
                className={`py-2.5 rounded-xl transition-all ${
                  studentCount === c ? 'bg-freedom-orange text-white shadow-lg shadow-orange-200' : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                }`}
              >
                <span className="block font-black text-sm leading-none">{c}</span>
                <span className="block text-[8px] font-bold uppercase tracking-wider mt-1 opacity-80">{modalityLabel(c)}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Nome */}
        <div>
          <FieldLabel missing={tried && missing.name} hint={autoName ? 'Automático: dias abreviados + horário. Digite para trocar.' : 'Nome personalizado.'}>
            Nome da turma
          </FieldLabel>
          <div className="flex gap-2 items-center">
            <input
              type="text"
              value={autoName ? autoPreview : customName}
              onChange={e => { setAutoName(false); setCustomName(e.target.value); }}
              placeholder="Seg/Qua - 21h"
              className={`flex-1 p-3 border-2 rounded-xl outline-none font-bold text-sm transition-all ${
                autoName ? 'border-gray-100 bg-gray-50 text-gray-500 focus:border-freedom-orange focus:bg-white' : 'border-freedom-orange text-freedom-gray'
              }`}
            />
            {!autoName && (
              <button
                type="button"
                onClick={() => { setAutoName(true); setCustomName(''); }}
                className="shrink-0 text-[10px] font-black uppercase tracking-widest text-freedom-orange hover:underline"
              >
                ↺ Automático
              </button>
            )}
          </div>
        </div>

        {/* Status + início */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <FieldLabel>Status</FieldLabel>
            <div className="flex bg-gray-100 p-1 rounded-xl">
              {STATUS_ORDER.map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={`flex-1 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                    status === s ? 'bg-white text-freedom-gray shadow-sm' : 'text-gray-400'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${STATUS_META[s].dot}`} />
                  {STATUS_META[s].label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>Início da turma <span className="text-gray-300 normal-case tracking-normal font-bold">(opcional)</span></FieldLabel>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-full p-2.5 border-2 border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-bold text-sm text-freedom-gray"
            />
          </div>
        </div>

        {/* Ponto de partida — só na criação */}
        {!editing && level && (
          <div className="bg-orange-50/60 border border-orange-100 rounded-2xl p-4">
            <FieldLabel hint="Se a turma já está no meio do nível, escolha o tema em que ela está. Os temas anteriores entram como já dados (fora do LPG), e o caminho mostra onde a turma realmente está.">
              Em que aula a turma está?
            </FieldLabel>
            <select
              value={startAt}
              onChange={e => setStartAt(parseInt(e.target.value, 10))}
              className="w-full p-3 border-2 border-gray-200 bg-white rounded-xl focus:border-freedom-orange outline-none font-bold text-sm text-freedom-gray"
            >
              {topics.map((t, i) => (
                <option key={t} value={i}>
                  {i === 0 ? `1. ${t} — começando o ${level} agora` : `${i + 1}. ${t}`}
                </option>
              ))}
            </select>
            {startAt > 0 && (
              <p className="text-[11px] font-bold text-freedom-orange mt-2">
                {startAt} {startAt === 1 ? 'aula fica marcada' : 'aulas ficam marcadas'} como já {startAt === 1 ? 'dada' : 'dadas'}.
              </p>
            )}
          </div>
        )}

        {/* Observações */}
        <div>
          <FieldLabel>Observações <span className="text-gray-300 normal-case tracking-normal font-bold">(opcional)</span></FieldLabel>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Ex.: turma focada em inglês para viagens; prefere aulas com debate."
            className="w-full p-3 border-2 border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-medium text-sm h-20 resize-none"
          />
        </div>

        {error && (
          <p className="bg-red-50 border border-red-200 text-red-600 text-xs font-bold rounded-xl px-4 py-3">{error}</p>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={saving}
          className="w-full bg-freedom-orange text-white py-4 rounded-xl font-black text-sm uppercase tracking-widest shadow-lg hover:bg-orange-500 transition-all active:scale-[0.98] disabled:opacity-60 border-b-4 border-orange-800"
        >
          {saving ? 'Salvando…' : editing ? 'Salvar alterações' : '📁 Criar pasta da turma'}
        </button>
        {tried && !valid && (
          <p className="text-center text-[11px] font-bold text-red-400 -mt-3">Preencha os campos marcados acima.</p>
        )}
      </div>
    </Modal>
  );
};

export default TurmaFormModal;
