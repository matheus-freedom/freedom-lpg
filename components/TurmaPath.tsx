import React, { useLayoutEffect, useRef, useState } from 'react';
import { CEFRLevel, Turma, TurmaSlot } from '../types';
import { SlotPosition, nextLevel, slotPositions, slotState, turmaLevels } from '../services/turmaHelpers';

/**
 * O "caminho" da turma: os quadradinhos em forma de trilha de jogo de
 * tabuleiro. A trilha anda da esquerda para a direita, faz a curva, volta
 * da direita para a esquerda, e assim por diante (zigue-zague, ou
 * "serpentina").
 *
 * Itens da trilha, em ordem:
 *   aulas do A1 → 🏁 chegada do A1 → aulas do A2 → 🏁 chegada do A2 → … →
 *   botão esmaecido "Iniciar <próximo nível>"
 *
 * Como o desenho funciona:
 *  - Medimos a largura disponível e decidimos quantos itens cabem por
 *    linha (2 no celular, até 6 no computador).
 *  - Cada linha é uma grade. Nas linhas ímpares invertemos a coluna de
 *    cada item, e é isso que faz a trilha "voltar".
 *  - A estrada é desenhada por trás dos itens: um trecho reto entre
 *    vizinhos da mesma linha e uma curva em "U" na ponta de cada linha.
 *    Trechos já percorridos (as duas pontas dadas) ficam verdes.
 *  - No meio de cada trecho que sai de uma aula há um botão "+": ele insere
 *    uma "extra class" logo depois daquela aula.
 */

interface TurmaPathProps {
  turma: Turma;
  nextIndex: number;
  /** Quantas aulas prontas da biblioteca combinam com cada quadradinho vazio. */
  suggestionCounts?: Record<string, number>;
  canEdit: boolean;
  /** Mostrar todos os níveis ou só um. */
  levelFilter: CEFRLevel | 'all';
  onSelect: (index: number) => void;
  /** Botão "+" da estrada: inserir extra class depois do quadradinho `index`. */
  onInsertAfter: (index: number) => void;
  /** Botão "Iniciar <próximo nível>". */
  onStartNextLevel: () => void;
}

type SlotItem = { kind: 'slot'; index: number; pos: SlotPosition };
type Item =
  | SlotItem
  | { kind: 'flag'; level: CEFRLevel; done: boolean }
  | { kind: 'start'; level: CEFRLevel };

const MIN_CELL = 168;   // largura mínima de cada "casa" da trilha, em px
const ROW_GAP = 34;     // espaço vertical entre as linhas
const ROAD = 8;         // espessura da estrada
const GHOST_ROAD = 'repeating-linear-gradient(90deg, #d1d5db 0 10px, transparent 10px 18px)';

