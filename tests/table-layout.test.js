import test from 'node:test';
import assert from 'node:assert/strict';
import { updateTableLayout } from '../src/table-layout-dom.js';
import { openCardSlot, playedCardSlots, playedCardLink, tableLayoutMode, stripCardSlots, compactCardSlots, shortSeatName, tablePlaySlots, playedCardFootprint, adaptiveTablePlaySlots, fallbackTablePlaySlots, availableTableRegions, tableLayoutFits, computeTableZones, tableOverlayReserve, tableRect } from '../src/table-layout.js';

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

test('four zones remain disjoint inside safe bounds and the visual viewport', () => {
  const input = {
    left: 12, top: 20, width: 390, height: 800, phase: 'play', handExpanded: true,
    safeArea: { left: 8, right: 10, top: 10, bottom: 14 }, headerBottom: 104,
    feltBounds: tableRect(26, 92, 380, 710), actionRect: tableRect(182, 615, 380, 660),
    handRect: tableRect(22, 542, 380, 774),
  };
  const normal = computeTableZones(input);
  const visualViewport = { width: 370, height: 670, offsetLeft: 22, offsetTop: 32 };
  const keyboard = computeTableZones({ ...input, visualViewport });
  assert.equal(keyboard.keyboardInset, 118);
  assert.ok(keyboard.overlayBottom >= keyboard.keyboardInset);
  assert.ok(keyboard.maxOverlayHeight < normal.maxOverlayHeight);
  for (const layout of [normal, keyboard]) {
    const { headerRect, stageRect, actionRect, handRect } = layout;
    const rects = [headerRect, stageRect, actionRect, handRect];
    for (const [index, rect] of rects.entries()) {
      assert.ok(rect.width > 0 && rect.height > 0);
      assert.ok(rect.left >= 20 && rect.right <= 392);
      assert.ok(rect.top >= 30 && rect.bottom <= 806 - layout.keyboardInset);
      for (const other of rects.slice(index + 1)) assert.ok(!overlaps(rect, other));
    }
    assert.ok(stageRect.top >= headerRect.bottom);
    assert.ok(stageRect.bottom <= Math.min(actionRect.top, handRect.top, input.feltBounds.bottom));
    assert.equal(stageRect.left, input.feltBounds.left);
    assert.equal(stageRect.right, input.feltBounds.right);
  }
});

test('spectator banner and public activity are explicit obstacles without reserving a private hand', () => {
  const spectatorBannerRect = tableRect(0, 596, 390, 640);
  const spectatorActivityRect = tableRect(16, 488, 374, 592);
  const obstacle = tableRect(0, 130, 48, 160);
  const zones = computeTableZones({
    width: 390, height: 640, phase: 'play', spectating: true, handExpanded: true,
    spectatorBannerRect, spectatorActivityRect, obstacles: [obstacle],
    docks: [spectatorActivityRect, tableRect(0, 0, 0, 0)],
  });
  assert.equal(zones.handRect.height, 0);
  assert.deepEqual(zones.stageObstacles, [obstacle, spectatorActivityRect, spectatorBannerRect]);
  assert.ok(zones.stageRect.bottom <= spectatorActivityRect.top);
});

test('mobile popovers leave 22 pixels above the protected status dock', () => {
  const ownStatusRect = tableRect(10, 660, 106, 702);
  const zones = computeTableZones({
    width: 390, height: 844, phase: 'play', ownStatusRect, handRect: tableRect(0, 710, 390, 844),
  });
  assert.equal(844 - zones.overlayBottom, ownStatusRect.top - 22);
});

test('central trick reserves readable, nonoverlapping destinations for every supported seat before any play', () => {
  for (const [width,height,strip,preferred,minimum] of [[1440,900,false,112,100],[390,844,false,86,74],[360,640,false,80,56],[844,390,true,86,62],[568,320,true,62,44]]) {
    const area={left:10,right:width-10,top:strip?82:width>850?158:height<700?154:194,bottom:height-(strip?104:width>850?280:height<700?210:320)};
    for(let count=3;count<=6;count++) {
      const seats=Array.from({length:count},(_,i)=>({id:`p${i}`}));
      const layout=tablePlaySlots(area,seats,preferred,strip);
      assert.ok(layout,`${width}×${height}/${count}`);assert.ok(layout.width>=minimum,`${width}×${height}/${count}: ${layout.width}`);
      assert.equal(layout.slots.size,count);
      const boxes=[...layout.slots.values()].map(s=>s.rect);
      for(const [i,r] of boxes.entries()) {
        assert.ok(r.left>=area.left&&r.right<=area.right&&r.top>=area.top&&r.bottom<=area.bottom);
        for(const b of boxes.slice(i+1))assert.ok(r.right<=b.left||r.left>=b.right||r.bottom<=b.top||r.top>=b.bottom);
      }
      // Slots are derived from the complete seat list, never the current trick.
      assert.deepEqual(tablePlaySlots(area,seats,preferred,strip),layout);
    }
  }
});

