import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { HomeScreen, JoinRoomModal, RoomHeading, LobbyScreen } from './entry';
import { deriveTableViewModel } from './view-model';
import { FinishedShell } from './settlement';
import { TableScreen, HandTools } from './table';
import { RulesModal } from './rules-modal';
import { QuickSettings, RulesButton, LobbyOperations, GameToolbar, TableControls, GameMenu, Lifecycle, LobbyNavigation, RoomConfirmation, ContinuationModal, ContinuationResume } from './chrome';
import { useUIModel, publish, patchDraft } from './store';
import type { UIModel, RoomModel } from './types';

function Interface() {
  const model = useUIModel(), room = model as RoomModel;
  const vm = deriveTableViewModel(model);
  const lobby = vm.phaseShell === 'lobby';
  const screen = !model.state ? 'home' : lobby ? 'lobby' : 'game';
  return <>
    {!vm.finishedShell && <LobbyNavigation model={model}/>}
    <div className="page" key={screen} data-screen-node={screen} data-phase-shell={vm.phaseShell}>
      {(!model.state || lobby) && <header className={`topbar ${!model.state ? 'home-tools' : ''}`}>
        {!model.state && <div className="home-brand"><h1>巫师牌</h1><small>{model.domestic ? '国内站' : '海外站'}</small></div>}
        {lobby && <a className="brand" href={location.pathname}><span className="brand-icon">✦</span><span>巫师牌<small>WIZARD / FRIENDS TABLE</small></span></a>}
        <div className="top-actions">
          {model.state && !model.domestic && <button type="button" className="text-button" data-safety-notice="" onClick={event => model.actions?.showSafetyNotice(event.currentTarget)}>隐私 / 举报</button>}
          {!model.state && <RulesButton actions={model.actions}/>}<QuickSettings model={model}/>
        </div>
        {lobby && !model.domestic && <span className="control-host" data-chat-host=""/>}
      </header>}
      {!model.state ? <HomeScreen model={model}/> : null}
      {model.state && (lobby ? <>
        <RoomHeading model={room}><LobbyOperations model={room}/><Lifecycle model={room} vm={vm}/><ContinuationResume model={room}/></RoomHeading><LobbyScreen model={room}/>
      </> : <>
        <TableScreen model={room} vm={vm}>
          {vm.finishedShell && <FinishedShell model={room} vm={vm}/>}
        </TableScreen>
        {vm.finishedShell
          ? <nav className="settlement-tools" aria-label="终局工具"><TableControls model={room}/></nav>
          : <GameToolbar model={room}/>}
        {vm.showHand && <HandTools model={room}/>}
        <GameMenu model={room}/><Lifecycle model={room} vm={vm}/>
      </>)}
      {model.spectating && <div className="spectator-banner">观战中 · 仅公开信息 · {model.state?.spectatorCount || 0} 人观战</div>}
    </div>
    <div id="notice" className="notice" role="status" aria-live="polite">{model.status}</div>
    {!model.state && model.joinOpen && !model.rulesOpen && <JoinRoomModal model={model}/>}
    {model.rulesOpen && <RulesModal onClose={model.actions?.closeRules}/>}
    {model.confirmation && <RoomConfirmation key={model.confirmation.id} confirmation={model.confirmation} actions={model.actions}/>}
    {model.state && <ContinuationModal model={room}/>}
  </>;
}

let root: ReturnType<typeof createRoot> | undefined;
/** Synchronous boundary lets retained scene/layout adapters observe committed DOM. */
export function renderUI(model: UIModel) {
  if (root) {
    flushSync(() => publish(model));
    return;
  }
  publish(model);
  const initialRoot = createRoot(document.getElementById('app')!);
  root = initialRoot;
  flushSync(() => initialRoot.render(<Interface/>));
}
export function updateUIDraft(patch: Partial<UIModel>, { sync = false } = {}) {
  if (sync) flushSync(() => patchDraft(patch));
  else patchDraft(patch);
}
