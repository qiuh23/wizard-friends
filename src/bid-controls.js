let activeDispose = null;
let preserved = { key: undefined, page: 0, expanded: false };

export function disposeBidControls({ reset = false } = {}) {
  activeDispose?.();
  if (reset) preserved = { key: undefined, page: 0, expanded: false };
}

export function computeBidColumns(count, availableWidth, isStrip = false) {
  const gap = !isStrip && availableWidth <= 390 ? 5 : 6;
  const fit = Math.max(1, Math.floor((availableWidth + gap) / (44 + gap)));
  if (isStrip) return Math.min(fit, 7, count);
  if (count <= Math.min(fit, 11)) return count;
  return Math.min(fit, count <= 14 ? Math.ceil(count / 2) : 7);
}

export function bindBidControls(root, scope = root?.dataset.bidScope) {
  disposeBidControls();
  root?._disposeBidControls?.();
  if (scope === undefined || scope !== preserved.key) preserved = { key: scope, page: 0, expanded: false };
  if (!root) return () => {};
  const win = window;
  const buttons = [...root.querySelectorAll('[data-bid]')];
  const workbench = root.closest('.bid-workbench');
  const controls = workbench.querySelector('.bid-strip-controls');
  const [prev, next] = controls.querySelectorAll('.bid-strip-nav');
  const expand = controls.querySelector('.bid-strip-expand');
  let { page, expanded } = preserved;
  let disposed = false, columns, pageSize, paged;
  const fitColumns = () => computeBidColumns(buttons.length, root.clientWidth, true);

  function update() {
    if (disposed) return;
    const strip = document.body.dataset.tableLayout === 'strip' || (win.innerHeight <= 540 && win.innerWidth >= 480);
    // The panel shrink-wraps its grid. Measure its preferred width first so that
    // the previous narrow column count cannot constrain a wider viewport.
    const preferred = computeBidColumns(buttons.length, Infinity, strip);
    root.style.setProperty('--bid-columns', String(preferred));
    workbench.style.flexDirection = '';
    expanded = strip && expanded;
    // Apply the expanded dock before measuring its grid. Keep the compact
    // page index until the narrow dock is restored and can clamp it.
    if (expanded) workbench.dataset.stripExpanded = 'true';
    else delete workbench.dataset.stripExpanded;
    expand.setAttribute('aria-expanded', String(expanded));
    expand.textContent = expanded ? '收起' : `全部 0-${buttons.length - 1}`;

    delete workbench.dataset.stripPaged;
    controls.hidden = true;
    const fit = strip ? fitColumns() : computeBidColumns(buttons.length, root.clientWidth);
    paged = strip && (expanded || buttons.length > fit);
    if (paged) {
      workbench.dataset.stripPaged = 'true';
      controls.hidden = false;
    }
    if (!expanded) {
      const inlineWidth = paged && workbench.clientWidth > 0 && controls.offsetWidth > 0
        ? Math.max(44, workbench.clientWidth - controls.offsetWidth - 8) : root.clientWidth;
      const inlineFit = paged ? computeBidColumns(buttons.length, inlineWidth, true) : fit;
      if (paged && inlineFit < Math.min(5, fit)) workbench.style.flexDirection = 'column';
      pageSize = Math.max(1, Math.min(7, paged && workbench.style.flexDirection !== 'column' ? inlineFit : fit));
      page = paged ? Math.min(page, Math.ceil(buttons.length / pageSize) - 1) : 0;
    }
    columns = paged ? expanded ? fitColumns() : pageSize : fit;
    root.style.setProperty('--bid-columns', String(columns));
    buttons.forEach((button, index) => { button.hidden = paged && !expanded && Math.floor(index / pageSize) !== page; });
    prev.disabled = !paged || expanded || page === 0;
    next.disabled = !paged || expanded || (page + 1) * pageSize >= buttons.length;
    if (scope !== undefined) preserved = { key: scope, page, expanded };
  }
  const previousPage = () => { page = Math.max(0, page - 1); update(); };
  const nextPage = () => { page++; update(); };
  const toggle = () => { expanded = !expanded; update(); };
  function keydown(event) {
    const index = buttons.indexOf(event.target);
    if (index < 0 || buttons[index].disabled) return;
    let target;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (event.key === 'Home') target = buttons.findIndex(b => !b.disabled);
    else if (event.key === 'End') target = buttons.findLastIndex(b => !b.disabled);
    else if (step) {
      target = index + step;
      while (buttons[target]?.disabled) target += step;
    } else return;
    event.preventDefault();
    if (!buttons[target]) return;
    if (paged && !expanded) { page = Math.floor(target / pageSize); update(); }
    buttons[target].focus();
  }
  root.addEventListener('keydown', keydown);
  prev.addEventListener('click', previousPage);
  next.addEventListener('click', nextPage);
  expand.addEventListener('click', toggle);
  const observer = new ResizeObserver(update);
  observer.observe(root);
  win.addEventListener('resize', update);
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    win.removeEventListener('resize', update);
    root.removeEventListener('keydown', keydown);
    prev.removeEventListener('click', previousPage);
    next.removeEventListener('click', nextPage);
    expand.removeEventListener('click', toggle);
    if (root._disposeBidControls === dispose) delete root._disposeBidControls;
    if (activeDispose === dispose) activeDispose = null;
  }
  activeDispose = root._disposeBidControls = dispose;
  update();
  return dispose;
}