test('container height selects the same compact mode on either side of 850px', () => {
  for (const [width,height] of [[568,320],[667,375],[844,390],[932,430],[844,300]]) assert.equal(tableLayoutMode(width,height),'strip');
  for (const [width,height] of [[1440,900],[390,844]]) assert.equal(tableLayoutMode(width,height),'ring');
  assert.equal(tableLayoutMode(360,640),'portrait-grid');
});

test('a short portrait chooses columns from available face size and reserves all six owners', () => {
  const area={left:10,right:350,top:154,bottom:430};
  const seats=Array.from({length:6},(_,i)=>({id:`p${i}`}));
  const layout=compactCardSlots(area,seats,62);
  assert.ok(layout.width>=50);
  for(const slot of layout.slots.values())assert.ok(slot.rect.top>=area.top&&slot.rect.bottom<=area.bottom);
});

test('short landscape reserves six fixed slots including owner and maximum emphasis before any play', () => {
  const area={left:10,right:834,top:82,bottom:212};
  const seats=Array.from({length:6},(_,i)=>({id:`p${i}`}));
  const layout=stripCardSlots(area,seats,56);
  assert.ok(layout.width>=48);
  for (const [i,seat] of seats.entries()) {
    const slot=layout.slots.get(seat.id);
    assert.ok(slot.rect.top>=area.top&&slot.rect.bottom<=area.bottom+3);
    assert.ok(slot.rect.left>=area.left&&slot.rect.right<=area.right);
    assert.ok(slot.rect.right-slot.rect.left>layout.width*1.15+6);
    if(i)assert.ok(layout.slots.get(seats[i-1].id).rect.right<slot.rect.left);
  }
  assert.notEqual(shortSeatName('青山学徒-长昵称',1),shortSeatName('青山旅人-长昵称',2));
  assert.equal(shortSeatName('某某',0,true),'1 你');
});

test('short owner labels keep everyday nicknames and the complete fallback number', () => {
  assert.equal(shortSeatName('小林', 1), '2 小林');
  assert.equal(shortSeatName('牌友2', 2), '3 牌友2');
  assert.equal(shortSeatName('牌友123', 3), '4 牌友123');
  assert.notEqual(shortSeatName('牌友2', 1), shortSeatName('牌友3', 1));
});

test('trump yields to an opposite seat and never leaves the available table', () => {
  const area = {left:8,right:382,top:64,bottom:410};
  const seats = [{left:158,right:232,top:140,bottom:210},{left:20,right:92,top:275,bottom:345}];
  const slot = openCardSlot(area,seats,74,111,{x:195,y:180});
  assert.ok(slot);
  const rect = {left:slot.x-37,right:slot.x+37,top:slot.y-55.5,bottom:slot.y+55.5};
  assert.ok(rect.left>=area.left && rect.right<=area.right && rect.top>=area.top && rect.bottom<=area.bottom);
  for (const seat of seats) assert.ok(rect.right<=seat.left-8 || rect.left>=seat.right+8 || rect.bottom<=seat.top-8 || rect.top>=seat.bottom+8);
});
test('trump has no physical slot when a foresight panel occupies the available area', () => {
  const area = {left:8,right:382,top:64,bottom:150};
  assert.equal(openCardSlot(area,[area],74,111,{x:195,y:100}),null);
});

test('played cards reserve distinct destinations between every avatar and the trump', () => {
  const area={left:8,right:836,top:8,bottom:382};
  const seats=[{id:'self',x:30,y:330},{id:'left',x:152,y:100},{id:'right',x:692,y:100}];
  const center={x:422,y:220};
  const obstacles=[{left:110,right:195,top:77,bottom:144},{left:650,right:734,top:77,bottom:144},
    {left:384,right:460,top:163,bottom:277},{left:8,right:160,top:310,bottom:382}];
  const layout=playedCardSlots(area,seats,center,obstacles,70);
  assert.equal(layout.width,70);
  assert.equal(layout.slots.size,seats.length);
  const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  const reserved=[];
  for(const seat of seats) {
    const slot=layout.slots.get(seat.id),dx=center.x-seat.x,dy=center.y-seat.y;
    const t=((slot.x-seat.x)*dx+(slot.y-seat.y)*dy)/(dx*dx+dy*dy);
    assert.ok(t>0&&t<1);
    assert.ok(slot.rect.left>=area.left&&slot.rect.right<=area.right&&slot.rect.top>=area.top&&slot.rect.bottom<=area.bottom);
    for(const obstacle of [...obstacles,...reserved])assert.ok(!overlap(slot.rect,obstacle));
    reserved.push(slot.rect);
  }
});

