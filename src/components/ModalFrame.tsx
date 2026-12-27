import React, { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalFrameProps {
  titleId: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const ModalFrame = ({ titleId, title, closeLabel, onClose, children }: ModalFrameProps) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);

  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const opener = document.activeElement;
    el.showModal();
    el.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true });

    return () => {
      el.close();
      if (!(opener instanceof HTMLElement) || !opener.isConnected) return;
      // Studio and Research reopen their suspended dialogs in a passive effect.
      const parent = opener.closest('dialog');
      if (parent && !parent.open) {
        requestAnimationFrame(() => {
          if (parent.open && opener.isConnected) opener.focus({ preventScroll: true });
        });
      } else {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onPointerDown={event => { pressedBackdrop.current = event.target === event.currentTarget; }}
      onClick={event => {
        if (pressedBackdrop.current && event.target === event.currentTarget) onClose();
        pressedBackdrop.current = false;
      }}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-2xl border-0 bg-white p-0 text-[#172521] shadow-[0_18px_64px_rgba(23,37,33,0.16)] backdrop:bg-[#172521]/35"
    >
      <div className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain [&_:focus-visible]:outline-[#087d6b]">
        <div className="flex items-center justify-between gap-2 border-b border-[#dfe6e3] py-3 pr-2 pl-5 sm:pr-4 sm:pl-6">
          <h2 id={titleId} className="text-base leading-snug font-semibold sm:text-lg">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl text-[#66756f] transition-colors hover:bg-[#f6f8f8] hover:text-[#172521]"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
};
