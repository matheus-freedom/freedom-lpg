import React, { useEffect } from 'react';

/**
 * Janela por cima da página (modal), usada em Minhas Turmas.
 *
 *  - Fecha com Esc, com o "×" ou clicando fora do painel.
 *  - No celular abre como uma "gaveta" que sobe do rodapé; no computador,
 *    centralizada.
 *  - Trava a rolagem da página de trás enquanto está aberta.
 */
interface ModalProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Largura máxima do painel (classe Tailwind). */
  maxWidth?: string;
  /** Texto para leitores de tela. */
  label?: string;
}

const Modal: React.FC<ModalProps> = ({ open, onClose, children, maxWidth = 'max-w-2xl', label }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fadeIn" onClick={onClose} />
      <div className={`relative w-full ${maxWidth} max-h-[92vh] overflow-y-auto custom-scrollbar bg-white rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl animate-slideUp`}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 hover:text-freedom-gray flex items-center justify-center font-black transition-colors"
        >
          ×
        </button>
        {children}
      </div>
      <style>{`
        @keyframes lpgSlideUp { from { transform: translateY(24px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
        .animate-slideUp { animation: lpgSlideUp .25s ease-out }
      `}</style>
    </div>
  );
};

export default Modal;