test('played-card sizing shrinks to fit and reports a completely obstructed playfield', () => {
  const seats=[{id:'left',x:0,y:100},{id:'right',x:300,y:100}],center={x:150,y:100};
  const area={left:10,right:290,top:30,bottom:170};
  const layout=playedCardSlots(area,seats,center,[],118);
  assert.ok(layout&&layout.width<118&&layout.width>=40);
  assert.equal(playedCardSlots(area,seats,center,[area],118),null);
});

test('six narrow-landscape cards cannot occupy another avatar sector even when that space is empty', () => {
  const center={x:333.5,y:212.265625},area={left:8,right:659,top:8,bottom:367};
  const seats=[{id:'p0',self:true,x:30,y:341},{id:'p1',x:63,y:165.328125},
    {id:'p2',x:153.40625,y:75.546875},{id:'p3',x:333.5,y:47.421875},
    {id:'p4',x:513.578125,y:75.546875},{id:'p5',x:604,y:165.328125}];
  const obstacles=seats.slice(1).map(s=>({left:s.x-36,right:s.x+36,top:s.y-22,bottom:s.y+47}));
  const trump={left:295.5,right:371.5,top:155.265625,bottom:269.265625};
  obstacles.push(trump,{left:8,right:153,top:319,bottom:363},{left:168,right:659,top:285.828125,bottom:359},
    {left:513,right:657,top:8,bottom:52},{left:12,right:141.125,top:10,bottom:29});
  assert.equal(playedCardSlots(area,seats,center,obstacles,36),null,'the large central trump leaves no honest top-seat slot');
  const smallerTrump={left:center.x-15.2,right:center.x+15.2,top:center.y-22.8,bottom:center.y+22.8};
  obstacles[obstacles.indexOf(trump)]=smallerTrump;
  const layout=playedCardSlots(area,seats,center,obstacles,36);
  assert.ok(layout);assert.equal(layout.slots.size,6);
  const own=layout.slots.get('p0');
  assert.ok(own.y>center.y);
  assert.ok(own.rect.right<smallerTrump.left||own.rect.left>smallerTrump.right||own.rect.top>smallerTrump.bottom);
  for(const seat of seats){
    const slot=layout.slots.get(seat.id),face={x:slot.x-center.x,y:slot.y-10-center.y};
    const alignment=source=>(face.x*(source.x-center.x)+face.y*(source.y-center.y))/Math.hypot(source.x-center.x,source.y-center.y);
    for(const other of seats.filter(other=>other.id!==seat.id))assert.ok(alignment(seat)>alignment(other),'card stays in its own avatar direction');
    assert.ok(slot.rect.right<=smallerTrump.left||slot.rect.left>=smallerTrump.right||slot.rect.bottom<=smallerTrump.top||slot.rect.top>=smallerTrump.bottom);
  }
});

test('ownership links stop before the player and card rectangles and omit a gap too short to draw', () => {
  const source={x:20,y:20},player={left:10,right:30,top:10,bottom:30};
  const link=playedCardLink(source,player,{left:60,right:80,top:10,bottom:30});
  for(const [key,value]of Object.entries({x1:34,y1:20,x2:56,y2:20}))assert.ok(Math.abs(link[key]-value)<1e-9);
  assert.equal(playedCardLink(source,player,{left:34,right:54,top:10,bottom:30}),null);
});

test('a leading card can grow on a small portrait table without changing ownership or overlapping seats', () => {
  const seats=[{id:'p1',x:44,y:315.117},{id:'p2',x:91.125,y:184.742},
    {id:'p3',x:268.859,y:184.742},{id:'p4',x:316,y:315.117},{id:'p0',self:true,x:32,y:470}];
  const center={x:180,y:325.805};
  const obstacles=seats.filter(seat=>!seat.self).map(seat=>({left:seat.x-36,right:seat.x+36,top:seat.y-22,bottom:seat.y+46.797}));
  obstacles.push({left:10,right:350,top:448,bottom:492},{left:117,right:243,top:516,bottom:632},
    {left:206,right:350,top:8,bottom:52},{left:14,right:148,top:12,bottom:31},
    {left:161.203,right:198.797,top:297.609,bottom:354});
  const layout=playedCardSlots({left:8,right:352,top:8,bottom:632},seats,center,obstacles,36,1.06);
  assert.ok(layout); assert.equal(layout.slots.size,5);
  for(const seat of seats){
    const slot=layout.slots.get(seat.id),face={x:slot.x-center.x,y:slot.y-10-center.y};
    const alignment=source=>(face.x*(source.x-center.x)+face.y*(source.y-center.y))/Math.hypot(source.x-center.x,source.y-center.y);
    for(const other of seats.filter(other=>other.id!==seat.id))assert.ok(alignment(seat)>alignment(other));
    for(const rect of [...obstacles,...[...layout.slots].filter(([id])=>id!==seat.id).map(([,other])=>other.rect)]){
      assert.ok(slot.rect.right<=rect.left||slot.rect.left>=rect.right||slot.rect.bottom<=rect.top||slot.rect.top>=rect.bottom);
    }
  }
});


