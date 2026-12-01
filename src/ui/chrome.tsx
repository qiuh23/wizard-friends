import { closeModal, ModalFrame } from './modal';
import { ruleSummary } from '../rule-ui.js';
import { winnerReason } from '../table-summary.js';
import { Icon, IconButton, RoomCodeChip } from './primitives';
import type { UIModel, RoomModel, UIActions } from './types';

function RoomOperations({model, toolbar = false}: {model: RoomModel; toolbar?: boolean}) {
  const {state, isHost, spectating, actions} = model;
  const pauseIcon = state.lifecycle?.paused ? 'play' : 'pause';
  const pauseLabel = state.lifecycle?.paused ? '继续对局' : '暂停对局';
  if (toolbar) return isHost && !spectating ? <IconButton id="room-pause" onClick={actions?.togglePause} name={pauseIcon} label={pauseLabel}>{pauseLabel}</IconButton> : null;
  return <nav className="room-operations" aria-label="房间操作">
    {state.phase === 'lobby' && isHost && !spectating && <button type="button" id="room-pause" onClick={actions?.togglePause} className="visual-icon-button" aria-label={pauseLabel} title={pauseLabel}><Icon name={pauseIcon}/></button>}
    {state.phase !== 'lobby' && !model.practice && <button type="button" id="invite" onClick={event => actions?.invite(event.currentTarget)} aria-label="邀请朋友" title="邀请朋友"><Icon name="invite"/>邀请朋友</button>}
    <button type="button" id="leave" onClick={event => actions?.leave(event.currentTarget)} className="text-button" aria-label="退出房间" title="退出房间"><Icon name="exit"/>退出房间</button>
    {isHost && !spectating && <button id="room-dissolve" onClick={event => actions?.dissolve(event.currentTarget)} className="danger">解散房间</button>}
  </nav>;
}
export function LobbyOperations({model}: {model: RoomModel}) { return <RoomOperations model={model}/>; }
function SettingsContents({model}: {model: UIModel}) {
  return <>
    {!model.state && !model.domestic && <button type="button" className="text-button" data-safety-notice="" onClick={event => model.actions?.showSafetyNotice(event.currentTarget)}>隐私 / 举报</button>}
    <button id="graphics" onClick={model.actions?.toggleGraphics} className="text-button graphics-toggle">◇ 3D 质感</button>
    <span className="control-host" data-music-host=""/>
    <button id="trump-motion" onClick={model.actions?.toggleTrumpMotion} className="text-button">主牌动画</button>
    <button type="button" id="quick-play" onClick={model.actions?.toggleQuickPlay} aria-pressed={model.quickPlay}>快捷出牌：{model.quickPlay ? '开' : '关'}</button>
    <button id="turn-sound" onClick={model.actions?.toggleTurnSound}>行动提示音：{model.turnSound ? '开' : '关'}</button>
    <span className="landscape-control" data-landscape-control=""><button type="button" data-screen-direction="" aria-pressed="false">横屏</button><small className="landscape-help" data-landscape-help="" role="status" aria-live="polite" hidden/></span>
  </>;
}
export function RulesButton({showLabel = false, actions}: {showLabel?: boolean; actions?: UIActions}) {
  return <button type="button" className={`text-button${showLabel ? '' : ' visual-icon-button'}`} id="rules" onClick={event => actions?.openRules(event.currentTarget)} aria-label="玩法规则" title="玩法规则"><Icon name="rules"/>{showLabel && '玩法规则'}</button>;
}
export function QuickSettings({model}: {model: UIModel}) {
  return <details id="quick-settings" open={model.settingsOpen} onToggle={event => model.actions?.changeSettings(event.currentTarget.open)}>
    <summary aria-label="设置" title="设置"><Icon name="settings"/></summary>
    <div className="settings-content"><button type="button" id="close-settings" onClick={event => {
      const settings = event.currentTarget.closest('details');
      model.actions?.changeSettings(false);
      settings?.querySelector('summary')?.focus();
    }} className="visual-icon-button settings-close" aria-label="关闭设置" title="关闭设置"><Icon name="close"/></button>
      <SettingsContents model={model}/>{model.state && <RulesButton showLabel actions={model.actions}/>}
      <span className="control-host" data-rename-host=""/>
    </div>
  </details>;
}
export function GameToolbar({model}: {model: RoomModel}) {
  return <nav className="game-toolbar" aria-label="对局工具">
    {(!model.practice || model.continuationMinimized) && <div className="game-room-controls">
      {!model.practice && <RoomCodeChip code={model.publicCode} onCopy={model.actions?.copyRoomCode}/>}
      <ContinuationResume model={model}/>
    </div>}
    <span className="control-host" data-chat-host=""/><RoomOperations model={model} toolbar/>
    <IconButton id="table-scores" onClick={model.actions?.toggleScores} name="scores" label="计分表与玩家信息" aria-controls="table-score-panel" aria-expanded={model.scoresOpen}>记分</IconButton>
    <IconButton id="table-menu" onClick={model.actions?.toggleTableMenu} name="menu" label="菜单与设置" aria-controls="table-menu-panel" aria-expanded={model.menuOpen}>菜单</IconButton>
  </nav>;
}
export function GameMenu({model}: {model: RoomModel}) {
  const reason = winnerReason(model.state.trick, model.state.trump, model.state.options.deckMode);
  return <section id="table-menu-panel" className="table-menu-panel" aria-label="菜单与设置" hidden={!model.menuOpen}>
    <button type="button" id="close-table-menu" onClick={model.actions?.closeTableMenu} aria-label="关闭" title="关闭">×</button>
    {model.practice && <p>离线练习</p>}
    <p className="menu-result-info">预测命中：20 + 10 × 实赢；未中：每差 1 墩扣 10 分。轮末自动发牌，离线时等待重连。</p>
    {reason && <p>{reason}</p>}<p className="current-rules">{ruleSummary(model.state.options)}</p>
    <RulesButton showLabel actions={model.actions}/><SettingsContents model={model}/>
    <span className="control-host" data-rename-host=""/><RoomOperations model={model}/>
  </section>;
}
export function Lifecycle({model}: {model: RoomModel}) {
  const life = model.state.lifecycle || {}, vote = life.continuationVote;
  const deadline = life.retentionDeadline ? new Date(life.retentionDeadline).toLocaleString('zh-CN', {hour12:false}) : null;
  return <>
    {(life.paused || life.hostOffline || life.closeAfterRound) && <div className="lifecycle-banner" role="status">
      {life.paused ? `已暂停 · ${life.pauseReason || '房主主动暂停'}` : life.hostOffline ? '房主离线 · 牌局进度已保留' : ''}{life.closeAfterRound && ' · 仅完成当前轮，结果确认后关闭'}
      <small>{deadline ? `${life.paused && !life.hostOffline ? '本次暂停再次离线仍沿用截止' : '保留截止'} ${deadline}` : model.practice ? '离开后原浏览器保留 10 分钟' : '房主在线时不因闲置过期'}{deadline && life.hostOffline && !vote && !life.closeAfterRound && <> · <span id="retention-countdown" role="timer"/>；到期符合条件时发起 60 秒续赛投票，否则关闭</>}</small>
    </div>}
  </>;
}

