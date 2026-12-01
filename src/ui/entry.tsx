import type { ReactNode } from 'react';
import { avatarCharacter } from '../graphemes.js';
import { estimatedRoundsInfo, RULE_LABELS, RULE_SETUP_CHOICES, ruleChipReason, ruleSetupLockReason, ruleSummary } from '../rule-ui.js';
import type { UIModel, RoomModel } from './types';
import { Card, Icon, RoomCodeChip } from './primitives';
import { ModalFrame } from './modal';

/** The existing home composition, with imperative directory/presence islands. */
export function HomeScreen({ model }: { model: UIModel }) {
  const { domestic, busy, nickname, joinOpen, returnRooms, practiceSaved } = model;
  return <main className="home-screen">
    <section className="hero home-scene" aria-label="烛光牌桌">
      <div className="hero-cards">
        <Card card={{ kind: 'number', suit: 'blue', rank: 13 }} />
        <Card card={{ kind: 'wizard' }} />
        <Card card={{ kind: 'number', suit: 'red', rank: 7 }} />
      </div>
    </section>
    <section className="home-menu" aria-label="主菜单">
      <div className="menu-identity">
        <label htmlFor="nickname">昵称</label>
        {domestic ? <>
          <output id="nickname">{nickname}</output>
          <button type="button" id="random-nickname" className="visual-icon-button" aria-label="随机换一个昵称" title="随机换一个昵称" disabled={busy}><Icon name="reconnect" /></button>
        </> : <input id="nickname" maxLength={16} placeholder="请输入昵称" required autoComplete="nickname" defaultValue={nickname} />}
      </div>
      <nav className="menu-options" aria-label="开始游戏">
        <button id="create" className="menu-tile menu-primary" disabled={busy}><Icon name="cards" /><span>创建房间</span></button>
        <button id="join-menu" className="menu-tile" aria-haspopup="dialog" aria-expanded={joinOpen} aria-controls={joinOpen ? 'join-title' : undefined} disabled={busy}><Icon name="enter" /><span>加入房间</span></button>
        <button id="practice" className="menu-tile" disabled={busy}><Icon name="target" /><span>单人练习</span></button>
      </nav>
      {busy && !joinOpen && <button id="cancel-connect" className="text-button">取消连接</button>}
      {(returnRooms.length > 0 || practiceSaved) && <nav className="home-recovery" aria-label="恢复牌局">
        <span className="home-recovery-eyebrow"><span className="ritual-star" aria-hidden="true">◆</span>继续上次牌局</span>
        <div className="home-recovery-list">
          {returnRooms.map((recovery, index) => <button type="button" key={`${recovery.room}:${index}`} id={index === 0 ? 'resume-room' : undefined} data-return-room={index} className="home-recovery-item" disabled={busy}>
            <b>{recovery.room}</b><small>{recovery.role === 'host' ? '房主' : recovery.role === 'spectator' ? '观战' : '玩家'}</small><span>继续 →</span>
          </button>)}
          {practiceSaved && <button type="button" id="resume-practice" className="home-recovery-item" disabled={busy}><b>单人练习</b><span>恢复 →</span></button>}
        </div>
      </nav>}
      <details className="home-directory">
        <summary><span>在线房间 · <span id="home-room-count">—</span></span><span id="online-count" role="status" title="当前网站已连接的浏览器数（含牌局中玩家），同一浏览器多个标签页合并。断网或手机后台挂起时，离线检测可能延迟。" /><Icon name="down" /></summary>
        <aside className="home-room-list" aria-label="在线房间" />
      </details>
    </section>
  </main>;
}

/** Standalone entry dialog; protocol and draft ownership remain in the controller. */
export function JoinRoomModal({ model }: { model: UIModel }) {
  return <ModalFrame titleId="join-title">
    <button type="button" id="close-join" className="close" aria-label="关闭加入房间">×</button>
    <h2 id="join-title">加入房间</h2>
    <form id="join-form" className="join-room-form" noValidate>
      {!model.domestic && (model.joinNeedsNickname || !model.nickname.trim()) && <div className="join-nickname-field">
        <label htmlFor="join-nickname">你的昵称 <small>必填</small></label>
        <input id="join-nickname" maxLength={16} placeholder="请输入昵称" required autoComplete="nickname" defaultValue={model.nickname} disabled={model.busy} aria-describedby="join-status" />
      </div>}
      <label htmlFor="room-input">房间码</label>
      <input id="room-input" data-modal-initial="" placeholder="输入房间码" autoComplete="off" autoCapitalize="characters" spellCheck={false} defaultValue={model.joinDraft ?? model.roomInput} disabled={model.busy} />
      <p id="join-status" role="status" aria-live="polite">{model.status}</p>
      <button id="join" type="submit" className="primary" disabled={model.busy}>{model.busy ? '正在连接…' : '加入房间'}</button>
      {model.busy && <button id="cancel-connect" type="button" className="text-button">取消连接</button>}
    </form>
  </ModalFrame>;
}

