import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { avatarCharacter } from '../graphemes.js';
import { normalizeJoinCode } from '../backend-entry.js';
import { estimatedRoundsInfo, RULE_LABELS, RULE_SETUP_CHOICES, ruleChipReason, ruleSetupLockReason, variantSummary, ruleSummary } from '../rule-ui.js';
import type { UIModel, RoomModel, LobbyPanel, RuleOptions } from './types';
import { TimerSetting } from './timers';
import { Card, Icon, RoomCodeChip } from './primitives';
import { closeModal, ModalFrame } from './modal';

const homeDesktopBackdrop = new URL('../assets/home-study-desktop.webp', import.meta.url).href;
const homePortraitBackdrop = new URL('../assets/home-study-portrait.webp', import.meta.url).href;

/** The existing home composition, with imperative directory/presence islands. */
export function HomeScreen({ model }: { model: UIModel }) {
  const { domestic, busy, nickname, joinOpen, returnRooms, practiceSaved, actions, graphicsTier, sceneFailed } = model;
  const is3D = !sceneFailed && graphicsTier !== 'pure-2d';
  return <main className="home-screen">
    <section className="hero home-scene" aria-label="烛光牌桌">
      <div id="scene-host" className="scene-host" aria-hidden="true" />
      <picture className="home-study-backdrop" aria-hidden="true">
        <source media="(orientation: portrait)" srcSet={homePortraitBackdrop} />
        <img src={homeDesktopBackdrop} alt="" decoding="async" fetchPriority="high" />
      </picture>
      <span className="home-candle-glow" aria-hidden="true" />
      <svg className="study-dial" aria-hidden="true" viewBox="-200 -200 400 400" fill="none" stroke="currentColor" strokeWidth=".75">
        <defs>
          <linearGradient id="study-brass" x2="1" y2=".45">
            <stop stopColor="currentColor" stopOpacity=".3"/>
            <stop offset=".36" stopColor="currentColor"/>
            <stop offset=".62" stopColor="currentColor" stopOpacity=".45"/>
            <stop offset="1" stopColor="currentColor"/>
          </linearGradient>
        </defs>
        <g stroke="url(#study-brass)">
          <circle r="175"/><circle r="170"/><circle r="153"/>
          <circle r="161" pathLength="120" strokeDasharray=".13 .87" strokeWidth="6"/>
          <circle r="161" pathLength="24" strokeDasharray=".03 .97" strokeWidth="14"/>
          <ellipse rx="170" ry="114" transform="rotate(-33)"/>
          <ellipse rx="170" ry="114" transform="rotate(33)"/>
        </g>
        {[0, 90, 180, 270].map(angle => <g key={angle} transform={`rotate(${angle})`}>
          <path d="M0-196 5-181 0-145-5-181Z M0-145V-121"/>
          <path d="M0-190 2-181 0-166-2-181Z" fill="currentColor"/>
          <circle cy="-175" r="3" transform="rotate(45)"/>
        </g>)}
      </svg>
      <div className="hero-cards">
        <Card card={{ kind: 'jester' }} />
        <Card card={{ kind: 'wizard' }} />
        <Card card={{ kind: 'number', suit: 'blue', rank: 13 }} />
      </div>
      <button type="button" id="home-stage-toggle" className="home-stage-toggle"
        aria-pressed={is3D} disabled={sceneFailed} onClick={actions?.toggleHomeStageMode}
        aria-label={sceneFailed ? '纯 2D 舞台，WebGL 不可用' : is3D ? '切换为 2D 静态书房背景' : '切换为 3D 实时书房舞台'}>
        <span data-active={is3D}>3D</span><span className="home-stage-toggle-sep" aria-hidden="true">/</span><span data-active={!is3D}>2D</span>
      </button>
    </section>
    <section className="home-menu" aria-label="主菜单">
      <div className="menu-identity">
        <label htmlFor="nickname">昵称</label>
        {domestic ? <>
          <output id="nickname">{nickname}</output>
          <button type="button" id="random-nickname" onClick={actions?.randomNickname} className="visual-icon-button" aria-label="随机换一个昵称" title="随机换一个昵称" disabled={busy}><Icon name="reconnect" /></button>
        </> : <input id="nickname" maxLength={16} placeholder="请输入昵称" required autoComplete="nickname" value={nickname} onChange={event => actions?.changeNickname(event.currentTarget.value)} />}
      </div>
      <nav className="menu-options" aria-label="开始游戏">
        <button id="create" onClick={actions?.createRoom} className="menu-tile menu-primary" disabled={busy}><Icon name="cards" /><span>创建房间</span></button>
        <button id="join-menu" onClick={actions?.openJoin} className="menu-tile" aria-haspopup="dialog" aria-expanded={joinOpen} aria-controls={joinOpen ? 'join-title' : undefined} disabled={busy}><Icon name="enter" /><span>加入房间</span></button>
        <button id="practice" onClick={() => actions?.startPractice()} className="menu-tile" disabled={busy}><Icon name="target" /><span>单人练习</span></button>
      </nav>
      {busy && !joinOpen && <button id="cancel-connect" onClick={actions?.cancelConnect} className="text-button">取消连接</button>}
      {(returnRooms.length > 0 || practiceSaved) && <nav className="home-recovery" aria-label="恢复牌局">
        <span className="home-recovery-eyebrow"><span className="ritual-star" aria-hidden="true">◆</span>继续上次牌局</span>
        <div className="home-recovery-list">
          {returnRooms.map((recovery, index) => <button type="button" key={`${recovery.room}:${index}`} id={index === 0 ? 'resume-room' : undefined} data-return-room={index} onClick={() => actions?.returnToRoom(index)} className="home-recovery-item" disabled={busy}>
            <b>{recovery.room}</b><small>{recovery.role === 'host' ? '房主' : recovery.role === 'spectator' ? '观战' : '玩家'}</small><span>继续</span>
          </button>)}
          {practiceSaved && <button type="button" id="resume-practice" onClick={actions?.resumePractice} className="home-recovery-item" disabled={busy}><b>单人练习</b><span>恢复</span></button>}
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
  const { actions } = model;
  return <ModalFrame titleId="join-title" onClose={actions?.closeJoin}>
    <button type="button" id="close-join" onClick={closeModal} className="close" aria-label="关闭加入房间">×</button>
    <h2 id="join-title">加入房间</h2>
    <form id="join-form" className="join-room-form" noValidate onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const input = form.querySelector<HTMLInputElement>('#room-input');
      const code = normalizeJoinCode(input?.value ?? model.joinDraft ?? model.roomInput);
      if (input && input.value !== code) input.value = code;
      const nickname = form.querySelector<HTMLInputElement>('#join-nickname')?.value;
      actions?.submitJoin(code, nickname);
    }}>
      {!model.domestic && (model.joinNeedsNickname || !model.nickname.trim()) && <div className="join-nickname-field">
        <label htmlFor="join-nickname">你的昵称 <small>必填</small></label>
        <input id="join-nickname" maxLength={16} placeholder="请输入昵称" required autoComplete="nickname" value={model.nickname} onChange={event => actions?.changeNickname(event.currentTarget.value)} onInvalid={actions?.invalidNickname} disabled={model.busy} aria-describedby="join-status" />
      </div>}
      <label htmlFor="room-input">房间码</label>
      <input id="room-input" data-modal-initial="" placeholder="输入房间码" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={model.joinDraft ?? model.roomInput} onChange={event => actions?.changeRoomCode(event.currentTarget.value)} disabled={model.busy} />
      <p id="join-status" role="status" aria-live="polite">{model.status}</p>
      <button id="join" type="submit" className="primary" disabled={model.busy}>{model.busy ? '正在连接…' : '加入房间'}</button>
      {model.busy && <button id="cancel-connect" onClick={actions?.cancelConnect} type="button" className="text-button">取消连接</button>}
    </form>
  </ModalFrame>;
}

