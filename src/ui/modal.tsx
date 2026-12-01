import { useEffectEvent, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { showWizardDialog } from '../dialog.js';

/** Shared existing Wizard dialog shell; callers retain their own controls. */
export function ModalFrame({titleId, className = '', children, onClose}: {titleId: string; className?: string; children: ReactNode; onClose?: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const notifyClose = useEffectEvent(() => onClose?.());
  useLayoutEffect(() => {
    const dialog = ref.current!;
    return showWizardDialog(dialog, {initial:dialog.querySelector('[data-modal-initial]:not(:disabled)'), onClose:notifyClose});
  }, []);
  return <dialog ref={ref} className={className ? `modal ${className}` : 'modal'} closedby="any" aria-labelledby={titleId}>{children}</dialog>;
}

export function closeModal(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest('dialog')?.close();
}
