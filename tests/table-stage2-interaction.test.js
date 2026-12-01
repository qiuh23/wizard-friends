import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import postcss from 'postcss';
import { autoSelectedCard, playBlockedReason, isSwipe, isUpwardPlaySwipe } from '../src/hand-model.js';
import { FloatingLayers, containsEvent } from '../src/floating-layers.js';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
function between(start, end) {
  const first = main.indexOf(start), last = main.indexOf(end, first);
  assert.ok(first >= 0 && last > first);
  return main.slice(first, last);
}
function handFixture() {
  const captures = [];
  const card = {dataset:{card:'a'},closest:()=>card,setPointerCapture:id=>captures.push(id)};
  const hand = {dataset:{},classList:{contains:()=>false}};
  const nodes = {'.hand':hand,'#hand-collapse':{},'.hand-section':{},'#quick-play':{}};
  const prefs = new Map(), sent = [];
  const ctx = { $:key=>nodes[key], localStore:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v)},
    document:{body:{dataset:{}}},
    playBlockedReason, isSwipe, isUpwardPlaySwipe, autoSelectedCard, me:'me', spectating:false, practice:false,
    networkReady:true, handExpanded:false, handCollapsed:false, gridScroll:0, handScroll:0,
    pendingPlay:null,pendingBid:null,pendingTrump:null, selectedCard:null,selectionAuto:false,selectionContext:'',pendingContext:()=>'turn',
    state:{phase:'play',players:[{id:'me',hand:[{id:'a'},{id:'b'}]}],turn:0,legal:['a']},
    refreshSelection(){},refreshHand(){}, updateUIDraft(){}, uuidV4:()=>String(sent.length+1),
    send(action,id){ sent.push({action,id});return true; },
  };
  runInNewContext(between('let quickPlay =','let pendingBid') + between("  $('#quick-play').onclick","  $('#turn-sound').onclick") +
    between('function submitPlay(', 'function refreshForesightSort(') + '\nbindHand();',ctx);
  const click = (target = card)=>hand.onclick({target,detail:1});
  return { ctx,nodes,sent,prefs,click,card,captures,
    swipe(dx,dy,{cancel=false,pointerType='touch'}={}) {
      const pointer = (x,y)=>({pointerType,pointerId:1,isPrimary:true,button:0,clientX:x,clientY:y,target:card});
      hand.onpointerdown(pointer(100,100));
      hand.onpointermove(pointer(100+dx,100+dy));
      if (cancel) hand.onpointercancel(pointer(100+dx,100+dy));
      hand.onpointerup(pointer(100+dx,100+dy));
      click();
    },
    confirm() { nodes['.hand-section'].onclick({target:{closest:()=>true}}); },
  };
}

test('the default shortcut submits a repeated selection once; disabling it persists and leaves confirmation usable', () => {
  const f = handFixture();
  f.click(); assert.equal(f.ctx.selectedCard,'a'); assert.equal(f.sent.length,0);
  f.click(); f.click(); f.confirm(); assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].action.card,'a'); assert.equal(f.sent[0].id,f.ctx.pendingPlay.requestId);
  f.ctx.pendingPlay = null;
  f.nodes['#quick-play'].onclick();
  assert.equal(f.prefs.get('wizard-quick-play'),'false');
  assert.equal(f.ctx.document.body.dataset.quickPlay,'false');
  f.click(); f.swipe(0,-60); assert.equal(f.sent.length,1);
  assert.deepEqual(f.captures,[]);
  f.confirm(); assert.equal(f.sent.length,2);
  f.nodes['#quick-play'].onclick(); assert.equal(f.prefs.get('wizard-quick-play'),'true');
});

test('upward quick play tracks only selected legal touch cards and ignores the click even on send failure', () => {
  const f = handFixture();
  f.swipe(0,-60); assert.equal(f.ctx.selectedCard,null);
  f.click();
  f.swipe(0,-60,{pointerType:'mouse'});
  f.swipe(0,-60,{pointerType:'pen'});
  f.ctx.state.legal = ['b']; f.swipe(0,-60);
  assert.equal(f.sent.length,0); assert.deepEqual(f.captures,[]);
  f.ctx.state.legal = ['a']; f.ctx.send = (action,id)=>{ f.sent.push({action,id}); return false; };
  f.swipe(60,-10); f.swipe(0,-60,{cancel:true});
  assert.equal(f.sent.length,0); assert.deepEqual(f.captures,[1,1]);
  f.nodes['.hand'].classList.contains = name=>name==='hand-grid';
  f.card.setPointerCapture = () => { throw Error('pointer no longer active'); };
  f.swipe(5,-60); assert.equal(f.sent.length,1); assert.equal(f.ctx.pendingPlay,null);
  delete f.card.setPointerCapture;
  f.swipe(5,-60); assert.equal(f.sent.length,2);
});

const preselect = between('  const context = pendingContext();','  if (pendingBid &&');
const preselectTurn = f => runInNewContext(`{${preselect}}`,f.ctx);

