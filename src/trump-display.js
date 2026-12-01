import { dialogCloseButton, restoreDialogFocus, showWizardDialog } from './dialog.js';
import { cardImage } from './card-art.js';
import { cardMark, cardMarksHTML } from './card-face.js';
import { leadSuit, SUIT_NAMES } from './game.js';
import { trumpStyle } from './trump-style.js';
import { icon } from './ui-icons.js';

export function trumpPresentation(state) {
  const appearance = trumpStyle(state);
  if (state.options?.deckMode === 'mono') {
    return { ...appearance, card: null, cardLabel: '', status: 'mono', label: '本轮无主牌 · 单色牌库', compactLabel: '本轮无主牌' };
  }
  const card = state.reveal || null;
  const cardLabel = !card ? '' : card.kind === 'number' ? `${SUIT_NAMES[card.suit]} ${card.rank}` : card.kind === 'wizard' ? '巫师' : '小丑';
  if (appearance.pending) return { ...appearance, card, cardLabel, status: 'pending', label: '等待庄家选择主牌', compactLabel: '等待庄家选择主牌' };
  if (state.trump) return { ...appearance, card, cardLabel, status: 'suit', label: `本轮主牌：${SUIT_NAMES[state.trump].split(' · ')[0]}色${card?.kind === 'wizard' ? '（巫师指定）' : ''}`,
    compactLabel: `主牌：${SUIT_NAMES[state.trump].split(' · ')[0]}色` };
  return { ...appearance, card, cardLabel, status: card?.kind === 'jester' ? 'jester' : 'exhausted', label: card?.kind === 'jester' ? '本轮无主牌 · 翻开小丑' : '本轮无主牌 · 牌库已用尽',
    compactLabel: '本轮无主牌' };
}

function symbol(display) {
  return display.suit === 'none' ? display.status === 'pending' ? '✦' : '∅' : cardMark({kind:'number',suit:display.suit}).symbol;
}

function faceElement(card) {
  const face = document.createElement('div');
  face.className = 'card trump-card-face';
  face.style.backgroundImage = `url('${cardImage(card)}')`;
  face.style.setProperty('--card-color', cardMark(card).color);
  face.innerHTML = cardMarksHTML(card);
  return face;
}

export function renderTrumpDisplay(table, state) {
  const display = trumpPresentation(state);
  table.style.setProperty('--trump-color', display.color);
  table.dataset.trumpSuit = display.suit;
  let root = table.querySelector('.trump-display');
  if (!root) {
    root = document.createElement('div');
    root.className = 'trump-display';
    root.dataset.occluded = 'true';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.setAttribute('aria-atomic', 'true');
    table.append(root);
  }
  root.style.setProperty('--trump-aura-color', ['wizard', 'jester'].includes(display.card?.kind) ? 'var(--accent)' : display.color);
  root.dataset.state = display.status;
  root.dataset.presentation = 'badge';
  let lead = root.querySelector('.table-lead-suit');
  let label = root.querySelector('.table-trump');
  const tag = display.card ? 'button' : 'div';
  if (label?.tagName.toLowerCase() !== tag) {
    label?.remove();
    label = document.createElement(tag);
    label.className = 'table-trump';
    if (lead) root.insertBefore(label, lead);
    else root.append(label);
  }
  label.title = display.label;
  const labelHTML = `<span class="trump-suit-icon" aria-hidden="true">${icon(display.suit === 'none' ? display.status === 'pending' ? 'target' : 'none' : display.suit)}</span><span>${display.compactLabel.replace('等待庄家选择主牌', '主牌待选').replace('本轮无主牌', '无主牌')}</span>`;
  if (label.innerHTML !== labelHTML) label.innerHTML = labelHTML;
  if (display.card) {
    label.type = 'button';
    label.setAttribute('aria-label', `${display.label}，查看翻牌 ${display.cardLabel}`);
    label.onclick = () => {
      if (document.querySelector('.trump-preview')) return;
      const dialog = document.createElement('dialog');
      dialog.className = 'trump-preview';
      dialog.style.setProperty('--trump-aura-color', root.style.getPropertyValue('--trump-aura-color'));
      const title = document.createElement('h2'); title.id = 'trump-preview-title'; title.textContent = display.label;
      dialog.setAttribute('aria-labelledby', title.id);
      const face = faceElement(display.card); face.classList.add('trump-preview-face');
      face.setAttribute('aria-label', display.cardLabel);
      face.setAttribute('role', 'img');
      const close = dialogCloseButton(document, '关闭主牌预览');
      dialog.append(close,title,face); document.body.append(dialog);
      showWizardDialog(dialog, {initial:close, onClose:() => {
        dialog.remove();
        restoreDialogFocus(label, 'button.table-trump', '#table-menu', '[data-lobby-navigation]');
      }});
    };
  }
  const currentLead = leadSuit(state.trick ?? [], state.options?.deckMode);
  if (currentLead) {
    if (!lead) {
      lead = document.createElement('span');
      lead.className = 'table-lead-suit';
      root.append(lead);
    }
    lead.style.setProperty('--lead-suit-color', `var(--suit-${currentLead})`);
    lead.innerHTML = `<span>跟：</span><span class="trump-suit-icon" aria-hidden="true">${icon(currentLead)}</span><span>${SUIT_NAMES[currentLead].split(' · ')[0]}</span>`;
  } else lead?.remove();
}