test('mobile cards use the measured free region and seat count, not the old 86px cap', () => {
  for (const [width,height] of [[300,300],[370,350],[410,430],[700,180],[824,210]]) {
    const area={left:0,right:width,top:0,bottom:height};
    for(let count=3;count<=6;count++) {
      const seats=Array.from({length:count},(_,i)=>({id:`p${i}`}));
      const layout=adaptiveTablePlaySlots(area,seats);
      assert.ok(layout,`${width}×${height}/${count}`);
      assert.equal(layout.slots.size,count);assert.ok(tableLayoutFits(layout,area));
      const boxes=[...layout.slots.values()].map(s=>s.rect);
      for(const [i,r]of boxes.entries())for(const b of boxes.slice(i+1))
        assert.ok(r.right+4<=b.left||r.left-4>=b.right||r.bottom+4<=b.top||r.top-4>=b.bottom);
      assert.deepEqual(layout,adaptiveTablePlaySlots(area,seats),'play count/leader never enters geometry');
    }
  }
  const area={left:10,right:380,top:180,bottom:540};
  const seats=Array.from({length:4},(_,i)=>({id:`p${i}`}));
  assert.ok(adaptiveTablePlaySlots(area,seats).width>=98,'four-person portrait uses two columns instead of a cramped three-card row');
  assert.ok(adaptiveTablePlaySlots(area,seats.slice(0,3)).width>86,'three players fill more of available felt');
});

test('hand, enlarged seat hit targets, forecasts, controls and other cards remain unobscured', () => {
  const area={left:8,right:836,top:70,bottom:382};
  const obstacles=[{left:8,right:153,top:225,bottom:382}, // own status
    {left:164,right:650,top:286,bottom:382}, // hand
    {left:650,right:836,top:238,bottom:382}, // confirmation/tools
    {left:200,right:280,top:70,bottom:128}]; // actual seat button
  for(let count=3;count<=6;count++) {
    const seats=Array.from({length:count},(_,i)=>({id:`p${i}`}));
    const layout=adaptiveTablePlaySlots(area,seats,obstacles);
    assert.ok(layout);assert.ok(tableLayoutFits(layout,area,obstacles));
    assert.ok(layout.width>=55);
    assert.equal(tableLayoutFits(layout,area,[...obstacles,[...layout.slots.values()][0].rect]),false);
  }
  assert.deepEqual(availableTableRegions(area,[area]),[]);
  assert.equal(adaptiveTablePlaySlots(area,[{id:'a'},{id:'b'},{id:'c'}],[area]),null);
});

test('compact fallback fits six readable, separate slots on narrow portrait and short landscape', () => {
  const seats = Array.from({ length: 6 }, (_, index) => ({ id: `p${index}` }));
  for (const [width, height, top, bottom, expectedRows] of [
    [320, 568, 145, 401, 2],
    [568, 320, 110, 230, 1],
    [844, 300, 116, 212, 1],
  ]) {
    const area = { left: 10, right: width - 10, top, bottom };
    const strip = tableLayoutMode(width, height) === 'strip';
    assert.equal(adaptiveTablePlaySlots(area, seats, [area]), null);
    const fallback = fallbackTablePlaySlots(area, seats, strip);
    assert.equal(fallback.fallback, true);
    assert.ok(fallback.width >= 22 && fallback.width <= 56);
    assert.equal(fallback.slotWidth, Math.max(36, Math.ceil(fallback.width * 1.14)));
    assert.equal(fallback.slotHeight, Math.ceil(fallback.width * 1.5 + 32));
    assert.equal(fallback.slots.size, 6);
    assert.ok(tableLayoutFits(fallback, area));
    assert.deepEqual([...fallback.slots.keys()], seats.map(seat => seat.id));
    assert.deepEqual(fallback, fallbackTablePlaySlots(area, seats, strip));
    const slots = [...fallback.slots.values()];
    assert.equal(new Set(slots.map(({ y }) => y)).size, expectedRows);
    if (strip) assert.ok(slots.every(({ x }, index) => !index || x > slots[index - 1].x));
    for (const [i, slot] of slots.entries()) {
      assert.equal(slot.angle, 0);
      assert.ok(slot.x !== (area.left + area.right) / 2 || slot.y !== (top + bottom) / 2);
      for (const { rect } of slots.slice(i + 1)) {
        assert.ok(slot.rect.right < rect.left || slot.rect.left > rect.right ||
          slot.rect.bottom < rect.top || slot.rect.top > rect.bottom);
      }
    }
  }
});