test('the first click on an auto-selected card confirms selection and only the next click quick-plays', () => {
  const f = handFixture();
  preselectTurn(f);
  assert.equal(f.ctx.selectedCard,'a'); assert.equal(f.ctx.selectionAuto,true);
  f.swipe(0,-60);
  assert.equal(f.sent.length,0); assert.equal(f.ctx.selectionAuto,true); assert.deepEqual(f.captures,[]);
  f.click(); assert.equal(f.sent.length,0); assert.equal(f.ctx.selectionAuto,false);
  f.click(); assert.equal(f.sent.length,1);
  const explicit = handFixture();
  preselectTurn(explicit);
  explicit.confirm(); assert.equal(explicit.sent.length,1);
  const changed = handFixture();
  preselectTurn(changed);
  changed.click({closest:()=>({dataset:{card:'b'}})});
  assert.equal(changed.ctx.selectedCard,'b'); assert.equal(changed.ctx.selectionAuto,false);
  assert.equal(changed.sent.length,0);
});

test('new actionable turn preselects without sending; collapse clears selection and blocks a stale confirmation', () => {
  const f = handFixture();
  preselectTurn(f);
  assert.equal(f.ctx.selectedCard,'a'); assert.equal(f.sent.length,0);
  f.nodes['#hand-collapse'].onclick(); assert.equal(f.ctx.selectedCard,null);
  assert.equal(f.ctx.selectionAuto,false);
  runInNewContext("submitPlay('a');",f.ctx); f.confirm(); assert.equal(f.sent.length,0);
  f.nodes['#hand-collapse'].onclick();
  preselectTurn(f); assert.equal(f.ctx.selectedCard,null);
  f.click(); f.ctx.networkReady = false; f.confirm(); assert.equal(f.sent.length,0);
});

test('bid zero and trump have independent request locks and ignore unrelated error replies', () => {
  for (const type of ['bid','trump']) {
    const button = {dataset:{bid:'0',trump:'red'}};
    const state = {phase:type,canBid:true,bids:[0],turn:0,players:[{id:'me'}]};
    const sent = [];
    const ctx = { state, me:'me', pendingBid:null,pendingTrump:null,pendingPlay:null,pendingSettlement:null,
      notify(){}, render(){}, updateUIDraft(){}, uuidV4:()=>String(sent.length+1),pendingContext:()=>'current',
      document:{querySelectorAll:sel=>sel.includes(type)?[button]:[]},
      send(action,id){sent.push({action,id});return true;},
    };
    runInNewContext(between("  document.querySelectorAll('[data-bid]').forEach(button", "  $('#next')"),ctx);
    button.onclick(); button.onclick(); assert.equal(sent.length,1);
    assert.equal(type==='bid'?ctx.pendingBid.value:ctx.pendingTrump.suit,type==='bid'?0:'red');
    const error = between("      if (msg?.type === 'error')", "      if (msg?.type === 'removed')");
    ctx.msg={type:'error',requestId:'stale'}; runInNewContext(error,ctx); button.onclick(); assert.equal(sent.length,1);
    ctx.msg.requestId=sent[0].id; runInNewContext(error,ctx); button.onclick(); assert.equal(sent.length,2);
  }
});

test('last-trick dismissal consumes the first Escape and restores focus; a second Escape clears selection', () => {
  const handlers = {}, nodes = {}, doc = { addEventListener(key,fn){(handlers[key]??=[]).push(fn);},querySelectorAll:()=>[] };
  for (const id of ['#last-trick-toggle','#last-trick-panel','#close-last-trick','#table-menu','#close-table-menu','#table-scores','.close-scores']) {
    nodes[id]={focus(){doc.activeElement=this;}};
  }
  const ctx = { $:key=>nodes[key], document:doc, FloatingLayers,containsEvent, social:{},
    detailsLayer:id=>({id,isOpen:()=>false,contains:()=>false}),domestic:true,menuOpen:false,scoresOpen:false,
    scoreSource:null,lastTrickOpen:false,selectedCard:'a',selectionAuto:true,pendingPlay:null,confirmation:null,state:{},rulesOpen:false,
    modalIsOpen:()=>false, selectionPointer:null,refreshSelection(){},updateUIDraft(){} };
  runInNewContext(between('function setupGameHUD()', 'function saveName(')+
    between('const floatingLayers =','const music =')+'\nsetupGameHUD();',ctx);
  const esc = ()=>{const e={key:'Escape',preventDefault(){this.defaultPrevented=true;}};handlers.keydown.forEach(fn=>fn(e));};
  nodes['#last-trick-toggle'].onclick();
  assert.equal(ctx.lastTrickOpen,true); assert.equal(doc.activeElement,nodes['#close-last-trick']);
  esc(); assert.equal(ctx.lastTrickOpen,false); assert.equal(ctx.selectedCard,'a'); assert.equal(doc.activeElement,nodes['#last-trick-toggle']);
  esc(); assert.equal(ctx.selectedCard,null); assert.equal(ctx.selectionAuto,false);
  for (const flag of ['pendingPlay','confirmation','rulesOpen']) {
    ctx.selectedCard='a'; ctx.selectionAuto=true; ctx[flag]=true;
    esc(); assert.equal(ctx.selectedCard,'a'); assert.equal(ctx.selectionAuto,true);
    ctx[flag]=false;
  }
  ctx.modalIsOpen=()=>true;
  esc(); assert.equal(ctx.selectedCard,'a');
  ctx.modalIsOpen=()=>false;
  nodes['#last-trick-toggle'].onclick(); handlers.click[0]({button:0,target:{}}); assert.equal(ctx.lastTrickOpen,false);
  nodes['#last-trick-toggle'].onclick(); nodes['#table-menu'].onclick(); assert.equal(ctx.lastTrickOpen,false);
  assert.equal(ctx.menuOpen,true);
});

