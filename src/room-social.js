import { MEDIA_QUERIES } from './breakpoints.js';
import { uuidV4 } from './uuid.js';
import { anchorChatPreview } from './chat-anchor.js';
import { shortName } from './graphemes.js';
import { isDomestic } from './backend-entry.js';
// This panel lives outside #app so game-state updates never interrupt typing.
import { ChatNotices, CHAT_NOTICE_EXIT_MS } from './chat-notices.js';
import { setIconButton } from './ui-icons.js';
import { actionableTurn } from './turn-cue.js';

const turnActions = { play: '出牌', bid: '预测', trump: '选主' };

export class RoomSocial {
  constructor(send, onLayout = () => {}, onOpen = () => {}, onReturnToTable = () => {}, notify = () => {}) {
    this.disabled = isDomestic();
    if (this.disabled) return;
    this.send = send;
    this.notify = notify;
    this.outbox = new Map();
    this.renameRequest = null;
    this.suppressed = this.hovered = this.focused = false;
    this.onLayout = onLayout; this.onOpen = onOpen; this.notices = new ChatNotices();
    this.onReturnToTable = onReturnToTable;
    this.seen = 0;
    this.root = document.createElement('div');
    this.root.id = 'room-social';
    this.root.hidden = true;
    this.root.innerHTML = `
      <section id="room-chat" class="social-panel" aria-label="房间聊天" hidden>
        <div class="social-heading"><b>房间聊天</b><button id="close-chat" aria-label="收起聊天">×</button></div>
        <button type="button" id="chat-turn-alert" class="chat-turn-alert" hidden><span class="chat-turn-alert-star" aria-hidden="true">◆</span><span class="chat-turn-alert-text">轮到你了 · 点击回桌操作</span></button>
        <small class="chat-context"></small>
        <div id="chat-messages" role="log" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
        <form id="chat-form"><label class="sr-only" for="chat-input">聊天消息</label><input id="chat-input" maxlength="300" autocomplete="off" placeholder="说点什么…"><button type="submit">发送</button></form>
      </section>
      <section id="rename-panel" class="social-panel" aria-label="修改昵称" hidden>
        <div class="social-heading"><b>修改昵称</b><button id="close-rename" aria-label="关闭改名">×</button></div>
        <form id="rename-form"><label class="sr-only" for="rename-input">新昵称</label><input id="rename-input" maxlength="16" required autocomplete="off"><button type="submit">保存</button></form>
        <p class="rename-error" role="alert" hidden></p>
      </section>`;
    document.body.append(this.root);
    this.dock = document.createElement('div'); this.dock.className = 'chat-dock'; this.root.append(this.dock);
    this.noticeRegion = document.createElement('div'); this.noticeRegion.className = 'chat-notices';
    this.noticeRegion.setAttribute('aria-live', 'polite'); this.noticeRegion.setAttribute('aria-label', '新聊天消息'); this.root.append(this.noticeRegion);
    this.noticeRegion.onpointerenter = () => { this.hovered = true; this.syncNoticePause(); };
    this.noticeRegion.onpointerleave = () => { this.hovered = false; this.syncNoticePause(); };
    this.noticeRegion.addEventListener('focusin', () => { this.focused = true; this.syncNoticePause(); });
    this.noticeRegion.addEventListener('focusout', event => {
      if (!this.noticeRegion.contains(event.relatedTarget)) { this.focused = false; this.syncNoticePause(); }
    });
    this.chat = this.root.querySelector('#room-chat');
    this.turnAlert = this.root.querySelector('#chat-turn-alert');
    this.turnAlert.onclick = () => { this.closeChat(); this.onReturnToTable(); };
    this.dock.append(this.chat);
    this.rename = this.root.querySelector('#rename-panel');
    this.list = this.root.querySelector('#chat-messages');
    this.input = this.root.querySelector('#chat-input');
    this.nameInput = this.root.querySelector('#rename-input');
    this.renameError = this.root.querySelector('.rename-error');
    this.nameDraft = null;
    this.nameInput.oninput = () => { this.nameDraft = this.nameInput.value; };
    setIconButton(this.root.querySelector('#close-chat'), 'close', '关闭', '收起聊天');
    setIconButton(this.root.querySelector('#close-rename'), 'close', '关闭', '关闭改名');
    this.root.querySelector('#close-chat').onclick = () => { this.closeChat(); this.chatButton?.focus({preventScroll:true}); };
    this.root.querySelector('#close-rename').onclick = () => this.closeRename(true);
    this.root.querySelector('#chat-form').onsubmit = event => {
      event.preventDefault();
      const text = this.input.value;
      if (!text.trim() || this.spectating) return;
      this.input.value = '';
      this.sendChat(text);
      this.input.focus({ preventScroll: true });
    };
    this.root.querySelector('#rename-form').onsubmit = event => {
      event.preventDefault();
      if (this.spectating || this.renameRequest) return;
      const requestId = uuidV4(), name = this.nameInput.value;
      this.nameDraft = name;
      this.renameRequest = {requestId, name: name.trim().normalize('NFC')};
      this.renameError.hidden = true;
      this.syncControls();
      if (!this.send({type:'rename', name}, requestId)) this.handleSendFailure(requestId, '改名失败，请稍后重试。');
    };
    const viewport = window.visualViewport;
    const keyboard = () => {
      const height = viewport?.height ?? innerHeight;
      const offset = viewport ? Math.max(0, innerHeight - height - viewport.offsetTop) : 0;
      this.root.style.setProperty('--chat-keyboard-offset', `${offset}px`);
      this.root.style.setProperty('--chat-viewport-height', `${height}px`);
      // A keyboard can shrink only the visual viewport, or the whole layout.
      this.root.dataset.chatViewport = offset > 80 || height < 240 ? 'compact' : 'default';
      this.positionNotices(); this.onLayout();
    };
    window.addEventListener('scroll', () => this.positionNotices(), {passive:true,capture:true});
    viewport?.addEventListener('resize', keyboard); viewport?.addEventListener('scroll', keyboard);
    window.addEventListener('resize', keyboard);
    keyboard();
    document.addEventListener('visibilitychange', () => {
      this.notices.hydrated = false; this.notices.items = [];
      if (!document.hidden && !this.root.hidden) this.notices.update(this.messages || [], this.me, this.connected);
      this.renderNotices();
    });
  }
  resetDelivery() {
    this.outbox.clear();
    this.input.value = this.nameInput.value = '';
    this.renameRequest = this.nameDraft = null;
    this.renameError.hidden = true;
    this.latestChat = 0;
    this.hovered = this.focused = false;
    this.notices.reset();
    this.notices.setPaused(this.suppressed);
  }
  syncControls() {
    if (this.disabled) return;
    const locked = this.spectating || !this.connected;
    this.input.disabled = this.root.querySelector('#chat-form button').disabled = locked;
    this.nameInput.disabled = this.root.querySelector('#rename-form button').disabled = locked || !!this.renameRequest;
    this.root.querySelector('#chat-form').hidden = this.spectating;
  }
  sendChat(text) {
    if (this.disabled || this.spectating) return;
    const requestId = uuidV4();
    const row = document.createElement('p');
    row.className = 'own-message';
    row.dataset.requestId = requestId;
    row.dataset.delivery = 'sending';
    const body = document.createElement('span'), status = document.createElement('small');
    body.textContent = text;
    status.textContent = '发送中…';
    row.append(body, status);
    this.list.append(row);
    this.list.scrollTop = this.list.scrollHeight;
    // Practice may publish the confirming projection synchronously inside send.
    this.outbox.set(requestId, {text, row, status, after: this.latestChat});
    if (!this.send({type:'chat', text}, requestId)) this.handleSendFailure(requestId, '发送失败，请稍后重试。');
  }
  reconcileChat() {
    for (const message of this.messages) {
      if (message.player !== this.me) continue;
      const match = [...this.outbox].find(([, item]) => item.row.dataset.delivery === 'sending' &&
        message.seq > item.after && message.text === item.text.trim());
      if (!match) continue;
      this.outbox.delete(match[0]);
      match[1].row.remove();
      // A repeated snapshot must not acknowledge a second identical submission.
      for (const item of this.outbox.values()) item.after = Math.max(item.after, message.seq);
    }
  }
  handleSendFailure(requestId, message) {
    if (this.disabled || !requestId) return false;
    if (this.renameRequest?.requestId === requestId) {
      this.renameRequest = null;
      this.renameError.textContent = message;
      this.renameError.hidden = false;
      this.syncControls();
      return true;
    }
    const item = this.outbox.get(requestId);
    if (!item || item.row.dataset.delivery !== 'sending') return false;
    const { row, status, text } = item;
    row.dataset.delivery = 'failed';
    status.textContent = message;
    const retry = document.createElement('button'), restore = document.createElement('button');
    retry.type = restore.type = 'button';
    retry.dataset.chatRetry = restore.dataset.chatRestore = requestId;
    retry.textContent = '重试';
    restore.textContent = '填回编辑';
    const dismiss = () => { this.outbox.delete(requestId); row.remove(); };
    retry.onclick = () => { dismiss(); this.sendChat(text); };
    restore.onclick = () => { dismiss(); this.input.value = text; this.input.focus({preventScroll:true}); };
    row.append(retry, restore);
    this.list.scrollTop = this.list.scrollHeight;
    return true;
  }
  syncNoticePause() {
    this.notices.setPaused(this.suppressed || this.hovered || this.focused);
    this.renderNotices();
  }
  setSuppressed(value) {
    if (this.disabled || this.suppressed === value) return;
    this.suppressed = value;
    if (value) this.hovered = this.focused = false;
    this.syncNoticePause();
  }
  refreshButton() {
    const open = String(!this.root.hidden && !this.chat.hidden);
    if (document.body.dataset.chatOpen !== open) { document.body.dataset.chatOpen = open; requestAnimationFrame(() => this.onLayout()); }
    if (!this.chatButton) return;
    const unread = (this.messages || []).filter(m => m.seq > this.seen && m.player !== this.me).length;
    const count = this.chat.hidden ? unread : 0;
    setIconButton(this.chatButton, 'chat', document.body.dataset.screen === 'game' ? '' : '聊天', `聊天${count ? `，${count} 条未读消息` : ''}`);
    if (count) {
      const badge = document.createElement('span'); badge.className = 'chat-unread';
      badge.textContent = count > 99 ? '99+' : count; badge.setAttribute('aria-hidden', 'true'); this.chatButton.append(badge);
    }
    this.chatButton.setAttribute('aria-expanded', String(!this.chat.hidden));
    this.renameButton?.setAttribute('aria-expanded', String(!this.rename.hidden));
  }
  openChat() {
    this.onOpen('chat');
    this.chat.hidden = false; this.rename.hidden = true; this.seen = this.latestChat || 0;
    this.notices.items = []; this.hovered = this.focused = false;
    this.syncNoticePause(); this.list.scrollTop = this.list.scrollHeight;
    (this.spectating ? this.list : this.input).focus({ preventScroll: true }); this.refreshButton();
  }
  closeChat() { this.chat.hidden = true; this.refreshButton(); }
  closeRename(restoreFocus = false) {
    this.rename.hidden = true; this.refreshButton();
    if (restoreFocus) {
      const trigger = this.renameButton?.getClientRects().length ? this.renameButton
        : document.querySelector('#table-menu') || document.querySelector('#quick-settings > summary');
      trigger?.focus({preventScroll:true});
    }
  }
  positionNotices() {
    if(this.disabled)return;
    anchorChatPreview(this.noticeRegion,this.chatButton,[...document.querySelectorAll('.player,.own-badge,.hand-section,.action-panel,.roundbar,.trump-display,.game-toolbar > :not(#chat-toggle)')]);
  }
  renderNotices() {
    clearTimeout(this.noticeTimer);
    const now = Date.now(), items = this.notices.advance(now, matchMedia(MEDIA_QUERIES.mobile).matches ? 4 : 6);
    this.noticeRegion.hidden = this.suppressed;
    if (this.suppressed) return;
    const visible = this.chat.hidden ? items : [];
    const ids = new Set(visible.map(n => String(n.message.seq)));
    for (const node of [...this.noticeRegion.children]) if (!ids.has(node.dataset.seq)) node.remove();
    for (const notice of visible) {
      const { message } = notice;
      let node = [...this.noticeRegion.children].find(n => n.dataset.seq === String(message.seq));
      if (!node) {
        node = document.createElement('button'); node.type = 'button'; node.className = 'chat-notice'; node.dataset.seq = String(message.seq);
        const name = document.createElement('strong'), body = document.createElement('span');
        name.textContent = message.name; body.textContent = shortName(message.text,80) + (Array.from(message.text).length > 80 ? '…' : '');
        node.append(name, body); node.onclick = () => this.openChat(); this.noticeRegion.append(node);
      }
      node.querySelector('strong').textContent = message.name; node.querySelector('span').textContent = shortName(message.text,80) + (Array.from(message.text).length > 80 ? '…' : '');
      node.classList.toggle('is-leaving', notice.leaving);
    }
    this.positionNotices();
    if (items.length && this.notices.pausedAt === null) this.noticeTimer = setTimeout(() => this.renderNotices(), Math.max(16, Math.min(...items.map(n => n.expiresAt + (n.leaving ? CHAT_NOTICE_EXIT_MS : 0) - now))));
  }
  update(state, me, controls, { connected = true, room = '', spectating = false, chatHost, canAct } = {}) {
    if (this.disabled) return;
    const restored = this.connected === false && connected;
    this.connected = connected;
    this.spectating = spectating;
    this.root.hidden = !state;
    const action = turnActions[state?.phase];
    const turnDue = Boolean(action && (canAct ?? actionableTurn(state, me, {connected, spectating})));
    this.turnAlert.hidden = !turnDue;
    this.chat.dataset.turnUrgent = String(turnDue);
    if (turnDue) this.turnAlert.setAttribute('aria-label', `轮到你${action}了，点击回桌操作`);
    else this.turnAlert.removeAttribute('aria-label');
    if (!state) {
      this.chat.hidden = this.rename.hidden = true;
      this.list.replaceChildren(); this.key = null; this.seen = 0; this.input.value = ''; this.nameDraft = null; this.roomKey = null;
      this.resetDelivery(); this.renderNotices(); this.refreshButton();
      return;
    }
    if (!controls) return;
    if (this.roomKey !== `${room}:${me}`) { this.resetDelivery(); this.list.replaceChildren(); this.key = null; this.nameDraft = null; this.seen = state.chatSeq || 0; this.roomKey = `${room}:${me}`; }
    this.me = me;
    this.messages = state.chat || [];
    this.latestChat = state.chatSeq ?? this.messages.at(-1)?.seq ?? 0;
    const own = state.players.find(p => p.id === me);
    if (this.renameRequest && own?.name === this.renameRequest.name) {
      this.renameRequest = this.nameDraft = null;
      this.renameError.hidden = true;
      this.closeRename(!this.rename.hidden);
      this.notify('昵称已更新');
    }
    this.reconcileChat();
    if (restored) {
      // Resolve against the first authoritative snapshot before offering retry.
      for (const id of this.outbox.keys()) this.handleSendFailure(id, '连接中断，未确认发送。');
      if (this.renameRequest) this.handleSendFailure(this.renameRequest.requestId, '连接中断，未确认改名。');
    }
    this.syncControls();
    this.root.querySelector('.chat-context').textContent = own ? `${own.name} · 赢/估 ${own.won}/${own.bid ?? '—'} · ${own.score} 分` : '观战中 · 仅公开信息';
    this.notices.syncCurrent(this.messages);
    this.notices.update(this.messages, me, connected && !document.hidden, Date.now(), matchMedia(MEDIA_QUERIES.mobile).matches ? 4 : 6);
    if (!this.chat.hidden) this.notices.items = [];
    this.renderNotices();
    this.chatButton ||= document.createElement('button');
    this.chatButton.id = 'chat-toggle';
    this.chatButton.setAttribute('aria-controls', 'room-chat');
    this.chatButton.onclick = () => {
      this.chat.hidden = !this.chat.hidden;
      if (!this.chat.hidden) this.openChat();
      this.refreshButton();
    };
    this.renameButton ||= document.createElement('button');
    this.renameButton.id = 'rename-toggle';
    this.renameButton.textContent = '改名';
    this.renameButton.setAttribute('aria-controls', 'rename-panel');
    this.renameButton.onclick = () => {
      const open = this.rename.hidden;
      if (open) this.onOpen('rename');
      this.chat.hidden = true; this.rename.hidden = !open;
      if (open) this.nameInput.value = this.nameDraft ?? state.players.find(p => p.id === me)?.name ?? '';
      if (open) { this.nameInput.focus({preventScroll:true}); this.nameInput.select(); }
      this.refreshButton();
    };
    if (!spectating && !this.renameButton.isConnected) controls.prepend(this.renameButton);
    const target = chatHost || (document.body.dataset.screen === 'game' ? controls : this.dock);
    if (this.chatButton.parentElement !== target) target.prepend(this.chatButton);
    if (!this.chat.hidden) this.seen = state.chatSeq || 0;
    const key = JSON.stringify(this.messages);
    if (key !== this.key) {
      const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;
      this.key = key;
      // Retain existing nodes so screen readers announce only newly added messages.
      const retained = new Set(this.messages.map(m => String(m.seq)));
      for (const node of [...this.list.children]) if (!node.dataset.requestId && !retained.has(node.dataset.seq)) node.remove();
      for(const node of [...this.list.children]) {const message=this.messages.find(message=>String(message.seq)===node.dataset.seq);if(message && (node.querySelector('b')?.textContent!==message.name || node.querySelector('span')?.textContent!==message.text))node.remove();}
      for (const message of this.messages) {
        if ([...this.list.children].some(node => node.dataset.seq === String(message.seq))) continue;
        const row = document.createElement('p'); row.dataset.seq = String(message.seq);
        row.className = message.player === me ? 'own-message' : '';
        const name = document.createElement('b'); name.textContent = message.name;
        const text = document.createElement('span'); text.textContent = message.text;
        row.append(name, text); this.list.append(row);
      }
      for(const [index,message] of this.messages.entries()) {const node=[...this.list.children].find(n=>n.dataset.seq===String(message.seq));if(node&&this.list.children[index]!==node)this.list.insertBefore(node,this.list.children[index]||null);}
      if (atBottom) this.list.scrollTop = this.list.scrollHeight;
    }
    this.refreshButton();
  }
}