/** Waiting-room heading; persistent room controls are supplied by the shell. */
export function RoomHeading({ model, children }: { model: RoomModel; children?: ReactNode }) {
  const { state, practice, spectating, publicCode, lobbyPanel } = model;
  return <div className="room-heading">
    <div className="room-identity">
      <span>{practice ? '练习牌桌' : spectating ? '观战房间' : '房间'}</span>
      {!practice && <RoomCodeChip code={publicCode}/>}
      <span className="seat-count">{state.players.length} / 6{!practice && ` · ${state.spectatorCount || 0} 人观战`}</span>
    </div>
    <div className="room-buttons">
      {!practice && <button type="button" id="invite" aria-label="邀请朋友" title="邀请朋友"><Icon name="invite" />邀请朋友</button>}
    </div>
    <nav className="room-tabs" role="tablist" aria-label="房间设置">
      <button type="button" id="room-players-tab" role="tab" data-lobby-panel="players" aria-controls="room-players-panel" aria-selected={lobbyPanel === 'players'} tabIndex={lobbyPanel === 'players' ? 0 : -1}>玩家入座 <span>{state.players.length} / 6</span></button>
      <button type="button" id="room-rules-tab" role="tab" data-lobby-panel="rules" aria-controls="room-rules-panel" aria-selected={lobbyPanel === 'rules'} tabIndex={lobbyPanel === 'rules' ? 0 : -1}>整局玩法</button>
    </nav>
    <p className="lobby-current" role="status"><Icon name="cards" />{ruleSummary(state.options)}</p>
    {children}
  </div>;
}

const ruleMarks = { deckMode: 'cards', predictionMode: 'target', strict: 'sort', foresight: 'eye', short: 'clock' };
type RuleKey = keyof typeof RULE_LABELS;

export function RuleSetup({ model }: { model: RoomModel }) {
  const { state, isHost } = model;
  const estimate = estimatedRoundsInfo(state.options, state.players.length);
  const lockReason = ruleSetupLockReason(state, isHost, model);
  return <section className="rules-setup" aria-label={`整局玩法${isHost ? '，房主选择' : '，由房主选择'}`}>
    <header className="salon-card-header rules-card-header"><h2 className="salon-card-title"><span className="ritual-star" aria-hidden="true">◆</span>整局玩法</h2><span className="salon-round-estimate" data-invalid={estimate.invalid ? 'true' : undefined} role="status">{estimate.label}</span></header>
    {lockReason && <p className="rules-lock-note" role="note">{lockReason}</p>}
    <form id="rules-form"><div className="rule-groups">
      {Object.entries(RULE_SETUP_CHOICES).map(([key, values]) => {
        const ruleKey = key as RuleKey;
        const labels = RULE_LABELS[ruleKey];
        const valueLabels: Record<string, string> = labels.values;
        // Reconcile the acknowledged option without retaining a rejected draft.
        return <fieldset key={`${key}:${String(state.options[ruleKey])}`} data-rule={key}>
          <legend><Icon name={ruleMarks[ruleKey]} />{labels.title}</legend>
          <div className="rule-choices">{values.map(value => {
            const checked = state.options[ruleKey] === value;
            const reason = ruleChipReason(ruleKey, value, state);
            return <label key={String(value)} className={`rule-chip${checked ? ' is-selected' : ''}${reason ? ' is-unavailable' : ''}${lockReason ? ' is-readonly' : ''}`}>
              <input type="radio" name={key} value={String(value)} defaultChecked={checked} disabled={!!(lockReason || reason)} />
              <span>{valueLabels[String(value)]}</span>
              {reason && <small className="rule-chip-reason">{reason}</small>}
            </label>;
          })}</div>
          <p className="rule-hint">{labels.hint}</p>
        </fieldset>;
      })}
    </div></form>
  </section>;
}

