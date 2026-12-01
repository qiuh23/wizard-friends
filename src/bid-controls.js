let activeDispose = null;

export function disposeBidControls() {
  activeDispose?.();
}

// Keep every option reachable by touch, wheel, Tab and arrow/Home/End keys.
export function bindBidControls(root) {
  disposeBidControls();
  root?._disposeBidControls?.();
  if (!root) return () => {};
  const boundWindow = window;
  let disposed = false;
  const buttons = [...root.querySelectorAll('[data-bid]')];
  const update = () => {
    if (disposed) return;
    const rows = boundWindow.innerHeight > 540 && buttons.length * 50 > root.clientWidth ? 2 : 1;
    root.style.setProperty('--bid-columns', String(Math.ceil(buttons.length / rows)));
    root.dataset.before = String(root.scrollLeft > 2);
    root.dataset.after = String(root.scrollLeft + root.clientWidth < root.scrollWidth - 2);
  };
  const wheel = event => {
    if (Math.abs(event.deltaX) >= Math.abs(event.deltaY) || root.scrollWidth <= root.clientWidth) return;
    const before = root.scrollLeft;
    const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? root.clientWidth : 1;
    root.scrollLeft += event.deltaY * unit;
    if (root.scrollLeft !== before) event.preventDefault();
  };
  const keydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const available = buttons.filter(button => !button.disabled);
    const index = available.indexOf(event.target);
    if (index < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1
      : Math.max(0, Math.min(available.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
    event.preventDefault();
    available[next].focus({ preventScroll: true });
    available[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const focusin = event => event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  root.addEventListener('scroll', update, { passive: true });
  root.addEventListener('wheel', wheel, { passive: false });
  root.addEventListener('keydown', keydown);
  root.addEventListener('focusin', focusin);
  const observer = new ResizeObserver(update);
  observer.observe(root);
  boundWindow.addEventListener('resize', update);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    boundWindow.removeEventListener('resize', update);
    root.removeEventListener('scroll', update);
    root.removeEventListener('wheel', wheel);
    root.removeEventListener('keydown', keydown);
    root.removeEventListener('focusin', focusin);
    if (root._disposeBidControls === dispose) delete root._disposeBidControls;
    if (activeDispose === dispose) activeDispose = null;
  };
  activeDispose = root._disposeBidControls = dispose;
  update();
  return dispose;
}