test('fallback uses the remaining area center when the obstacle solver leaves less than a slot band', () => {
  const seats = Array.from({ length: 6 }, (_, index) => ({ id: `p${index}` }));
  const area = { left: 110, right: 210, top: 250, bottom: 310 };
  const layout = fallbackTablePlaySlots(area, seats);
  const slots = [...layout.slots.values()];
  assert.ok(tableLayoutFits(layout, { left: 0, right: 320, top: 0, bottom: 568 }));
  assert.equal(slots.reduce((sum, slot) => sum + slot.x, 0) / seats.length, 160);
  assert.equal(slots.reduce((sum, slot) => sum + slot.y, 0) / seats.length, 280);
});

test('the DOM fallback writes shared card anchors and absolute owner labels for a rotated viewer', t => {
  const tableBounds = { left: 0, top: 0, right: 320, bottom: 568, width: 320, height: 568 };
  const node = (dataset = {}) => {
    const style = new Map();
    return {
      dataset, style: { getPropertyValue: name => style.get(name), setProperty: (name, value) => style.set(name, value) },
      classList: { contains: () => false }, getBoundingClientRect: () => tableBounds,
      getAttribute: () => null, setAttribute() {},
    };
  };
  const players = ['青山', '飞马', '云舒', '星河', '冬青', '白鹿'].map((name, index) => ({ id: `p${index}`, name }));
  const labels = players.map(() => ({ textContent: 'old label' }));
  const cards = players.map((player, index) => {
    const card = node({ player: player.id, cardId: `c${index}` });
    const face = { offsetLeft: 8, offsetTop: 0, offsetWidth: 30, offsetHeight: 45 };
    card.querySelector = selector => selector === '.card' ? face : labels[index];
    card.getBoundingClientRect = () => ({
      left: parseFloat(card.style.getPropertyValue('--play-x')) - 23,
      top: parseFloat(card.style.getPropertyValue('--play-y')) - 39,
    });
    return card;
  });
  const played = node(), table = node(), links = node(), body = node();
  played.querySelector = () => links;
  played.querySelectorAll = () => cards;
  table.querySelector = () => null;
  table.querySelectorAll = selector => selector === '.played' ? cards : [...cards, ...labels, links];
  const installed = {
    document: {
      body,
      querySelector: selector => ({ '.table': table, '.played-cards': played })[selector] ?? null,
      querySelectorAll: selector => selector === '.played' ? cards : [],
    },
    window: { innerWidth: 320, innerHeight: 568 },
    getComputedStyle: () => ({ paddingLeft: '10px', paddingRight: '10px', paddingTop: '0', paddingBottom: '0' }),
  };
  for (const [name, value] of Object.entries(installed)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  const state = { phase: 'trickEnd', round: 2, completedTricks: 1, players, trick: cards };
  updateTableLayout({
    state, me: 'p2', tableMotion: { setEmphasisScale() {} },
    feltBounds: () => ({ left: 100, right: 220, top: 200, bottom: 258 }),
  });
  assert.equal(played.dataset.layout, 'fallback');
  for (const prop of ['--played-width', '--played-slot-width', '--played-slot-height']) {
    assert.match(played.style.getPropertyValue(prop), /^\d+px$/);
  }
  const positions = cards.map(card => {
    const x = parseFloat(card.style.getPropertyValue('--play-x'));
    const y = parseFloat(card.style.getPropertyValue('--play-y'));
    assert.ok(x > 0 && x < 320 && y > 0 && y < 568);
    assert.equal(card.style.getPropertyValue('--table-angle'), '0deg');
    return `${x}:${y}`;
  });
  assert.equal(new Set(positions).size, 6);
  assert.deepEqual(labels.map(label => label.textContent), ['1 青山', '2 飞马', '3 你', '4 星河', '5 冬青', '6 白鹿']);
});

test('the DOM preserves ring ownership, measures empty spectator activity, and keeps geometry continuous across mode changes', t => {
  let wrote = false, nodeReads = new Map();
  const node = (bounds, { dataset = {}, children = {}, classes = [], textContent = '' } = {}) => {
    const properties = new Map();
    const element = {
      dataset, textContent, classList: { contains: name => classes.includes(name) },
      querySelector: selector => children[selector] ?? null,
      getBoundingClientRect() {
        assert.ok(!wrote, 'geometry must be read before the first layout write');
        const count = (nodeReads.get(element) ?? 0) + 1;
        nodeReads.set(element, count);
        assert.equal(count, 1, 'each element is measured only once');
        return bounds;
      },
      style: { getPropertyValue: name => properties.get(name), setProperty(name, value) { wrote = true; properties.set(name, value); } },
    };
    return element;
  };
  const install = (name, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]);
  };
  install('window', {});
  install('document', {});
  install('getComputedStyle', () => {
    assert.ok(!wrote, 'computed style must be read before writing');
    return {};
  });

  function render(width, height, spectating = false, count = 6, withHUD = false) {
    wrote = false;
    nodeReads = new Map();
    const players = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `牌友${i}` }));
    const bounds = tableRect(0, 0, width, height);
    const table = node(bounds);
    const body = node(bounds);
    const seats = players.filter((_, i) => i > 0 || spectating).map(({ id }) => node(tableRect(20, 80, 80, 134), { dataset: { player: id } }));
    const cards = players.map(({ id }, i) => node(null, {
      dataset: { cardId: `c${i}`, player: id },
      children: { '.card': node(null), '.played-name': {} },
      classes: i === 1 ? ['winner'] : [],
    }));
    table.querySelectorAll = selector => selector === '.played' ? cards : [];
    const played = node(null, { children: { '.played-links': { getAttribute: () => null, setAttribute() { wrote = true; } } } });
    const spectatorBanner = node(tableRect(0, height - 38, width, height), { textContent: '观战中' });
    const activityBounds = tableRect(16, height - 155, width - 16, height - 44);
    const spectatorActivity = node(activityBounds, { children: { ol: { textContent: '' } } });
    const hand = node(tableRect(10, height - 130, width - 10, height - 20));
    const hud = withHUD ? {
      '.north-badge': node(tableRect(width / 2 - 100, 10, width / 2 + 100, 44)),
      '.game-toolbar': node(tableRect(width - 162, 9, width - 8, 43)),
      '.play-confirm': node(tableRect(width / 2 - 72, height - 182, width / 2 + 72, height - 138)),
    } : {};
    Object.assign(document, {
      body,
      querySelector: selector => ({
        ...hud, '.table': table, '.played-cards': played,
        '.spectator-banner': spectating ? spectatorBanner : null, '.spectator-activity': spectating ? spectatorActivity : null,
        '.hand-section': spectating ? null : hand,
      })[selector] ?? null,
      querySelectorAll: selector => selector === '.opponents [data-player]' ? seats : [],
    });
    Object.assign(window, { innerWidth: width, innerHeight: height });
    let snapshot;
    const options = {
      state: { phase: 'play', round: 3, completedTricks: 2, players, trick: cards }, me: spectating ? null : 'p0', spectating,
      tableMotion: { setEmphasisScale() {} }, onLayoutSnapshot: value => { snapshot = value; },
      playOrigins: new Map([['c0', { x: .5, y: .9 }]]),
    };
    assert.equal(updateTableLayout(options), true);
    for (const [id, anchor] of snapshot.cards) {
      assert.equal(anchor.x, anchor.slot.x);
      assert.equal(anchor.y, anchor.slot.rect.top + 4 + snapshot.layout.width * .67);
      assert.equal(anchor.height, snapshot.layout.width * 1.5);
      assert.equal(anchor.node.style.getPropertyValue('--winner-dx'), `${anchor.offsets[2]}px`);
      if (id === 'c0') assert.equal(anchor.offsets[0], .5 * width - anchor.x);
    }
    assert.equal(body.style.getPropertyValue('--zone-stage-bottom'), `${snapshot.zones.stageRect.bottom}px`);
    assert.equal(cards.some(card => nodeReads.has(card)), false);
    if (spectating) {
      assert.equal(nodeReads.get(spectatorBanner), 1);
      assert.equal(nodeReads.get(spectatorActivity), 1);
      assert.deepEqual(snapshot.zones.stageObstacles, [tableRect(0, height - 38, width, height), activityBounds]);
    }
    wrote = false;
    nodeReads = new Map();
    assert.equal(updateTableLayout(options), true, 'the next read acknowledges the new CSS mode');
    wrote = false;
    nodeReads = new Map();
    assert.equal(updateTableLayout(options), false);
    assert.equal(wrote, false);
    return snapshot;
  }

  for (const [width, height, mode] of [[900, 540, 'strip'], [844, 541, 'strip'], [844, 600, 'strip'], [390, 700, 'portrait-grid']]) {
    const before = render(width, height), after = render(width, height + 1);
    assert.equal(before.zones.mode, mode);
    assert.equal(after.zones.mode, height < 600 ? 'strip' : 'ring');
    assert.ok(Math.abs(tableOverlayReserve(width, height + 1) - tableOverlayReserve(width, height)) < 2);
    assert.ok(Math.abs(after.zones.stageRect.height - before.zones.stageRect.height) < 4);
    assert.ok(Math.abs(after.layout.width - before.layout.width) < 4);
    assert.equal(after.cards.size, 6);
    for (const [id, a] of before.layout.slots) {
      const b = after.layout.slots.get(id);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 8);
    }
    for (const [id, a] of before.seats) {
      const b = after.seats.get(id);
      assert.ok(Math.abs(a.width - b.width) < 2);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 8);
    }
  }
  for (const height of [541, 600]) {
    const { zones, seats, layout, cards } = render(844, height, false, 6, true);
    assert.equal(zones.mode, 'strip');
    assert.equal(cards.size, 6);
    const boxes = [zones.headerRect, zones.actionRect, zones.handRect,
      ...[...seats.values()].map(seat => seat.rect), ...[...layout.slots.values()].map(slot => slot.rect)];
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) assert.ok(a && b && !overlaps(a, b), JSON.stringify({ height, a, b }));
    }
  }
  const ring = render(850, 650, false, 3);
  assert.equal(ring.zones.mode, 'ring');
  const { layout } = ring;
  const [viewer, left, right] = [...layout.slots.values()];
  assert.equal(viewer.x, 425);
  assert.ok(left.x < viewer.x && viewer.x < right.x);
  assert.ok(left.y < viewer.y && right.y < viewer.y);
  const { slotWidth, slotHeight } = playedCardFootprint(layout.width);
  assert.equal(layout.slotWidth, slotWidth);
  assert.equal(layout.slotHeight, slotHeight);
  assert.equal(viewer.rect.right - viewer.rect.left, slotWidth);
  assert.equal(viewer.rect.bottom - viewer.rect.top, slotHeight);
  const spectator = render(390, 640, true);
  assert.equal(spectator.cards.size, 6);
  assert.equal(spectator.seats.size, 6);
  for (const rect of [...spectator.seats.values()].map(seat => seat.rect).concat([...spectator.layout.slots.values()].map(slot => slot.rect))) {
    for (const obstacle of spectator.zones.stageObstacles) assert.ok(!overlaps(rect, obstacle));
  }
});