/** Waiting-room heading; persistent room controls are supplied by the shell. */
export function RoomHeading({ model, children }: { model: RoomModel; children?: ReactNode }) {
  const { state, practice, spectating, publicCode, lobbyPanel, actions } = model;
  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, current: LobbyPanel) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const panel = event.key === 'Home' ? 'players' : event.key === 'End' ? 'rules' : current === 'players' ? 'rules' : 'players';
    actions?.selectLobbyPanel(panel);
  }
  return <div className="room-heading">
    <div className="room-identity">
      <span>{practice ? '练习牌桌' : spectating ? '观战房间' : '房间'}</span>
      {!practice && <RoomCodeChip code={publicCode} onCopy={actions?.copyRoomCode}/>}
      <span className="seat-count">{state.players.length} / 6{!practice && ` · ${state.spectatorCount || 0} 人观战`}</span>
    </div>
    <div className="room-buttons">
      {!practice && <button type="button" id="invite" onClick={event => actions?.invite(event.currentTarget)} aria-label="邀请朋友" title="邀请朋友"><Icon name="invite" />邀请朋友</button>}
    </div>
    <nav className="room-tabs" role="tablist" aria-label="房间设置">
      <button type="button" id="room-players-tab" role="tab" data-lobby-panel="players" onClick={() => actions?.selectLobbyPanel('players')} onKeyDown={event => handleTabKey(event, 'players')} aria-controls="room-players-panel" aria-selected={lobbyPanel === 'players'} tabIndex={lobbyPanel === 'players' ? 0 : -1}>玩家入座 <span>{state.players.length} / 6</span></button>
      <button type="button" id="room-rules-tab" role="tab" data-lobby-panel="rules" onClick={() => actions?.selectLobbyPanel('rules')} onKeyDown={event => handleTabKey(event, 'rules')} aria-controls="room-rules-panel" aria-selected={lobbyPanel === 'rules'} tabIndex={lobbyPanel === 'rules' ? 0 : -1}>整局玩法</button>
    </nav>
    <p className="lobby-current" role="status"><Icon name="cards" />{ruleSummary(model.ruleDraft ?? state.options)}</p>
    {children}
  </div>;
}