const TurmaPath: React.FC<TurmaPathProps> = ({
  turma, nextIndex, suggestionCounts = {}, canEdit, levelFilter, onSelect, onInsertAfter, onStartNextLevel,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(5);

  // Recalcula as colunas quando a largura muda (girar o celular, redimensionar a janela).
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setCols(Math.max(2, Math.min(6, Math.floor(el.clientWidth / MIN_CELL))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Monta a lista de itens da trilha ──
  const positions = slotPositions(turma);
  const levels = turmaLevels(turma);
  const multiLevel = levels.length > 1;
  const shown = levelFilter === 'all' ? levels : levels.filter(l => l === levelFilter);
  const items: Item[] = [];
  shown.forEach(level => {
    const inLevel: TurmaSlot[] = [];
    turma.slots.forEach((s, i) => {
      if (positions[i].level !== level) return;
      items.push({ kind: 'slot', index: i, pos: positions[i] });
      inLevel.push(s);
    });
    items.push({ kind: 'flag', level, done: inLevel.length > 0 && inLevel.every(s => s.taught) });
  });
  const lastLevel = levels[levels.length - 1];
  const upLevel = nextLevel(lastLevel);
  if (canEdit && upLevel && shown.includes(lastLevel)) items.push({ kind: 'start', level: upLevel });

  const total = items.length;
  const rows: number[][] = [];
  for (let start = 0; start < total; start += cols) {
    rows.push(Array.from({ length: Math.min(cols, total - start) }, (_, k) => start + k));
  }

  const colOf = (k: number) => {
    const r = Math.floor(k / cols);
    const c = k % cols;
    return r % 2 === 0 ? c : cols - 1 - c;
  };
  const isDone = (it: Item) => (it.kind === 'slot' ? !!turma.slots[it.index].taught : it.kind === 'flag' ? it.done : false);

  /** Como desenhar o trecho de estrada entre o item k e o k+1. */
  const link = (k: number) => {
    const a = items[k];
    const b = items[k + 1];
    return {
      done: isDone(a) && isDone(b),
      ghost: b.kind === 'start',
      // "+" só nos trechos que saem de uma aula (aula → aula, ou aula → chegada)
      insertAfter: canEdit && a.kind === 'slot' && b.kind !== 'start' ? a : null,
    };
  };
  const pct = (n: number) => `${(n / cols) * 100}%`;
  const plusLabel = (s: SlotItem) => `Inserir extra class depois da aula ${s.pos.number} do ${s.pos.level}`;

  return (
    <div ref={wrapRef} className="w-full select-none">
      {rows.map((row, r) => {
        const last = row[row.length - 1];
        const hasNextRow = last + 1 < total;
        const turnCol = colOf(last);
        const turnRight = r % 2 === 0;
        const turn = hasNextRow ? link(last) : null;
        return (
          <div
            key={r}
            className="relative grid"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, marginTop: r === 0 ? 0 : ROW_GAP }}
          >
            {/* Estrada: trechos retos dentro da linha (+ botão "+") */}
            {row.slice(0, -1).map(k => {
              const a = colOf(k);
              const b = colOf(k + 1);
              const l = link(k);
              return (
                <React.Fragment key={`seg-${k}`}>
                  <div
                    aria-hidden
                    className={`absolute rounded-full ${l.ghost ? '' : l.done ? 'bg-green-400' : 'bg-gray-200'}`}
                    style={{
                      left: pct(Math.min(a, b) + 0.5), width: pct(1), top: '50%', height: ROAD, transform: 'translateY(-50%)',
                      backgroundImage: l.ghost ? GHOST_ROAD : undefined,
                    }}
                  />
                  {l.insertAfter && (
                    <PlusButton
                      done={l.done}
                      label={plusLabel(l.insertAfter)}
                      style={{ left: pct(Math.min(a, b) + 1), top: '50%' }}
                      onClick={() => onInsertAfter(l.insertAfter!.index)}
                    />
                  )}
                </React.Fragment>
              );
            })}

            {/* Estrada: curva em "U" para a próxima linha (+ botão "+" no meio da curva) */}
            {turn && (
              <>
                <div
                  aria-hidden
                  className={`absolute ${turn.done ? 'border-green-400' : turn.ghost ? 'border-gray-300' : 'border-gray-200'}`}
                  style={{
                    top: `calc(50% - ${ROAD / 2}px)`,
                    height: `calc(100% + ${ROW_GAP}px + ${ROAD}px)`,
                    left: turnRight ? pct(turnCol + 0.5) : pct(turnCol),
                    width: pct(0.5),
                    borderStyle: turn.ghost ? 'dashed' : 'solid',
                    borderTopWidth: ROAD,
                    borderBottomWidth: ROAD,
                    borderLeftWidth: turnRight ? 0 : ROAD,
                    borderRightWidth: turnRight ? ROAD : 0,
                    borderRadius: turnRight ? '0 999px 999px 0' : '999px 0 0 999px',
                  }}
                />
                {turn.insertAfter && (
                  <PlusButton
                    done={turn.done}
                    label={plusLabel(turn.insertAfter)}
                    style={{
                      left: turnRight ? `calc(${pct(turnCol + 1)} - ${ROAD / 2}px)` : `calc(${pct(turnCol)} + ${ROAD / 2}px)`,
                      top: `calc(100% + ${ROW_GAP / 2}px)`,
                    }}
                    onClick={() => onInsertAfter(turn.insertAfter!.index)}
                  />
                )}
              </>
            )}

            {row.map(k => {
              const it = items[k];
              return (
                <div key={k} className="relative z-10 flex items-center justify-center px-2.5 sm:px-3.5" style={{ gridColumnStart: colOf(k) + 1, gridRowStart: 1 }}>
                  {it.kind === 'slot' && (
                    <PathSquare
                      slot={turma.slots[it.index]}
                      pos={it.pos}
                      showLevelStart={multiLevel && it.pos.isLevelStart}
                      isNext={it.index === nextIndex}
                      suggestions={suggestionCounts[turma.slots[it.index].id] || 0}
                      onClick={() => onSelect(it.index)}
                    />
                  )}
                  {it.kind === 'flag' && <FinishFlag level={it.level} done={it.done} />}
                  {it.kind === 'start' && <StartNextLevel level={it.level} onClick={onStartNextLevel} />}
                </div>
              );
            })}
          </div>
        );
      })}
      <style>{`
        @keyframes lpgNextPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(247,147,30,.55) } 50% { box-shadow: 0 0 0 10px rgba(247,147,30,0) } }
        .lpg-next-pulse { animation: lpgNextPulse 2s ease-in-out infinite }
      `}</style>
    </div>
  );
};

// ── Botão "+" da estrada ───────────────────────────────────────
const PlusButton: React.FC<{ done: boolean; label: string; style: React.CSSProperties; onClick: () => void }> = ({ done, label, style, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title="Inserir extra class aqui"
    className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-white border-2 flex items-center justify-center text-sm font-black leading-none shadow-sm transition-all hover:scale-125 hover:bg-freedom-orange hover:border-freedom-orange hover:text-white focus:outline-none focus-visible:ring-4 focus-visible:ring-orange-300 ${
      done ? 'border-green-300 text-green-500' : 'border-gray-300 text-gray-400'
    }`}
    style={style}
  >
    +
  </button>
);

// ── Um quadradinho ─────────────────────────────────────────────
const PathSquare: React.FC<{
  slot: TurmaSlot;
  pos: SlotPosition;
  showLevelStart: boolean;
  isNext: boolean;
  suggestions: number;
  onClick: () => void;
}> = ({ slot, pos, showLevelStart, isNext, suggestions, onClick }) => {
  const state = slotState(slot);
  const image = slot.plan?.image;
  const dark = state !== 'vazia' && !!slot.plan;       // quadradinho com aula = fundo escuro
  const outside = state === 'dada' && !slot.plan;       // dada fora do LPG

  const frame =
    state === 'dada'
      ? outside ? 'border-green-300 bg-green-50' : 'border-green-500 bg-[#141414]'
      : state === 'planejada'
        ? 'border-freedom-orange bg-[#141414]'
        : 'border-dashed border-gray-300 bg-white hover:border-freedom-orange hover:bg-orange-50/40';

  const label =
    state === 'dada' ? (outside ? 'dada fora do LPG' : 'dada')
      : state === 'planejada' ? 'aula pronta' : 'vazia';

  const chip = isNext
    ? { text: showLevelStart ? `Próxima · ${pos.level}` : 'Próxima', cls: 'bg-freedom-orange text-white' }
    : showLevelStart
      ? { text: `Início do ${pos.level}`, cls: 'bg-freedom-gray text-freedom-orange' }
      : null;

  return (
    <div className="relative w-full max-w-[150px]">
      {chip && (
        <span className={`absolute -top-3 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap text-[8px] font-black uppercase tracking-[0.2em] px-2.5 py-1 rounded-full shadow-md ${chip.cls}`}>
          {chip.text}
        </span>
      )}
      <button
        type="button"
        onClick={onClick}
        data-slot-id={slot.id}
        aria-label={`Aula ${pos.number} do ${pos.level}: ${slot.grammarTopic} — ${label}`}
        className={`group relative w-full aspect-square rounded-2xl border-2 overflow-hidden text-left transition-all duration-200 hover:-translate-y-1 hover:shadow-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-orange-300 ${frame} ${isNext ? 'lpg-next-pulse' : 'shadow-sm'}`}
      >
        {/* Imagem da aula como fundo */}
        {dark && image && (
          <>
            <img src={image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
            <div className={`absolute inset-0 ${state === 'dada' ? 'bg-black/65' : 'bg-gradient-to-t from-black/85 via-black/55 to-black/30'}`} />
          </>
        )}

        <div className="relative h-full flex flex-col p-2.5 sm:p-3">
          {/* Linha de cima: número + selo */}
          <div className="flex items-start justify-between gap-1">
            <span className={`font-black text-lg leading-none ${dark ? 'text-white' : outside ? 'text-green-700' : 'text-gray-300 group-hover:text-freedom-orange'}`}>
              {pos.number}
            </span>
            {state === 'dada' && (
              <span className="w-5 h-5 rounded-full bg-green-500 text-white text-[10px] font-black flex items-center justify-center shadow">✓</span>
            )}
            {state === 'planejada' && (
              <span className="bg-freedom-orange text-white text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-full">Pronta</span>
            )}
            {state === 'vazia' && suggestions > 0 && (
              <span className="bg-orange-50 text-freedom-orange border border-orange-200 text-[8px] font-black px-1.5 py-0.5 rounded-full" title={`${suggestions} aula(s) da biblioteca com este tema`}>
                ★ {suggestions}
              </span>
            )}
          </div>

          {slot.isExtra && (
            <span className={`mt-1 self-start text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${dark ? 'bg-white/15 text-white/80' : 'bg-orange-50 text-freedom-orange'}`}>
              Extra class
            </span>
          )}

          {/* Vazio: sinal de + no meio */}
          {state === 'vazia' && (
            <span className="flex-1 flex items-center justify-center text-2xl font-light text-gray-200 group-hover:text-freedom-orange transition-colors">+</span>
          )}
          {state !== 'vazia' && <span className="flex-1" />}

          {/* Tema gramatical (e o título da aula, quando houver) */}
          <p className={`text-[10.5px] sm:text-[11px] font-extrabold leading-tight line-clamp-3 ${dark ? 'text-white' : outside ? 'text-green-800' : 'text-gray-500 group-hover:text-freedom-gray'}`}>
            {slot.grammarTopic}
          </p>
          {dark && slot.plan && (
            <p className="text-[9px] font-semibold text-white/60 leading-tight line-clamp-1 mt-0.5">{slot.plan.title}</p>
          )}
          {outside && (
            <p className="text-[8px] font-black uppercase tracking-wider text-green-600 mt-0.5">fora do LPG</p>
          )}
        </div>
      </button>
    </div>
  );
};

// ── Bandeira de chegada de um nível ────────────────────────────
const FinishFlag: React.FC<{ level: CEFRLevel; done: boolean }> = ({ level, done }) => (
  <div className="w-full max-w-[150px] aspect-square flex items-center justify-center">
    <div className={`w-[78%] aspect-square rounded-full flex flex-col items-center justify-center text-center shadow-xl ring-4 ${
      done ? 'bg-freedom-orange ring-orange-200 text-white' : 'bg-[#141414] ring-gray-100 text-white'
    }`}>
      <span className="text-2xl sm:text-3xl leading-none">🏁</span>
      <span className="text-[9px] font-black uppercase tracking-widest mt-1.5">{done ? `${level} concluído!` : `Fim do ${level}`}</span>
    </div>
  </div>
);

// ── Botão esmaecido "Iniciar <próximo nível>" ──────────────────
const StartNextLevel: React.FC<{ level: CEFRLevel; onClick: () => void }> = ({ level, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={`Iniciar ${level}`}
    title={`Gerar o caminho do ${level} nesta turma`}
    className="group w-full max-w-[150px] aspect-square flex items-center justify-center focus:outline-none"
  >
    <div className="w-[78%] aspect-square rounded-full border-2 border-dashed border-gray-300 bg-white flex flex-col items-center justify-center text-gray-400 opacity-50 transition-all duration-200 group-hover:opacity-100 group-hover:border-freedom-orange group-hover:text-freedom-orange group-hover:scale-105 group-focus-visible:opacity-100">
      <span className="text-2xl font-light leading-none">+</span>
      <span className="text-[10px] font-black uppercase tracking-widest mt-1">Iniciar {level}</span>
    </div>
  </button>
);

export default TurmaPath;
