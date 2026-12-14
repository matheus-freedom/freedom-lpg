import React, { useLayoutEffect, useRef, useState } from 'react';
import { CEFRLevel, TurmaSlot } from '../types';
import { slotState } from '../services/turmaHelpers';

/**
 * O "caminho" da turma: os quadradinhos em forma de trilha de jogo de
 * tabuleiro. A trilha anda da esquerda para a direita, faz a curva, volta
 * da direita para a esquerda, e assim por diante (zigue-zague, ou
 * "serpentina"), terminando na bandeira de fim do nível.
 *
 * Como o desenho funciona:
 *  - Medimos a largura disponível e decidimos quantos quadradinhos cabem
 *    por linha (2 no celular, até 6 no computador).
 *  - Cada linha é uma grade. Nas linhas ímpares invertemos a coluna de
 *    cada item, e é isso que faz a trilha "voltar".
 *  - A estrada é desenhada por trás dos quadradinhos: um trecho reto entre
 *    vizinhos da mesma linha e uma curva em "U" na ponta de cada linha.
 *    Trechos já percorridos (as duas pontas dadas) ficam verdes.
 */

interface TurmaPathProps {
  slots: TurmaSlot[];
  level: CEFRLevel;
  nextIndex: number;
  /** Quantas aulas prontas da biblioteca combinam com cada quadradinho vazio. */
  suggestionCounts?: Record<string, number>;
  onSelect: (index: number) => void;
}

const MIN_CELL = 168;   // largura mínima de cada "casa" da trilha, em px
const ROW_GAP = 34;     // espaço vertical entre as linhas
const ROAD = 8;         // espessura da estrada

const TurmaPath: React.FC<TurmaPathProps> = ({ slots, level, nextIndex, suggestionCounts = {}, onSelect }) => {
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

  // A bandeira de chegada entra como o último "item" da trilha.
  const total = slots.length + 1;
  const allDone = slots.length > 0 && slots.every(s => s.taught);
  const rows: number[][] = [];
  for (let start = 0; start < total; start += cols) {
    rows.push(Array.from({ length: Math.min(cols, total - start) }, (_, k) => start + k));
  }

  const colOf = (i: number) => {
    const r = Math.floor(i / cols);
    const k = i % cols;
    return r % 2 === 0 ? k : cols - 1 - k;
  };
  const isDone = (i: number) => (i < slots.length ? !!slots[i].taught : allDone);
  const segmentDone = (i: number) => isDone(i) && isDone(i + 1);
  const pct = (n: number) => `${(n / cols) * 100}%`;

  return (
    <div ref={wrapRef} className="w-full select-none">
      {rows.map((row, r) => {
        const last = row[row.length - 1];
        const hasNextRow = last + 1 < total;
        const turnCol = colOf(last);
        const turnRight = r % 2 === 0;
        return (
          <div
            key={r}
            className="relative grid"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, marginTop: r === 0 ? 0 : ROW_GAP }}
          >
            {/* Estrada: trechos retos dentro da linha */}
            {row.slice(0, -1).map(i => {
              const a = colOf(i);
              const b = colOf(i + 1);
              return (
                <div
                  key={`seg-${i}`}
                  aria-hidden
                  className={`absolute rounded-full ${segmentDone(i) ? 'bg-green-400' : 'bg-gray-200'}`}
                  style={{ left: pct(Math.min(a, b) + 0.5), width: pct(1), top: '50%', height: ROAD, transform: 'translateY(-50%)' }}
                />
              );
            })}

            {/* Estrada: curva em "U" para a próxima linha */}
            {hasNextRow && (
              <div
                aria-hidden
                className={`absolute ${segmentDone(last) ? 'border-green-400' : 'border-gray-200'}`}
                style={{
                  top: `calc(50% - ${ROAD / 2}px)`,
                  height: `calc(100% + ${ROW_GAP}px + ${ROAD}px)`,
                  left: turnRight ? pct(turnCol + 0.5) : pct(turnCol),
                  width: pct(0.5),
                  borderTopWidth: ROAD,
                  borderBottomWidth: ROAD,
                  borderLeftWidth: turnRight ? 0 : ROAD,
                  borderRightWidth: turnRight ? ROAD : 0,
                  borderRadius: turnRight ? '0 999px 999px 0' : '999px 0 0 999px',
                }}
              />
            )}

            {row.map(i => (
              <div key={i} className="relative z-10 flex items-center justify-center px-2.5 sm:px-3.5" style={{ gridColumnStart: colOf(i) + 1, gridRowStart: 1 }}>
                {i < slots.length ? (
                  <PathSquare
                    slot={slots[i]}
                    number={i + 1}
                    isNext={i === nextIndex}
                    suggestions={suggestionCounts[slots[i].id] || 0}
                    onClick={() => onSelect(i)}
                  />
                ) : (
                  <FinishFlag level={level} done={allDone} />
                )}
              </div>
            ))}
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

// ── Um quadradinho ─────────────────────────────────────────────
const PathSquare: React.FC<{
  slot: TurmaSlot;
  number: number;
  isNext: boolean;
  suggestions: number;
  onClick: () => void;
}> = ({ slot, number, isNext, suggestions, onClick }) => {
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

  return (
    <div className="relative w-full max-w-[150px]">
      {isNext && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap bg-freedom-orange text-white text-[8px] font-black uppercase tracking-[0.2em] px-2.5 py-1 rounded-full shadow-md">
          Próxima
        </span>
      )}
      <button
        type="button"
        onClick={onClick}
        aria-label={`Aula ${number}: ${slot.grammarTopic} — ${label}`}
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
              {number}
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
            <span className={`mt-1 self-start text-[7px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${dark ? 'bg-white/15 text-white/80' : 'bg-gray-100 text-gray-400'}`}>
              Extra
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

// ── Bandeira de chegada ────────────────────────────────────────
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

export default TurmaPath;