const ruleMarks = { deckMode: 'cards', predictionMode: 'target', strict: 'sort', foresight: 'eye', short: 'clock' };
type RuleKey = keyof typeof RULE_LABELS;

export function RuleSetup({ model }: { model: RoomModel }) {
  const { state, actions } = model;
  const isHost = model.isHost && !model.spectating;
  const options = model.ruleDraft ?? state.options;
  const estimate = estimatedRoundsInfo(options, state.players.length);
  const lockReason = ruleSetupLockReason(state, isHost, model);
  function field(ruleKey: RuleKey) {
    const labels = RULE_LABELS[ruleKey];
    const valueLabels: Record<string, string> = labels.values;
    return <fieldset key={ruleKey} data-rule={ruleKey}>
      <legend><Icon name={ruleMarks[ruleKey]} />{labels.title}</legend>
      <div className="rule-choices">{RULE_SETUP_CHOICES[ruleKey].map(value => {
        const checked = options[ruleKey] === value;
        const reason = ruleChipReason(ruleKey, value, { ...state, options });
        return <label key={String(value)} className={`rule-chip${checked ? ' is-selected' : ''}${reason ? ' is-unavailable' : ''}${lockReason ? ' is-readonly' : ''}`}>
          <input type="radio" name={ruleKey} value={String(value)} checked={checked} disabled={!!(lockReason || reason)}
            onChange={() => actions?.configureRules(ruleKey, value as RuleOptions[RuleKey])} />
          <span>{valueLabels[String(value)]}</span>
          {reason && <small className="rule-chip-reason">{reason}</small>}
        </label>;
      })}</div>
      <p className="rule-hint">{labels.hint}</p>
    </fieldset>;
  }
  return <section className="rules-setup" aria-label={`整局玩法${isHost ? '，房主选择' : '，由房主选择'}`}>
    <header className="salon-card-header rules-card-header"><h2 className="salon-card-title"><span className="ritual-star" aria-hidden="true">◆</span>整局玩法</h2><span className="salon-round-estimate" data-invalid={estimate.invalid ? 'true' : undefined} role="status">{estimate.label}</span></header>
    {isHost && !lockReason && <small className="rule-sync" role="status">{model.ruleDraft ? '正在同步…' : '已同步'}</small>}
    {lockReason && <p className="rules-lock-note" role="note">{lockReason}</p>}
    <form id="rules-form" onSubmit={event => { event.preventDefault(); if (!lockReason) actions?.startGame(); }}><div className="rule-groups">
      {field('short')}
      <TimerSetting value={options.turnSeconds} disabled={!!lockReason} onChange={value => actions?.configureRules('turnSeconds', value)}/>
      <details className="advanced-variants"><summary>进阶变体 ▾ <small>{variantSummary(options)}</small></summary>
        {(Object.keys(RULE_SETUP_CHOICES) as RuleKey[]).filter(key => key !== 'short').map(field)}
      </details>
    </div></form>
  </section>;
}