export function layoutTrumpDisplay(table) {
  const root = table?.querySelector('.trump-display');
  if (!root) return;
  const box = table.getBoundingClientRect();
  const round = document.querySelector('.roundbar')?.getBoundingClientRect();
  if (round) {
    root.style.left = `${round.left - box.left}px`;
    root.style.top = `${round.bottom + 4 - box.top}px`;
  }
}

const EXTRACT_MS = 300, FLIP_MS = 400, HOLD_MS = 1200, RETURN_MS = 500;
const HOLD_AT = EXTRACT_MS + FLIP_MS, RETURN_AT = HOLD_AT + HOLD_MS;
export const TRUMP_REVEAL_MS = RETURN_AT + RETURN_MS;
const clamp = n => Math.max(0, Math.min(1, n));
const smooth = n => { const t = clamp(n); return t * t * (3 - 2 * t); };

// The brief round reveal may use the whole visible display, unlike public
// played cards. Keep the complete face, its label and safe-area padding inside
// the visual viewport; the actual 2:3 card ratio is never stretched.
export function trumpRevealGeometry(viewport, insets = {}) {
  const edge = 12;
  const left = viewport.left + edge + (insets.left || 0);
  const right = viewport.left + viewport.width - edge - (insets.right || 0);
  const top = viewport.top + edge + (insets.top || 0);
  const bottom = viewport.top + viewport.height - edge - (insets.bottom || 0);
  const labelHeight = 40, labelGap = 8;
  const width = Math.max(1, Math.min(right - left, (bottom - top - labelHeight - labelGap) / 1.5));
  const height = width * 1.5;
  const center = { x: (left + right) / 2, y: (top + bottom - labelHeight - labelGap) / 2 };
  return { width, center, bounds: { left, right, top, bottom }, labelTop: center.y + height / 2 + labelGap };
}

