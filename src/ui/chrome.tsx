import { Deadline, TimerSetting } from './timers';
import type { TableViewModel } from './view-model';
import { closeModal, ModalFrame } from './modal';
import { parseLastTrick } from '../last-trick.js';
import { Icon, IconButton, RoomCodeChip } from './primitives';
import type { UIModel, RoomModel, UIActions } from './types';

function RoomOperations({model}: {model: RoomModel}) {
  const {state, isHost, spectating, actions} = model;
  const pauseIcon = state.lifecycle?.paused ? 'play' : 'pause';
  const pauseLabel = state.lifecycle?.paused ? '继续对局' : '暂停对局';
  return <nav className="room-operations" aria-label="房间操作">
    {state.phase === 'lobby' && isHost && !spectating && <button type="button" id="room-pause" onClick={actions?.togglePause} className="visual-icon-button" aria-label={pauseLabel} title={pauseLabel}><Icon name={pauseIcon}/></button>}
    {state.phase !== 'lobby' && !model.practice && <button type="button" id="invite" onClick={event => actions?.invite(event.currentTarget)} aria-label="邀请朋友" title="邀请朋友"><Icon name="invite"/>邀请朋友</button>}
    {state.phase !== 'finished' && <button type="button" id="leave" onClick={event => actions?.leave(event.currentTarget)} className="text-button" aria-label="退出房间" title="退出房间"><Icon name="exit"/>退出房间</button>}
    {isHost && !spectating && <button id="room-dissolve" onClick={event => actions?.dissolve(event.currentTarget)} className="danger">解散房间</button>}
  </nav>;
}
export function LobbyOperations({model}: {model: RoomModel}) { return <RoomOperations model={model}/>; }
const graphicsLabels = { 'standard-3d': '◇ 标准 3D', 'smooth-3d': '◇ 流畅 3D', 'pure-2d': '◇ 纯 2D' };
function SettingsContents({model}: {model: UIModel}) {
  const graphics = graphicsLabels[model.sceneFailed ? 'pure-2d' : model.graphicsTier ?? 'standard-3d'];
  return <>
    {!model.state && !model.domestic && <button type="button" className="text-button" data-safety-notice="" onClick={event => model.actions?.showSafetyNotice(event.currentTarget)}>隐私 / 举报</button>}
    {!model.state && <TimerSetting practice value={model.practiceSeconds} onChange={seconds => model.actions?.changePracticeSeconds(seconds)}/>}
    <button type="button" id="graphics" disabled={model.sceneFailed} onClick={model.actions?.toggleGraphics}
      aria-label={model.sceneFailed ? '纯 2D，WebGL 不可用' : `切换画质，当前${graphics.slice(2)}`}
      className="text-button graphics-toggle">{graphics}</button>
    <span className="control-host" data-music-host=""/>
    <button id="trump-motion" onClick={model.actions?.toggleTrumpMotion} className="text-button">主牌动画</button>
    <button type="button" id="quick-play" onClick={model.actions?.toggleQuickPlay} aria-pressed={model.quickPlay}>快捷出牌：{model.quickPlay ? '开' : '关'}</button>
    <button type="button" id="turn-sound" onClick={model.actions?.toggleTurnSound} aria-pressed={model.turnSound}>牌桌音效：{model.turnSound ? '开' : '关'}</button>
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
      {!model.domestic && !model.spectating && <span className="control-host" data-rename-host=""/>}
    </div>
  </details>;
}
export function GameToolbar({model}: {model: RoomModel}) {
  return <nav className="game-toolbar" aria-label="对局工具">
    {parseLastTrick(model.state, model.me) && <IconButton id="last-trick-toggle" onClick={model.actions?.toggleLastTrick}
      name="history" label="回看上一墩" aria-expanded={model.lastTrickOpen} aria-controls="last-trick-panel" />}
    <TableControls model={model}/>
    <ContinuationResume model={model}/>
  </nav>;
}
export function TableControls({model}: {model: RoomModel}) {
  return <>
    <IconButton id="table-scores" onClick={model.actions?.toggleScores} name="scores" label="记分簿" aria-controls="table-score-panel" aria-expanded={model.scoresOpen}/>
    {!model.domestic && <span className="control-host" data-chat-host=""/>}
    <IconButton id="table-menu" onClick={model.actions?.toggleTableMenu} name="menu" label="菜单与设置" aria-controls="table-menu-panel" aria-expanded={model.menuOpen}/>
  </>;
}
export function GameMenu({model}: {model: RoomModel}) {
  return <section id="table-menu-panel" className="table-menu-panel" aria-label="菜单与设置" hidden={!model.menuOpen}>
    <header className="table-menu-header">
      {!model.practice && <RoomCodeChip code={model.publicCode} onCopy={model.actions?.copyRoomCode}/>}
      {model.isHost && !model.spectating && <button type="button" id="room-pause" onClick={model.actions?.togglePause}>{model.state.lifecycle?.paused ? '继续对局' : '暂停对局'}</button>}
      <IconButton id="close-table-menu" name="close" label="关闭菜单" onClick={model.actions?.closeTableMenu}/>
    </header>
    <div className="menu-preferences">
      <SettingsContents model={model}/>
      {!model.spectating && model.state.phase !== 'finished' && <button id="hand-sort" onClick={model.actions?.toggleHandSort}>手牌排序 · {model.handSort === 'suit' ? '花色' : '点数'}</button>}
      {!model.domestic && !model.spectating && <span className="control-host" data-rename-host=""/>}
      <RulesButton showLabel actions={model.actions}/>
    </div>
    <RoomOperations model={model}/>
  </section>;
}
export function Lifecycle({model, vm}: {model: RoomModel; vm: TableViewModel}) {
  const { freezeReason, canHostResume } = vm.interactionState;
  const connection = freezeReason === 'disconnected' ? '网络已断开' : freezeReason === 'reconnecting' ? '正在恢复连接，同步牌局与计时…' : '';
  const life = model.state.lifecycle || {}, vote = life.continuationVote;
  const intervention = life.disconnectIntervention;
  const absent = model.state.players.filter(p => intervention?.playerIds.includes(p.id)).map(p => p.name).join('、');
  const deadline = life.retentionDeadline ? new Date(life.retentionDeadline).toLocaleString('zh-CN', {hour12:false}) : null;
  return <>
    {(connection || intervention || life.paused || life.hostOffline || life.closeAfterRound) && <div className="lifecycle-banner" role="status">
      {connection && <span>{connection}</span>}
      {intervention && !life.paused && <><span>{absent} 离线 · 等待重连或房主处理</span>
        {model.isHost && !model.spectating && model.networkReady && <>
          <button type="button" id="resolve-disconnected" className="primary" onClick={model.actions?.resolveDisconnected}>代为执行默认动作</button>
          <button type="button" id="pause-wait" onClick={model.actions?.togglePause}>暂停等待</button>
        </>}
      </>}
      {canHostResume && <button type="button" id="banner-resume" className="primary" onClick={model.actions?.togglePause}>继续对局</button>}
      {life.paused && <span>已暂停 · {life.pauseReason || (life.hostOffline ? '房主离线' : '房主主动暂停')}</span>}
      {life.hostOffline && !life.paused && <span>房主离线 · 牌局进度已保留</span>}
      {life.closeAfterRound && <span>仅完成当前轮，结果确认后关闭</span>}
      {(deadline || life.paused) && <small>{deadline ? `${life.paused && !life.hostOffline ? '本次暂停再次离线仍沿用截止' : '保留截止'} ${deadline}` : model.practice ? '离开后原浏览器保留 10 分钟' : '房主在线时不因闲置过期'}{deadline && life.hostOffline && !vote && !life.closeAfterRound && <> · <Deadline id="retention-countdown" deadline={life.retentionDeadline}/>；到期符合条件时发起 60 秒续赛投票，否则关闭</>}</small>}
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
    <p>{vote.accepted.length} / {vote.voters.length} 已同意 · <Deadline id="continuation-countdown" deadline={vote.deadline}/></p>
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
