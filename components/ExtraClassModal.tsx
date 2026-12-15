import React, { useEffect, useState } from 'react';
import Modal from './Modal';
import { CEFRLevel, Turma } from '../types';
import { GRAMMAR_CURRICULUM } from '../data/grammarCurriculum';
import { slotPositions } from '../services/turmaHelpers';
import { insertExtraClass } from '../services/turmasService';

/**
 * Janela do botão "+" da estrada: insere uma "extra class" entre duas aulas.
 *
 * Os dois casos mais comuns na escola:
 *  🔁 Reforço — a turma teve dificuldade e precisa de mais uma aula do
 *     tema anterior (a extra class repete o tema da aula de antes).
 *  🧭 Tema fora do cronograma — um tema da sequência de qualquer nível, ou
 *     um tema livre digitado pelo professor (revisão, prova, Halloween...).
 */

interface ExtraClassModalProps {
  turma: Turma;
  /** Índice (no caminho inteiro) da aula depois da qual a extra class entra. null = fechada. */
  afterIndex: number | null;
  onClose: () => void;
  onInserted: (turma: Turma, newIndex: number) => void;
}

const LEVELS: CEFRLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
const OTHER = '__other__';

const ExtraClassModal: React.FC<ExtraClassModalProps> = ({ turma, afterIndex, onClose, onInserted }) => {
  const [mode, setMode] = useState<'choose' | 'offSchedule'>('choose');
  const [topicChoice, setTopicChoice] = useState('');
  const [customTopic, setCustomTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setMode('choose');
    setTopicChoice('');
    setCustomTopic('');
    setBusy(false);
    setError('');
  }, [afterIndex]);

  const open = afterIndex !== null && !!turma.slots[afterIndex];
  if (!open) return <Modal open={false} onClose={onClose}>{null}</Modal>;

  const positions = slotPositions(turma);
  const prev = turma.slots[afterIndex!];
  const prevPos = positions[afterIndex!];
  const next = turma.slots[afterIndex! + 1];
  const nextPos = positions[afterIndex! + 1];
  const nextInSameLevel = !!next && nextPos.level === prevPos.level;

  const where = nextInSameLevel
    ? <>Entre a aula <b>{prevPos.number}</b> ({prev.grammarTopic}) e a aula <b>{nextPos.number}</b> ({next.grammarTopic}) do {prevPos.level}.</>
    : <>Depois da aula <b>{prevPos.number}</b> ({prev.grammarTopic}), antes da chegada do {prevPos.level}.</>;

  const finalTopic = topicChoice === OTHER ? customTopic.trim() : topicChoice;

  const insert = async (topic?: string) => {
    setBusy(true);
    setError('');
    try {
      const { turma: updated, slotId } = await insertExtraClass(turma.id, prev.id, topic);
      onInserted(updated, updated.slots.findIndex(s => s.id === slotId));
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Não foi possível inserir. Verifique sua conexão.');
      setBusy(false);
    }
  };

  // Ordem dos níveis no dropdown: o nível da aula primeiro, depois os outros.
  const levelOrder = [prevPos.level, ...LEVELS.filter(l => l !== prevPos.level)];

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} maxWidth="max-w-xl" label="Inserir extra class">
      <div className="bg-[#141414] text-white px-7 pt-8 pb-6 rounded-t-[2rem] relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_10%_0%,rgba(247,147,30,0.25),transparent_60%)]" />
        <div className="relative pr-10">
          <p className="text-freedom-orange text-[10px] font-black uppercase tracking-[0.3em]">{turma.name} · {prevPos.level}</p>
          <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-2">+ Extra class</h2>
          <p className="text-white/60 text-xs font-bold mt-2 leading-relaxed">{where}</p>
        </div>
      </div>

      <div className="p-6 md:p-7 space-y-3">
        {error && <p className="bg-red-50 border border-red-200 text-red-600 text-xs font-bold rounded-xl px-4 py-3">{error}</p>}

        {/* 🔁 Reforço do tema anterior */}
        <button
          type="button"
          disabled={busy}
          onClick={() => insert()}
          className="group w-full text-left p-5 rounded-2xl border-2 border-freedom-orange bg-orange-50/70 hover:bg-orange-50 transition-all hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60"
        >
          <span className="flex items-start gap-4">
            <span className="text-2xl">🔁</span>
            <span>
              <span className="block font-black text-sm text-freedom-gray group-hover:text-freedom-orange transition-colors">
                Reforço de {prev.grammarTopic}
              </span>
              <span className="block text-[11px] text-gray-500 font-semibold leading-snug mt-1">
                A turma teve dificuldade e precisa de mais uma aula sobre o mesmo tema.
              </span>
            </span>
          </span>
        </button>

        {/* 🧭 Tema fora do cronograma */}
        <div className={`rounded-2xl border-2 transition-all ${mode === 'offSchedule' ? 'border-freedom-gray bg-white' : 'border-gray-100 bg-gray-50 hover:border-freedom-orange hover:bg-white'}`}>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode(m => (m === 'offSchedule' ? 'choose' : 'offSchedule'))}
            className="group w-full text-left p-5"
          >
            <span className="flex items-start gap-4">
              <span className="text-2xl">🧭</span>
              <span>
                <span className="block font-black text-sm text-freedom-gray group-hover:text-freedom-orange transition-colors">Tema fora do cronograma</span>
                <span className="block text-[11px] text-gray-500 font-semibold leading-snug mt-1">
                  Um tema de qualquer nível da sequência, ou um tema livre (revisão, prova, data comemorativa…).
                </span>
              </span>
            </span>
          </button>

          {mode === 'offSchedule' && (
            <div className="px-5 pb-5 space-y-3 animate-fadeIn">
              <select
                value={topicChoice}
                onChange={e => setTopicChoice(e.target.value)}
                className="w-full p-3 border-2 border-gray-200 bg-white rounded-xl focus:border-freedom-orange outline-none font-bold text-sm text-freedom-gray"
              >
                <option value="">Escolha o tema…</option>
                <option value={OTHER}>✍️ Outro tema (digitar)</option>
                {levelOrder.map(l => (
                  <optgroup key={l} label={`Sequência ${l}`}>
                    {GRAMMAR_CURRICULUM[l].map((t, i) => (
                      <option key={`${l}-${t}`} value={t}>{i + 1}. {t}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {topicChoice === OTHER && (
                <input
                  autoFocus
                  value={customTopic}
                  onChange={e => setCustomTopic(e.target.value)}
                  placeholder="Ex.: Review for the test, Question tags, Halloween…"
                  className="w-full p-3 border-2 border-gray-200 rounded-xl focus:border-freedom-orange outline-none font-medium text-sm"
                />
              )}
              <button
                type="button"
                disabled={busy || !finalTopic}
                onClick={() => insert(finalTopic)}
                className="w-full bg-freedom-gray hover:bg-freedom-orange text-white py-3 rounded-xl font-black text-[11px] uppercase tracking-widest transition-colors disabled:opacity-40"
              >
                {busy ? 'Inserindo…' : 'Inserir extra class'}
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] text-gray-400 font-bold text-center pt-1">
          Depois de inserida, você escolhe como preencher: Quick Lesson, Freedom Library ou sugestões.
        </p>
      </div>
    </Modal>
  );
};

export default ExtraClassModal;
