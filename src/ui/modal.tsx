import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { showWizardDialog } from '../dialog.js';

/** Shared existing Wizard dialog shell; callers retain their own controls. */
export function ModalFrame({titleId, className = '', children}: {titleId: string; className?: string; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    return showWizardDialog(dialog, {initial:dialog.querySelector('[data-modal-initial]:not(:disabled)')});
  }, []);
  return <dialog ref={ref} className={className ? `modal ${className}` : 'modal'} closedby="any" aria-labelledby={titleId}>{children}</dialog>;
}
