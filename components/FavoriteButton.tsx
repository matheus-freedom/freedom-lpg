import React from 'react';

// ── CORAÇÃO DE FAVORITAR ──────────────────────────────────────────
// Fica por cima da imagem do card (o pai precisa ser "relative").
// Desligado: só o contorno branco, com sombra para aparecer em fotos
// claras. Ligado: preenchido de vermelho.
//
// O card inteiro é um <Link>. Sem o preventDefault + stopPropagation,
// clicar no coração também abriria a aula.

interface FavoriteButtonProps {
  active: boolean;
  onToggle: () => void;
  className?: string;
}

const FavoriteButton: React.FC<FavoriteButtonProps> = ({ active, onToggle, className = '' }) => {
  const label = active ? 'Remover dos favoritos' : 'Adicionar aos favoritos';

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      className={`w-9 h-9 flex items-center justify-center rounded-full bg-transparent transition-transform duration-150 hover:scale-110 active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className={`w-6 h-6 transition-all duration-200 ${active ? 'text-red-500 opacity-100' : 'text-white opacity-90 hover:opacity-100'}`}
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.55))' }}
        aria-hidden="true"
      >
        <path d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
      </svg>
    </button>
  );
};

export default FavoriteButton;