test('physical cards consume current snapshot geometry without accessing the played DOM or canvas bounds', async t => {
  const media = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => media ? Object.defineProperty(globalThis, 'matchMedia', media) : delete globalThis.matchMedia);
  const { TableScene } = await import('../src/table-scene.js');
  const { frameTableCamera } = await import('../src/rendering/table-framing.mjs');
  const THREE = await import('three');
  const width = 900, height = 541, left = 8, top = 4;
  const camera = new THREE.PerspectiveCamera();
  frameTableCamera(camera, width, height);
  const canvasRect = { left, top, width, height };
  let domReads = 0;
  const table = { querySelector() { domReads++; return null; } };
  const canvas = { getBoundingClientRect() { domReads++; return canvasRect; } };
  const host = { closest: () => table };
  const group = new THREE.Group();
  group.userData = { player: 0, target: new THREE.Vector3() };
  const scene = {
    renderer: { domElement: canvas }, host, camera, viewer: 'p0',
    state: { players: [{ id: 'p0' }] }, cards: new Map([['card', group]]),
  };
  const anchor = { x: 440, y: 250, width: 58, angle: 3, offsets: [-20, 30, 42, -28] };
  TableScene.prototype.setLayoutSnapshot.call(scene, {
    canvas, canvasRect, host, table, viewer: 'p0',
    cards: new Map([['card', anchor]]), trickPlayers: new Map([['card', 'p0']]),
  });
  TableScene.prototype.alignCardSeats.call(scene);
  assert.equal(domReads, 0);
  assert.equal(group.userData.rotation, THREE.MathUtils.degToRad(3));
  for (const [point, dx, dy] of [[group.userData.from, -20, 30], [group.userData.collectTo, 42, -28]]) {
    const projected = point.clone().project(camera);
    assert.ok(Math.abs(left + (projected.x + 1) * width / 2 - anchor.x - dx) < .01);
    assert.ok(Math.abs(top + (1 - projected.y) * height / 2 - anchor.y - dy) < .01);
  }
  scene.viewer = 'p1';
  TableScene.prototype.alignCardSeats.call(scene);
  assert.equal(domReads, 2, 'a stale snapshot falls back to the live canvas and played DOM');
});