export function ContinuationResume({model}: {model: RoomModel}) {
  if (!model.continuationMinimized || !model.state.lifecycle?.continuationVote) return null;
  return <button type="button" id="continue-resume" onClick={model.actions?.resumeContinuation} className="primary" aria-haspopup="dialog">继续投票</button>;
}

export function ContinuationModal({model}: {model: RoomModel}) {
  const vote = model.state.lifecycle?.continuationVote;
  if (!vote || model.continuationMinimized) return null;
  return <ModalFrame titleId="continuation-title" className="continuation-panel" onClose={model.actions?.minimizeContinuation}>
    <button type="button" className="close" id="close-continuation" onClick={closeModal} aria-label="暂收续赛投票">×</button>
    <h2 id="continuation-title">到期续赛投票</h2>
    <p>房间保留时间已到。全体在线真人同意后，仅完成当前轮。任一拒绝或 60 秒未全员确认即关闭。</p>
    <p>{vote.accepted.length} / {vote.voters.length} 已同意 · <span id="continuation-countdown" role="timer"/></p>
    {vote.voters.includes(model.me) ? <><button type="button" id="continue-no" onClick={() => model.actions?.voteContinuation(false)} disabled={vote.accepted.includes(model.me)}>拒绝并关闭</button><button type="button" id="continue-yes" onClick={() => model.actions?.voteContinuation(true)} className="primary" disabled={vote.accepted.includes(model.me)}>{vote.accepted.includes(model.me) ? '已同意，等待其他人' : '同意完成本轮'}</button></> : <p>等待投票结果</p>}
    <button type="button" id="continue-minimize" onClick={closeModal} data-modal-initial="">暂收看盘面</button>
  </ModalFrame>;
}

/** One shared return affordance; departure and recovery stay in the controller. */
export function LobbyNavigation({model}: {model: UIModel}) {
  return <header className="lobby-return-header" aria-label="游戏大厅导航"><a className="lobby-return-button visual-icon-button" href={model.lobbyURL} data-lobby-navigation="" onClick={event => {
    if (!model.actions) return;
    event.preventDefault();
    model.actions.returnToLobby(event.currentTarget);
  }} aria-label="返回游戏大厅" title="返回游戏大厅" aria-disabled={model.busy && !model.state || undefined}><Icon name="back"/><span className="lobby-family-mark" aria-hidden="true"><i/><i/><i/><i/></span></a></header>;
}
export function RoomConfirmation({confirmation, actions}: {confirmation: NonNullable<UIModel['confirmation']>; actions?: UIActions}) {
  const {id, title, message} = confirmation;
  return <ModalFrame titleId={`${id}-title`} onClose={actions?.closeConfirmation}>
    <button type="button" className="close" id={`close-${id}`} onClick={closeModal} aria-label={`取消${title}`}>×</button>
    <h2 id={`${id}-title`}>{title}？</h2>
    <p>{message}</p>
    <div className="lobby-return-actions"><button type="button" id={`cancel-${id}`} onClick={closeModal} data-modal-initial="">留在这里</button><button type="button" id={`confirm-${id}`} onClick={actions?.confirmRoomAction} className="primary">{title}</button></div>
  </ModalFrame>;
}
