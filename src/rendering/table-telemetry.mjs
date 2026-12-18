import { TABLE_FELT } from './table-framing.mjs';
import * as THREE from 'three';
import { phaseDuration } from '../game.js';
import { brushedBrass } from './table-architecture.mjs';
import { disposeObjectResources } from './wizard-asset-library.mjs';

// Clockwise from the viewer (+Z). Each entry belongs to one straight lip.
// Positions are fractions of the visible half-width and half-depth.
// Leave the side bays to the tome, candles and orb. The four-seat side
// markers fit in the short gap between the votives and the side props.
const bottom = [0,1], top = [0,-1], left = [-.55,1], right = [.55,1];
const farLeft = [-.39,-1], farRight = [.39,-1];
const seats = {
  3: [bottom, farLeft, farRight],
  4: [bottom, [-1,-.28], top, [1,-.28]],
  5: [bottom, left, farLeft, farRight, right],
  6: [bottom, left, farLeft, top, farRight, right],
};
const acting = new Set(['play', 'bid', 'trump']);
const settled = new Set(['trickEnd', 'roundEnd', 'finished']);
const idle = new THREE.Color('#6e5a3b'), active = new THREE.Color('#e6c486');
const locked = new THREE.Color('#66b89a');
const under = new THREE.Color('#c9a96d'), matched = new THREE.Color('#6eb896'), over = new THREE.Color('#c97466');
const pulseMs = 750;

function progressMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: {
      progress: { value: 1 }, urgency: { value: 0 }, strength: { value: .25 },
      brass: { value: active }, amber: { value: new THREE.Color('#d8914f') },
    },
    vertexShader: `
      varying vec2 dial;
      void main() {
        dial = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 dial;
      uniform float progress, urgency, strength;
      uniform vec3 brass, amber;
      void main() {
        float turn = fract(atan(dial.x, dial.y) * 0.159154943 + 1.0);
        float feather = max(0.001, length(fwidth(dial)) * 0.11);
        float arc = smoothstep(0.0, feather, progress - turn);
        gl_FragColor = vec4(mix(brass, amber, urgency), strength * arc);
        #include <colorspace_fragment>
      }`,
  });
}

function glowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
    uniforms: { strength: { value: 0 }, tint: { value: active } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform float strength;
      uniform vec3 tint;
      void main() {
        float falloff = (1.0 - smoothstep(0.0, 1.0, vUv.y))
          * (1.0 - smoothstep(0.24, 0.5, abs(vUv.x - 0.5)));
        gl_FragColor = vec4(tint, strength * falloff);
        #include <colorspace_fragment>
      }`,
  });
}

export function createTableTelemetry(scene) {
  const root = new THREE.Group();
  root.name = 'table-telemetry';
  root.visible = false;
  scene.add(root);
  const brass = brushedBrass();
  const recess = new THREE.MeshStandardMaterial({ color: '#1d1713', roughness: .87 });
  function mesh(name, geometry, material, y, parent = root) {
    const item = new THREE.Mesh(geometry, material);
    item.name = name;
    item.position.y = y;
    parent.add(item);
    return item;
  }
  function batch(name, geometry, material, capacity) {
    const item = new THREE.InstancedMesh(geometry, material, capacity);
    item.name = name;
    item.count = 0;
    item.frustumCulled = false; // Variable counts, bounded by the felt.
    root.add(item);
    return item;
  }
  const groove = new THREE.PlaneGeometry(1.04,.068).rotateX(-Math.PI/2);
  const line = new THREE.PlaneGeometry(1,.032).rotateX(-Math.PI/2);
  const channels = Array.from({length:6}, () => {
    const mount = new THREE.Group();
    root.add(mount);
    mesh('seat-rim-recess', groove, recess, .352, mount);
    const light = mesh('seat-rim-channel', line, new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, toneMapped: false, fog: false,
    }), .354, mount);
    return { mount, light, angle: 0 };
  });
  const glow = mesh('seat-felt-bounce', new THREE.PlaneGeometry(1,.34).rotateX(-Math.PI/2), glowMaterial(), .356);
  glow.visible = false;
  const ring = (name, inner, outer, material, y) => {
    const item = mesh(name, new THREE.RingGeometry(inner, outer, 96), material, y);
    item.rotation.x = -Math.PI/2;
    return item;
  };
  ring('astrolabe-recess', .578, .654, recess, .351);
  ring('astrolabe-bezel', .64, .65, brass, .354);
  ring('astrolabe-inner', .58, .59, brass, .354);
  const progress = ring('center-progress-ring', .599, .631, progressMaterial(), .354);
  const needle = new THREE.Shape();
  needle.moveTo(0,-.52);
  needle.lineTo(.053,0);
  needle.lineTo(0,.16);
  needle.lineTo(-.053,0);
  needle.closePath();
  const pointer = mesh('center-turn-pointer', new THREE.ShapeGeometry(needle).rotateX(-Math.PI/2), brushedBrass('#e6c486'), .358);
  mesh('astrolabe-pivot', new THREE.CylinderGeometry(.067,.082,.012,16), brass, .36);

  const wells = batch('recessed-seat-slots', new THREE.CylinderGeometry(.202,.216,.012,24), recess, 6);
  const chipMetal = brushedBrass('#ffffff');
  const collars = batch('well-lip', new THREE.TorusGeometry(.201,.008,4,24).rotateX(Math.PI/2), chipMetal, 6);
  const studs = batch('seat-compass-stud', new THREE.CylinderGeometry(.033,.052,.026,4), brass, 6);
  // A standard three-seat game deals at most 20 cards per player.
  const bids = batch('bid-target-rings', new THREE.TorusGeometry(.068,.012,5,16).rotateX(Math.PI/2), brass, 120);
  const chips = batch('won-chips', new THREE.CylinderGeometry(.073,.079,.021,16), chipMetal, 120);
  // Select the instanced-color shader during lobby warmup, before any wins.
  collars.setColorAt(0, under);
  chips.setColorAt(0, under);
  const matrix = new THREE.Matrix4(), projection = new THREE.Matrix4();
  const bounds = new THREE.Box3(), point = new THREE.Vector3();
  const place = (batch, x, y, z) => batch.setMatrixAt(batch.count++, matrix.makeTranslation(x,y,z));
  let count = 0, target = 0, actor = -1, pulseSeat = -1, pulseStart = 0;
  let total = 0, deadline, pausedRemaining, paused, lastTime, previousPhase, round, completed;

  // Test the whole projected stack, including its highest chip, against
  // every reserved slot. No snapshot or DOM nodes survive the layout pass.
  function clear(x, z, height, snapshot) {
    const rect = snapshot?.canvasRect, slots = snapshot?.layout?.slots;
    if (!rect?.width || !slots) return true;
    bounds.min.set(x-.216,.35,z-.216);
    bounds.max.set(x+.216,height,z+.216);
    bounds.applyMatrix4(projection);
    if (bounds.min.x < -1 || bounds.max.x > 1 || bounds.min.y < -1 || bounds.max.y > 1) return false;
    const x0 = rect.left + (1+bounds.min.x)*rect.width/2, x1 = rect.left + (1+bounds.max.x)*rect.width/2;
    const y0 = rect.top + (1-bounds.max.y)*rect.height/2, y1 = rect.top + (1-bounds.min.y)*rect.height/2;
    for (const {rect: slot} of slots.values()) {
      if (slot && slot.left < x1 && slot.right > x0 && slot.top < y1 && slot.bottom > y0) return false;
    }
    return true;
  }
  function layout(camera, snapshot) {
    if (!count) return;
    let width = TABLE_FELT.halfWidth - .11, near = TABLE_FELT.halfDepth - .11, far = near;
    if (camera) {
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      // Portrait crops the timber and strip crops the near lip. Inset only
      // the affected rows along the plane, without scaling the clock.
      const atEdge = y => {
        point.set(0,y,0).unproject(camera).sub(camera.position);
        return camera.position.z + point.z * (.354-camera.position.y) / point.y;
      };
      near = Math.min(near, atEdge(-.92));
      far = Math.min(far, -atEdge(.92));
      width = Math.min(width, .94 / point.set(1,.354,near).project(camera).x);
    }
    for (const batch of [wells,collars,studs,bids,chips]) batch.count = 0;
    for (let i = 0; i < count; i++) {
      const [u,v] = seats[count][i], side = Math.abs(u) === 1;
      const x = u*width, z = v*(v > 0 ? near : far);
      const nx = side ? u : 0, nz = side ? 0 : v;
      const channel = channels[i], mount = channel.mount;
      channel.angle = Math.atan2(x,z);
      mount.position.set(x,0,z);
      mount.rotation.y = Math.atan2(nx,nz);
      mount.scale.x = side ? .66 : Math.min(1.55, width*.34);
      place(studs, x+nx*.059, .359, z+nz*.059);
      const {bid,won} = channel;
      const tint = bid == null || won < bid ? under : won === bid ? matched : over;
      // If a full card row reaches the inner lip, seat the well across
      // the channel on the flat timber. Never push it onto a hand rest.
      const height = .38+.025*Math.max(bid,won);
      for (const offset of [0, -.55, .55, -1.05, 1.05]) {
        const cx = x + nz*offset, cz = z - nx*offset;
        let px = cx - nx*.29, pz = cz - nz*.29;
        if (!clear(px,pz,height,snapshot)) {
          px = cx + nx*(width < 3.5 ? .29 : .56);
          pz = cz + nz*.56;
          if (!clear(px,pz,height,snapshot)) continue;
        }
        if (Math.abs(px)>5.8 || Math.abs(pz)>TABLE_FELT.halfDepth+.51) continue;
        place(wells,px,.352,pz);
        collars.setColorAt(collars.count,tint);
        place(collars,px,.36,pz);
        for (let k=0;k<bid;k++) place(bids,px-.087*nz,.374+k*.025,pz+.087*nx);
        for (let k=0;k<won;k++) {
          chips.setColorAt(chips.count,tint);
          place(chips,px+.087*nz,.374+k*.025,pz-.087*nx);
        }
        break;
      }
    }
    for (const batch of [wells,collars,studs,bids,chips]) {
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
    target = channels[actor]?.angle ?? 0;
    if (lastTime == null) pointer.rotation.y = target;
  }
  let showcase = false;
  function syncShowcase(active) {
    sync(null);
    showcase = active;
    root.visible = active;
    // Seat the dial inside the far half of the circular inlay, clear of the fan.
    root.position.z = active ? -1.46 : 0;
    root.scale.x = root.scale.z = active ? 1.12 : 1;
    for (const { mount } of channels) mount.visible = false;
  }
  function sync(state, viewer, time = 0) {
    showcase = false;
    root.position.z = 0;
    root.scale.x = root.scale.z = 1;
    for (const part of [progress, wells, collars, studs, bids, chips]) part.visible = !!state;
    const players = state?.players;
    count = seats[players?.length] ? players.length : 0;
    root.visible = !!count;
    if (!count) {
      glow.visible = false;
      previousPhase = lastTime = null;
      pulseSeat = -1;
      return;
    }
    const self = Math.max(0,players.findIndex(p => p.id === viewer));
    const relative = index => Number.isInteger(index) && index >= 0 && index < count ? (index-self+count)%count : -1;
    const phase = state.phase;
    actor = relative(acting.has(phase) ? state.turn : settled.has(phase) ? state.lastWinner : state.dealer);
    paused = !!state.lifecycle?.paused;
    total = acting.has(phase) ? phaseDuration(state) : null;
    deadline = state.turnDeadline;
    pausedRemaining = state.lifecycle?.remainingMs;
    if (previousPhase === 'play' && settled.has(phase) && round === state.round &&
        state.completedTricks === completed+1 && !paused) {
      pulseSeat = actor;
      pulseStart = time;
    } else if (!settled.has(phase) || round !== state.round) pulseSeat = -1;
    previousPhase = phase;
    round = state.round;
    completed = state.completedTricks;
    for (let i=0; i<channels.length; i++) {
      const channel = channels[i];
      channel.mount.visible = i<count;
      if (i>=count) continue;
      const p = players[(self+i)%count];
      // Submitted can be public even when the numeric target is masked.
      channel.bid = Number.isInteger(p.bid) ? THREE.MathUtils.clamp(p.bid,0,20) : null;
      channel.won = THREE.MathUtils.clamp(p.won || 0,0,20);
      channel.locked = phase === 'bid' && (p.bidSubmitted || p.bid != null);
      channel.active = acting.has(phase) && actor === i && !channel.locked;
    }
    layout();
  }
  // Called with the frozen scene clock for motion and the authority clock
  // for deadlines. Return the next useful frame delay, or null to sleep.
  function update(time, now, reduced = false, low = false, frozen = false) {
    if (showcase) {
      if (reduced) pointer.rotation.y = -.42;
      else if (!frozen) pointer.rotation.y = time * (2 * Math.PI / 72000);
      return reduced || frozen ? null : low ? 50 : 33;
    }
    if (!count) return null;
    const elapsed = lastTime == null ? 0 : Math.max(0,time-lastTime);
    lastTime = time;
    const delta = target-pointer.rotation.y;
    const shortest = Math.atan2(Math.sin(delta),Math.cos(delta));
    const turning = !reduced && !paused && Math.abs(shortest) > .001;
    if (!paused || reduced) {
      pointer.rotation.y = turning ? pointer.rotation.y + shortest*(1-Math.exp(-elapsed/105)) : target;
    }
    const running = !!total && !paused && Number.isFinite(deadline);
    const remaining = running ? deadline-now : paused ? pausedRemaining : null;
    const uniforms = progress.material.uniforms;
    uniforms.progress.value = total && Number.isFinite(remaining) ? THREE.MathUtils.clamp(remaining/total,0,1) : 1;
    uniforms.urgency.value = running ? 1-THREE.MathUtils.smoothstep(remaining,0,10000) : 0;
    uniforms.strength.value = running ? .82 : .25;
    if (reduced || pulseSeat >= count || time-pulseStart >= pulseMs) pulseSeat = -1;
    const pulse = pulseSeat < 0 ? 0 : Math.sin(Math.PI*(time-pulseStart)/pulseMs) ** 2;
    glow.material.uniforms.strength.value = .12*pulse;
    glow.visible = pulse > 0;
    let breathing = false;
    for (let i=0; i<count; i++) {
      const channel = channels[i], material = channel.light.material;
      const breathe = channel.active && !paused && !reduced && !low;
      breathing ||= breathe;
      material.color.copy(channel.locked ? locked : channel.active ? active : idle);
      material.opacity = channel.locked ? .68 : channel.active ? .79 + (breathe ? .08*Math.sin(time*.0017) : 0) : .22;
      if (pulseSeat === i) {
        material.color.lerp(active,pulse);
        material.opacity += .68*pulse;
        if (glow.parent !== channel.mount) channel.mount.add(glow);
        glow.position.z = -.18;
      }
    }
    if (paused) return null;
    if (turning || pulseSeat >= 0) return low ? 50 : 33;
    if (breathing || running && remaining > 0) return reduced ? 1000 : low ? 200 : 66;
    return null;
  }
  function dispose() {
    root.removeFromParent();
    disposeObjectResources([root]);
    root.clear();
  }
  return { root, channels, wells, collars, studs, bids, chips, pointer, progress, glow, syncShowcase, sync, layout, update, dispose };
}
