import React, { useState } from 'react';
import Modal from './Modal';

/**
 * Pergunta de confirmação no visual do LPG, no lugar do window.confirm()
 * do navegador (que é feio, não dá para estilizar e trava a página).
 */
interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" pinta o botão de vermelho (ex.: excluir). */
  tone?: 'default' | 'danger';
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open, title, message, confirmLabel, cancelLabel = 'Cancelar', tone = 'default', onConfirm, onClose,
}) => {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} maxWidth="max-w-md" label={title}>
      <div className="p-7 pt-8">
        <h3 className="text-freedom-gray font-extrabold text-xl tracking-tight pr-10 mb-3">{title}</h3>
        <div className="text-gray-600 text-sm font-medium leading-relaxed">{message}</div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 mt-7">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-5 py-3 rounded-xl font-black text-[11px] uppercase tracking-widest text-gray-500 hover:bg-gray-100 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`px-6 py-3 rounded-xl font-black text-[11px] uppercase tracking-widest text-white shadow-lg transition-all disabled:opacity-60 ${
              tone === 'danger' ? 'bg-red-500 hover:bg-red-600' : 'bg-freedom-orange hover:bg-orange-500'
            }`}
          >
            {busy ? 'Aguarde…' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default ConfirmDialog;
