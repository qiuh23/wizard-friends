const focusable = 'button, a[href], input, select, textarea, summary, [tabindex]';

export function restoreDialogFocus(...targets) {
  for (const target of targets) {
    const node = typeof target === 'string' ? document.querySelector(target) : target;
    if (node?.isConnected && !node.matches(':disabled') && node.getClientRects().length) {
      node.focus({preventScroll:true});
      if (node.ownerDocument.activeElement === node) return;
    }
  }
}

export function showWizardDialog(dialog, {initial, onClose} = {}) {
  if (dialog.open) return;
  dialog.setAttribute('closedby', 'any');
  const listeners = new AbortController();
  const options = {signal:listeners.signal};
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = event => {
      const {left, right, top, bottom} = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', event => { pressedOutside = outside(event); }, options);
    dialog.addEventListener('pointercancel', () => { pressedOutside = false; }, options);
    dialog.addEventListener('click', event => {
      if (pressedOutside && outside(event)) dialog.close();
      pressedOutside = false;
    }, options);
  }
  // Keep edge-to-edge Tab navigation inside the dialog, including browser chrome.
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...dialog.querySelectorAll(focusable)]
      .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length);
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (!edge || dialog.ownerDocument.activeElement === edge) {
      event.preventDefault();
      (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
    }
  }, options);
  dialog.addEventListener('close', () => {
    listeners.abort();
    onClose?.();
  }, {...options, once:true});
  dialog.showModal();
  initial?.focus({preventScroll:true});
  return () => {
    listeners.abort();
    if (dialog.open) dialog.close();
  };
}

export function dialogCloseButton(document, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'close';
  button.textContent = '×';
  button.setAttribute('aria-label', label);
  button.onclick = () => button.closest('dialog').close();
  return button;
}