test('a self won final trick collects to the bottom seat without an own badge', async t => {
  const viewport = {};
  for (const [name, value] of Object.entries({
    document: {}, window: { visualViewport: viewport }, matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ paddingBottom: `${viewport.safeBottom}px` }),
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const { TableScene, TABLE_CARD_Y } = await import('../src/table-scene.js');
  const { frameTableCamera, projectedFeltBounds } = await import('../src/rendering/table-framing.mjs');
  const THREE = await import('three');
  const node = (bounds, dataset = {}, classes = []) => {
    const properties = new Map();
    return {
      dataset, classList: { contains: name => classes.includes(name) },
      getBoundingClientRect: () => bounds, querySelector: () => null,
      style: { getPropertyValue: name => properties.get(name), setProperty: (name, value) => properties.set(name, value) },
    };
  };
  const players = ['self', 'left', 'right'].map(id => ({ id, name: id }));

  for (const phase of ['roundEnd', 'finished']) {
    for (const [width, height, mode, safeBottom, occludedBottom] of [
      [1440, 900, 'ring', 0, 0], [844, 390, 'strip', 21, 0], [390, 680, 'portrait-grid', 34, 64],
    ]) {
      const bounds = tableRect(8, 4, width + 8, height + 4);
      Object.assign(viewport, { width, height: height - occludedBottom, offsetLeft: bounds.left, offsetTop: bounds.top, safeBottom });
      const table = node(bounds), host = node(bounds), canvas = node(bounds);
      host.closest = () => table;
      host.querySelector = selector => selector === 'canvas' ? canvas : null;
      table.querySelector = selector => selector === '.scene-host' ? host : null;
      const cards = players.map(({ id }) => node(null, { player: id, cardId: id }, id === 'self' ? ['winner'] : []));
      table.querySelectorAll = selector => selector === '.played' ? cards : [];
      const played = node(null);
      Object.assign(document, {
        body: node(bounds),
        querySelector: selector => ({ '.table': table, '.played-cards': played })[selector] ?? null,
        querySelectorAll: () => [],
      });
      const camera = new THREE.PerspectiveCamera();
      frameTableCamera(camera, width, height, { compact: mode === 'strip' });
      const state = { phase, round: 2, completedTricks: 2, players };
      let snapshot;
      assert.equal(updateTableLayout({
        state, me: 'self', tableMotion: { setEmphasisScale() {} },
        feltBounds: () => projectedFeltBounds(camera, width, height),
        onLayoutSnapshot: value => { snapshot = value; },
      }), true);
      assert.equal(snapshot.zones.mode, mode);
      assert.equal(snapshot.cards.size, cards.length);

      const groups = new Map(players.map(({ id }, player) => {
        const group = new THREE.Group();
        group.userData = { player, target: new THREE.Vector3() };
        return [id, group];
      }));
      const scene = { renderer: { domElement: canvas }, host, camera, viewer: 'self', state, cards: groups };
      TableScene.prototype.setLayoutSnapshot.call(scene, snapshot);
      TableScene.prototype.alignCardSeats.call(scene);
      const endX = bounds.left + width / 2;
      const endY = bounds.bottom - occludedBottom - Math.max(24, safeBottom + 14);
      for (const [id, anchor] of snapshot.cards) {
        assert.ok(anchor.offsets[3] > 24);
        assert.equal(anchor.node.style.getPropertyValue('--winner-dy'), `${anchor.offsets[3]}px`);
        assert.ok(Math.abs(anchor.x + anchor.offsets[2] - endX) < .01);
        assert.ok(Math.abs(anchor.y + anchor.offsets[3] - endY) < .01);
        assert.equal(anchor.color, '#f3ead6');
        const point = groups.get(id).userData.collectTo;
        assert.ok(Math.abs(point.y - TABLE_CARD_Y) < .0001);
        const projected = point.clone().project(camera);
        assert.ok(Math.abs(bounds.left + (projected.x + 1) * width / 2 - endX) < .01);
        assert.ok(Math.abs(bounds.top + (1 - projected.y) * height / 2 - endY) < .01);
      }
    }
  }
});

test('390 × 844 uses the one-line header and releases the full hand reserve while peeking', () => {
  const screen = {width:390, height:844, phase:'play', headerBottom:44};
  const raised = computeTableZones({...screen, handRect:tableRect(10, 676, 380, 792)});
  const peek = computeTableZones({...screen, handPeeking:true, handRect:tableRect(88, 808, 338, 844)});
  assert.equal(peek.headerRect.bottom, 44);
  assert.equal(peek.handRect.height, 36);
  assert.ok(peek.stageRect.bottom - raised.stageRect.bottom > 80);
  assert.ok(peek.stageRect.bottom < peek.handRect.top);
});