export function LobbyScreen({ model }: { model: RoomModel }) {
  const { state, me, domestic, isHost, lobbyPanel, preferredBotDifficulty } = model;
  return <main className="lobby-table has-rule-setup" data-active-panel={lobbyPanel}>
    <div className="hero lobby-scene" aria-hidden="true"><div className="lobby-felt" /></div>
    <div className="lobby-content">
      <section id="room-players-panel" className="lobby-panel" role="tabpanel" tabIndex={0} aria-labelledby="room-players-tab" hidden={lobbyPanel !== 'players'}>
        <header className="salon-card-header"><h2 className="salon-card-title"><span className="ritual-star" aria-hidden="true">◆</span>围桌席位</h2><span className="salon-card-meta">{state.players.length} / 6 席</span></header>
        <div className="seats" aria-label="房间座位">
          {state.players.map((player, index) => <div key={player.id} className={`seat ${player.id === me ? 'my-seat' : ''} ${player.bot ? 'bot-seat' : 'human-seat'} ${!player.online ? 'offline' : ''}`}>
            <div className="avatar" aria-hidden="true">{player.bot ? '✧' : avatarCharacter(player.name)}</div>
            <div className="seat-name"><b title={player.name}>{player.name}</b><small>
              {index === 0 ? '房主' : player.bot ? `${domestic ? '电脑' : '机器人'} · ${player.botDifficulty === 'simple' ? '简单' : '策略'}` : player.online ? '真人' : '真人 · 离线'}{player.id === me ? ' · 你' : ''}
            </small></div>
            {isHost && index > 0 && <button data-remove={player.id} className="text-button" aria-label={`移除${player.bot ? '机器人' : '玩家'} ${player.name}`} title={`移除${player.bot ? '机器人' : '玩家'}`}>×</button>}
          </div>)}
          {Array.from({ length: Math.max(0, 6 - state.players.length) }, (_, index) => isHost
            ? <button type="button" key={`empty:${index}`} className="seat empty seat-add-bot" data-quick-add-bot="" aria-label="点击空位添加陪练机器人"><span className="avatar" aria-hidden="true">＋</span><span className="seat-name"><b>空位</b><small>点击添加陪练</small></span></button>
            : <div key={`empty:${index}`} className="seat empty"><div className="avatar" aria-hidden="true">＋</div><div className="seat-name"><b>空位</b><small>等待入座</small></div></div>)}
        </div>
        {isHost && state.players.length < 6 && <div className="lobby-options bot-controls" role="group" aria-label="添加机器人">
          <label className="sr-only" htmlFor="bot-difficulty">机器人难度</label>
          <select id="bot-difficulty" defaultValue={preferredBotDifficulty}><option value="smart">策略陪练</option><option value="simple">简单陪练</option></select>
          <button id="addbot" type="button">＋ 添加机器人</button>
        </div>}
      </section>
      <section id="room-rules-panel" className="lobby-panel" role="tabpanel" tabIndex={0} aria-labelledby="room-rules-tab" hidden={lobbyPanel !== 'rules'}><RuleSetup model={model} /></section>
    </div>
  </main>;
}

export function LobbyStart({ model }: { model: RoomModel }) {
  const { state, isHost, practice } = model;
  const startHint = state.players.length < 3 ? `还差 ${3 - state.players.length} 人` : state.players.some(player => !player.online) ? '等待玩家重连' : state.options.deckMode === 'mono' && state.players.length > 4 ? '单色限 3–4 人，请选择标准牌库' : '';
  return <div className="lobby-controls"><div className="lobby-start">
    {isHost ? <>
      {startHint && <span className="start-hint">{startHint}</span>}
      {state.players.length < 3 && <div className="start-quick-actions">
        <button type="button" className="start-quick-btn" data-quick-fill-bot="">＋ 补机器人</button>
        {!practice && <button type="button" className="start-quick-btn" data-quick-invite="">复制邀请</button>}
      </div>}
      <button id="start" className="primary" disabled={!!startHint}>开始游戏</button>
    </> : <span className="start-hint">等待 {state.players[0]?.name} 开始游戏</span>}
  </div></div>;
}