// A presentation-only clock. Existing round events identify real deals in both
// authority snapshots and practice. No state mutation, timers or random draws.
export class TrumpReveal {
  constructor(clock = () => performance.now()) {
    this.clock = clock;
    this.scope = null; this.seq = -1; this.round = 0;
    this.display = null; this.effect = null; this.pulseAt = null;
  }
  sync(state, { initial = false, scope = '', serverNow = Date.now(), motion = true } = {}) {
    const reset = initial || this.scope !== scope;
    const previous = this.display, previousSeq = this.seq, previousRound = this.round;
    this.scope = scope; this.motion = motion;
    this.seq = reset ? state?.eventSeq || 0 : Math.max(this.seq, state?.eventSeq || 0);
    this.round = state?.round || 0;
    this.display = state ? trumpPresentation(state) : null;
    if (reset || !state || !state.round || ['lobby','rules','finished','roundEnd'].includes(state.phase) || !motion || state.lifecycle?.paused || state.trick?.length) {
      this.finish(); return;
    }
    const event = state.events?.find(e => e.type === 'round' && e.round === state.round);
    const age = event ? Math.max(0, serverNow - event.time) : Infinity;
    if (event?.seq > previousSeq && state.round !== previousRound && age < TRUMP_REVEAL_MS) {
      this.finish();
      this.effect = { key: `${scope}:${state.round}:${event.seq}`, type: this.display.card ? 'reveal' : 'text',
        display: this.display, start: this.clock() };
    } else if (previous?.status === 'pending' && this.display.status === 'suit' && previousRound === this.round) {
      // A fast dealer may choose before the reveal ends. Settle immediately and
      // emphasize the confirmed suit, without extraction or a stale label.
      this.finish(true);
    }
  }
  finish(emphasize = false) {
    this.root?.remove(); this.root = null; this.geometry = null;
    this.card = this.rotor = this.label = this.sheen = null;
    this.effect = null; this.pulseAt = emphasize && this.motion ? this.clock() : null;
    this.badge?.style.removeProperty('opacity');
    this.icon?.style.removeProperty('filter');
  }
  mount(table, deckRect = null) {
    this.badge = table?.querySelector('.table-trump');
    this.icon = this.badge?.querySelector('.trump-suit-icon');
    if (!this.badge) { this.finish(); return; }
    if (this.effect?.type !== 'reveal' || this.root) { this.draw(); return; }
    const root = document.createElement('div'); root.className = 'trump-reveal';
    root.dataset.key = this.effect.key; root.setAttribute('aria-hidden', 'true');
    root.style.setProperty('--trump-color', this.effect.display.color);
    root.style.setProperty('--trump-aura-color', ['wizard', 'jester'].includes(this.effect.display.card?.kind) ? 'var(--accent)' : this.effect.display.color);
    const card = document.createElement('div'); card.className = 'trump-reveal-card';
    const rotor = document.createElement('div'); rotor.className = 'trump-reveal-rotor';
    const face = faceElement(this.effect.display.card); face.classList.add('trump-reveal-front');
    const back = document.createElement('div'); back.className = 'trump-reveal-back'; back.textContent = '✦';
    const sheen = document.createElement('div'); sheen.className = 'trump-reveal-sheen';
    rotor.append(face,back); card.append(rotor,sheen);
    const label = document.createElement('div'); label.className = 'trump-reveal-label';
    label.textContent = `${symbol(this.effect.display)} ${this.effect.display.label}`;
    root.append(card,label); document.body.append(root);
    this.root = root; this.card = card; this.rotor = rotor; this.label = label; this.sheen = sheen;
    const visual = window.visualViewport;
    const safe = getComputedStyle(root);
    const geometry = trumpRevealGeometry({ left: visual?.offsetLeft || 0, top: visual?.offsetTop || 0,
      width: visual?.width || window.innerWidth, height: visual?.height || window.innerHeight },
    Object.fromEntries(['left','right','top','bottom'].map(side => [side, parseFloat(safe.getPropertyValue(`--reveal-safe-${side}`)) || 0])));
    const { width, center, bounds, labelTop } = geometry;
    // Begin with a genuinely deck-sized back. Clamp the origin because an edge
    // prop can be partly offscreen after rotation or browser-chrome changes.
    const initialScale = Math.min(.65, 58 / width);
    const source = deckRect ? { x:deckRect.left + deckRect.width/2, y:deckRect.top + deckRect.height/2 }
      : { x:center.x, y:center.y + Math.min(32, width*.25) };
    const origin = { x:Math.max(bounds.left+width*initialScale*.65, Math.min(bounds.right-width*initialScale*.65, source.x)),
      y:Math.max(bounds.top+width*initialScale*.85, Math.min(bounds.bottom-width*initialScale*.85, source.y)) };
    this.geometry = { ...geometry, origin, initialScale };
    card.style.width = `${width}px`; card.style.height = `${width * 1.5}px`;
    card.style.setProperty('--reveal-card-width', `${width}px`);
    label.style.left = `${center.x}px`; label.style.top = `${labelTop}px`;
    label.style.maxWidth = `${bounds.right-bounds.left}px`;
    this.draw();
  }
  nextUpdateDelay(now = this.clock()) {
    if (this.pulseAt !== null) return 0;
    if (!this.effect) return null;
    const elapsed = now - this.effect.start;
    return this.effect.type === 'reveal' && elapsed >= HOLD_AT + 70 && elapsed < RETURN_AT
      ? RETURN_AT - elapsed : 0;
  }
  draw(now = this.clock()) {
    const style = (node, name, value) => { if (node.style[name] !== value) node.style[name] = value; };
    if (this.effect) {
      const elapsed = now - this.effect.start;
      if (this.effect.type === 'text') {
        if (elapsed >= 220) this.finish();
        else if (this.badge) this.badge.style.opacity = String(.45 + .55 * smooth(elapsed / 220));
      } else if (elapsed >= TRUMP_REVEAL_MS) this.finish(true);
      else if (this.root && this.geometry && this.icon?.isConnected) {
        const { width, center, origin, initialScale } = this.geometry;
        const extract = smooth(elapsed / EXTRACT_MS), returning = smooth((elapsed - RETURN_AT) / RETURN_MS);
        const target = returning ? this.icon.getBoundingClientRect() : {left:center.x,top:center.y,width};
        const end = { x:target.left + target.width/2, y:target.top + target.height/2 };
        const x = returning ? (1-returning)**2*center.x + 2*(1-returning)*returning*(center.x+(end.x-center.x)*.45) + returning**2*end.x : origin.x + (center.x-origin.x)*extract;
        const y = returning ? (1-returning)**2*center.y + 2*(1-returning)*returning*(center.y+(end.y-center.y)*.45) + returning**2*end.y : origin.y + (center.y-origin.y)*extract;
        const scale = returning ? 1-(1-target.width/width)*returning : initialScale+(1-initialScale)*extract;
        const phase = elapsed < EXTRACT_MS ? 'extract' : elapsed < HOLD_AT ? 'flip' : elapsed < RETURN_AT ? 'hold' : 'return';
        if (this.root.dataset.phase !== phase) this.root.dataset.phase = phase;
        style(this.card,'transform',`translate3d(${x-width/2}px,${y-width*.75}px,0) scale(${scale}) rotate(${(1-extract)*-10}deg)`);
        style(this.card,'opacity',String(1-smooth((returning-.65)/.35)));
        style(this.rotor,'transform',`rotateY(${180 * (1-smooth((elapsed-EXTRACT_MS)/FLIP_MS))}deg)`);
        style(this.label,'opacity',String(smooth((elapsed-HOLD_AT)/70) * (1-clamp((elapsed-RETURN_AT)/100))));
        style(this.sheen,'opacity',String(Math.sin(clamp((elapsed-EXTRACT_MS)/FLIP_MS)*Math.PI)*.65));
        style(this.sheen,'backgroundPosition',`${100-clamp((elapsed-EXTRACT_MS)/FLIP_MS)*200}% 0`);
      }
    }
    if (this.pulseAt !== null) {
      const progress = (now-this.pulseAt)/320;
      if (progress >= 1) { this.icon?.style.removeProperty('filter'); this.pulseAt = null; }
      else if (this.icon) this.icon.style.filter = `brightness(${1+Math.sin(progress*Math.PI)*.6}) drop-shadow(0 0 ${Math.sin(progress*Math.PI)*6}px currentColor)`;
    }
  }
}