test('an open last-trick panel restores scroll and focus to the replacement DOM', () => {
  const previousClose = {id:'close-last-trick'};
  const nextClose = {id:'close-last-trick',focus(options){ assert.equal(options.preventScroll,true); doc.activeElement=this; }};
  const previous = {scrollTop:132,contains:node=>node===previousClose};
  const next = {scrollTop:0,contains:node=>node===nextClose};
  const doc = {activeElement:previousClose,getElementById:id=>id===nextClose.id ? nextClose : undefined};
  let panel = previous;
  const ctx = { $:()=>panel, document:doc, lastTrickOpen:true, disposeBidControls(){},uiModel(){}, bindCommon(){},
    renderUI(){panel=next;doc.activeElement=null;} };
  const renderPeek = `{${between("  const previousPeek =", "  if ($('.lobby-table'))")}}`;
  runInNewContext(renderPeek,ctx);
  assert.equal(next.scrollTop,132);
  assert.equal(doc.activeElement,nextClose);
  panel=previous; next.scrollTop=0; ctx.lastTrickOpen=false;
  runInNewContext(renderPeek,ctx);
  assert.equal(next.scrollTop,0); assert.equal(doc.activeElement,null);
});

test('strip overlay can fit the seven-column grid and portrait round-end peek moves away from the chips', () => {
  const css = postcss.parse(readFileSync(new URL('../src/table-stage2.css',import.meta.url),'utf8'));
  function styles(selector, media) {
    const values = {};
    css.walkRules(rule => {
      if (rule.selector === selector && (!media || rule.parent.params === media)) {
        rule.walkDecls(d => { values[d.prop] = d.value; });
      }
    });
    return values;
  }
  const strip = 'body[data-screen="game"][data-table-layout="strip"]';
  assert.equal(styles(strip+':is([data-phase="bid"], [data-phase="trump"]) .action-panel:is(.bid-phase-bid, .bid-phase-trump):not(.settlement-panel)')['min-width'],'0');
  const dock = strip+'.hand-expanded:is([data-phase="bid"], [data-phase="trump"])';
  assert.equal(styles(dock)['--strip-bid-dock'],'clamp(220px, 34vw, 312px)');
  assert.equal(styles(dock+' .action-panel:is(.bid-phase-bid, .bid-phase-trump):not(.settlement-panel)').width,'var(--strip-bid-dock)');
  assert.match(styles(dock+' .hand-section.expanded').width,/100vw - 158px - var\(--strip-bid-dock\) - 24px/);
  const overlay = styles(strip+':is([data-phase="bid"], [data-phase="trump"]) .action-panel.bid-phase-bid:not(.settlement-panel):has(.bid-workbench[data-strip-expanded="true"])');
  assert.equal(overlay.left,'50%'); assert.equal(overlay.top,'50%');
  assert.equal(overlay['max-width'],'calc(100vw - 24px)'); assert.equal(overlay['max-height'],'calc(100dvh - 80px)');
  assert.equal(overlay['z-index'],'var(--z-menu)');
  const stripCard = strip+' .hand-section:not(.expanded) .hand.hand-strip:not(.desktop-fan) .card';
  assert.equal(styles(stripCard)['margin-left'],'-4px');
  assert.equal(styles(stripCard+':first-child')['margin-left'],'0');
  assert.equal(styles(stripCard+'[data-suit-break="true"]')['margin-left'],'8px');
  const portrait = styles('body[data-screen="game"]:is([data-phase="roundEnd"], [data-phase="finished"]) .last-trick-anchor',
    '(max-width: 850px) and (orientation: portrait)');
  assert.equal(portrait.top,'calc(max(8px, env(safe-area-inset-top)) + 52px)');
  assert.equal(portrait.right,'max(10px, env(safe-area-inset-right))');
  assert.equal(portrait.bottom,'auto'); assert.equal(portrait.left,'auto');
  assert.equal(styles('body[data-screen="game"][data-quick-play="true"] .hand.hand-grid[data-swipe-ready="true"] .card.selected.playable')['touch-action'],'none');
});
