import { RULE_CHOICES } from './rules-options.js';
import { icon } from './ui-icons.js';

export const RULE_LABELS = {
  deckMode: { title: '牌库', values: { standard: '标准牌库', mono: '单色牌库' }, hint: '单色限 3–4 人，各自独立牌库，4 张起递增。' },
  predictionMode: { title: '预估方式', values: { public: '公开预估', hidden: '隐藏预估', secret: '秘密数字' }, hint: '公开依次报数，隐藏齐报后显，秘密轮末显。' },
  strict: { title: '加减预估', values: { false: '关闭', true: '开启' }, hint: '仅公开可用，末位须避开总和等于墩数。' },
  foresight: { title: '先见之明', values: { false: '关闭', true: '开启' }, hint: '先看他人手牌，预估齐后揭晓自己的牌。' },
  short: { title: '局长', values: { false: '完整局', true: '快速局 · 5 轮' }, hint: '标准完整局 10–20 轮，单色完整局 12 轮。' },
};
export const RULE_SETUP_CHOICES = {
  short: RULE_CHOICES.short,
  deckMode: RULE_CHOICES.deckMode,
  predictionMode: RULE_CHOICES.predictionMode,
  strict: RULE_CHOICES.strict,
  foresight: RULE_CHOICES.foresight,
};
export function variantSummary(options) {
  return [RULE_LABELS.deckMode.values[options.deckMode], RULE_LABELS.predictionMode.values[options.predictionMode],
    ...(options.strict ? ['加减预估'] : []), ...(options.foresight ? ['先见之明'] : [])].join(' · ');
}

export function ruleSummary(options) {
  return variantSummary(options) + ' · ' + RULE_LABELS.short.values[options.short];
}

export function estimatedRoundsInfo(options, playerCount) {
  const current = `当前 ${playerCount} 人 · `;
  const wait = '（满 3 人开局）';
  if (options.deckMode === 'mono' && playerCount > 4) {
    return { rounds: null, invalid: true, label: current + '单色限 3–4 人' };
  }
  if (options.short === true) {
    return { rounds: 5, invalid: false, label: current + (playerCount < 3 ? `快速局 5 轮${wait}` : '快速局共 5 轮') };
  }
  if (options.deckMode === 'mono') {
    return { rounds: 12, invalid: false, label: current + (playerCount < 3 ? `单色完整局 12 轮${wait}` : '单色完整局共 12 轮') };
  }
  const rounds = Math.floor(60 / Math.max(3, playerCount));
  return { rounds, invalid: false, label: current + (playerCount < 3 ? `3 人完整局 20 轮${wait}` : `完整局共 ${rounds} 轮`) };
}

export function ruleSetupLockReason(state, isHost, { practice = false, networkReady = true } = {}) {
  if (!isHost) return '仅房主可调整玩法';
  const life = state.lifecycle;
  if ((!practice && !networkReady) || life?.reconnecting) return '连接恢复中，暂不可修改';
  if (life?.continuationVote) return '续赛投票中，暂不可修改';
  if (life?.paused) return '牌局已暂停，暂不可修改';
  return '';
}

export function ruleChipReason(key, value, state) {
  if (key === 'deckMode' && value === 'mono' && state.players.length > 4) return '限 3–4 人';
  if (key === 'strict' && state.options.predictionMode !== 'public') return '需公开预估';
  return '';
}

export function ruleSetupHTML(state, isHost, connection) {
  const marks = { deckMode: 'cards', predictionMode: 'target', strict: 'sort', foresight: 'eye', short: 'clock' };
  const estimate = estimatedRoundsInfo(state.options, state.players.length);
  const lockReason = ruleSetupLockReason(state, isHost, connection);
  const lockNote = lockReason ? `<p class="rules-lock-note" role="note">${lockReason}</p>` : '';
  const field = ([key, values]) => {
    const labels = RULE_LABELS[key];
    return `<fieldset data-rule="${key}"><legend>${icon(marks[key])}${labels.title}</legend><div class="rule-choices">${values.map(value => {
      const checked = state.options[key] === value;
      const reason = ruleChipReason(key, value, state);
      return `<label class="rule-chip${checked ? ' is-selected' : ''}${reason ? ' is-unavailable' : ''}${lockReason ? ' is-readonly' : ''}"><input type="radio" name="${key}" value="${value}" ${checked ? 'checked' : ''} ${lockReason || reason ? 'disabled' : ''}><span>${labels.values[value]}</span>${reason ? `<small class="rule-chip-reason">${reason}</small>` : ''}</label>`;
    }).join('')}</div><p class="rule-hint">${labels.hint}</p></fieldset>`;
  };
  return `<section class="rules-setup" aria-label="整局玩法${isHost ? '，房主选择' : '，由房主选择'}"><header class="salon-card-header rules-card-header"><h2 class="salon-card-title"><span class="ritual-star" aria-hidden="true">◆</span>整局玩法</h2><span class="salon-round-estimate"${estimate.invalid ? ' data-invalid="true"' : ''} role="status">${estimate.label}</span></header>${lockNote}<form id="rules-form"><div class="rule-groups">${field(['short', RULE_CHOICES.short])}<details class="advanced-variants"><summary>进阶变体 ▾ <small>${variantSummary(state.options)}</small></summary>${Object.entries(RULE_SETUP_CHOICES).filter(([key]) => key !== 'short').map(field).join('')}</details></div></form></section>`;
}