export function LobbyScreen({ model }: { model: RoomModel }) {
  const { state, me, domestic, lobbyPanel, preferredBotDifficulty, actions } = model;
  const isHost = model.isHost && !model.spectating;
  const table = useRef<HTMLElement>(null);
  const scroll = useRef<Record<string, number>>({});
  useLayoutEffect(() => { scroll.current = {}; }, [model.roomEpoch]);
  useLayoutEffect(() => { table.current!.scrollTop = scroll.current[lobbyPanel] ?? 0; }, [lobbyPanel, model.roomEpoch]);
  const locked = !!ruleSetupLockReason(state, isHost, model);
  return <main ref={table} className="lobby-table has-rule-setup" data-active-panel={lobbyPanel} onScroll={event => { scroll.current[lobbyPanel] = event.currentTarget.scrollTop; }}>
    <div className="hero lobby-scene" aria-hidden="true"><div id="scene-host" className="scene-host" aria-hidden="true" /><div className="lobby-felt" /></div>
    <div className="lobby-content">
      <section id="room-players-panel" className="lobby-panel" role="tabpanel" tabIndex={0} aria-labelledby="room-players-tab" hidden={lobbyPanel !== 'players'}>
        <header className="salon-card-header"><h2 className="salon-card-title"><span className="ritual-star" aria-hidden="true">◆</span>围桌席位</h2><span className="salon-card-meta">{state.players.length} / 6 席</span></header>
        <div className="seats" aria-label="房间座位">
          {state.players.map((player, index) => <div key={player.id} className={`seat ${player.id === me ? 'my-seat' : ''} ${player.bot ? 'bot-seat' : 'human-seat'} ${!player.online ? 'offline' : ''}`}>
            <div className="avatar" aria-hidden="true">{player.bot ? '✧' : avatarCharacter(player.name)}</div>
            <div className="seat-name"><b title={player.name}>{player.name}</b><small>
              {index === 0 ? '房主' : player.bot ? `${domestic ? '电脑' : '机器人'} · ${player.botDifficulty === 'simple' ? '简单' : '策略'}` : player.online ? '真人' : '真人 · 离线'}{player.id === me ? ' · 你' : ''}
            </small></div>
            {isHost && index > 0 && <button data-remove={player.id} disabled={locked} onClick={event => actions?.removePlayer(player.id, event.currentTarget)} className="text-button" aria-label={`移除${player.bot ? '机器人' : '玩家'} ${player.name}`} title={`移除${player.bot ? '机器人' : '玩家'}`}>×</button>}
          </div>)}
          {Array.from({ length: Math.max(0, 6 - state.players.length) }, (_, index) => isHost
            ? <button type="button" key={`empty:${index}`} className="seat empty seat-add-bot" data-quick-add-bot="" disabled={locked} onClick={() => actions?.addBot(false)} aria-label="点击空位添加陪练机器人"><span className="avatar" aria-hidden="true">＋</span><span className="seat-name"><b>空位</b><small>点击添加陪练</small></span></button>
            : <div key={`empty:${index}`} className="seat empty"><div className="avatar" aria-hidden="true">＋</div><div className="seat-name"><b>空位</b><small>等待入座</small></div></div>)}
        </div>
        {isHost && state.players.length < 6 && <div className="lobby-options bot-controls" role="group" aria-label="添加机器人">
          <label className="sr-only" htmlFor="bot-difficulty">机器人难度</label>
          <select id="bot-difficulty" value={preferredBotDifficulty} onChange={event => actions?.changeBotDifficulty(event.currentTarget.value)}><option value="smart">策略陪练</option><option value="simple">简单陪练</option></select>
          <button type="button" id="addbot" disabled={locked} onClick={() => actions?.addBot(false)}>添加陪练</button>
        </div>}
      </section>
      <section id="room-rules-panel" className="lobby-panel" role="tabpanel" tabIndex={0} aria-labelledby="room-rules-tab" hidden={lobbyPanel !== 'rules'}><RuleSetup model={model} /></section>
    </div>
    <LobbyStart model={model}/>
  </main>;
}

export function LobbyStart({ model }: { model: RoomModel }) {
  const { state, actions } = model;
  const isHost = model.isHost && !model.spectating;
  const options = model.ruleDraft ?? state.options;
  const locked = !!ruleSetupLockReason(state, isHost, model);
  const startHint = state.players.length < 3 ? `还差 ${3 - state.players.length} 人` : state.players.some(player => !player.online) ? '等待玩家重连' : options.deckMode === 'mono' && state.players.length > 4 ? '单色限 3–4 人，请选择标准牌库' : '';
  const online = state.players.every(p => p.online);
  return <div className="lobby-controls lobby-start-dock"><div className="lobby-start">
    {isHost ? <>
      <ul className="readiness-checklist" aria-label="开局检查">
        <li data-ready={state.players.length >= 3}>{state.players.length}/3 满 3 人开局</li>
        <li data-ready={online}>{online ? '全员在线' : '有人离线'}</li>
        <li data-ready={options.deckMode !== 'mono' || state.players.length <= 4}>{options.deckMode === 'mono' ? '单色限 3–4 人' : '标准牌库 · 最多 6 人'}</li>
      </ul>
      {startHint && <span className="start-hint">{startHint}</span>}
      {state.players.length < 3 && <div className="start-quick-actions">
        <button type="button" id="quick-fill-bot" className="start-quick-btn" data-quick-fill-bot="" disabled={locked} onClick={() => actions?.addBot(true)}>一键补齐电脑</button>
      </div>}
      <button id="start" className="primary" disabled={locked || !!startHint} onClick={actions?.startGame}>开始游戏</button>
    </> : <span className="start-hint">等待 {state.players[0]?.name} 开始游戏</span>}
  </div></div>;
}
