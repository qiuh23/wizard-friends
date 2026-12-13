import { setMaterialEnvironment } from './wizard-environment.mjs';

export function createSoftDiscTexture(THREE, size, [red, green, blue, opacity] = [255, 255, 255, 1]) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + .5) * 2 / size - 1, (y + .5) * 2 / size - 1);
    const alpha = opacity * Math.max(0, 1 - radius * radius) ** 3;
    const i = (y * size + x) * 4;
    data[i] = red;
    data[i + 1] = green;
    data[i + 2] = blue;
    data[i + 3] = Math.round(alpha * 255);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createPropContactShadows({ THREE, scene, entries }) {
  const texture = createSoftDiscTexture(THREE, 64, [4, 10, 8, .62]);
  // Keep the shadows outside the wrappers so even generic Box3 consumers
  // measure only the physical prop. Layout walkers also skip tagged meshes.
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true,
    depthWrite: false, toneMapped: false });
  const shadows = [];
  function setEntries(next) {
    entries = next;
    while (shadows.length > entries.length) shadows.pop().removeFromParent();
    while (shadows.length < entries.length) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'WizardPropContactShadow';
      mesh.userData.isContactShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      shadows.push(mesh);
    }
  }
  setEntries(entries);
  const position = new THREE.Vector3(), scale = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const facing = new THREE.Vector3();
  let disposed = false;

  function update() {
    if (disposed) return;
    entries.forEach(({ wrapper, width = 1, depth = width, x = 0, z = 0 }, i) => {
      const shadow = shadows[i];
      let parent = wrapper;
      while (parent && parent.visible !== false && parent !== scene) parent = parent.parent;
      shadow.visible = parent === scene && scene.visible;
      if (!shadow.visible) return;
      wrapper.updateWorldMatrix(true, false);
      position.set(x, 0, z).applyMatrix4(wrapper.matrixWorld);
      wrapper.matrixWorld.decompose(facing, rotation, scale);
      facing.set(0, 0, 1).applyQuaternion(rotation);
      shadow.position.set(position.x, .3542, position.z);
      shadow.rotation.y = Math.atan2(facing.x, facing.z);
      shadow.scale.set(width * Math.abs(scale.x), 1, depth * Math.abs(scale.z));
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const shadow of shadows) shadow.removeFromParent();
    material.dispose();
    geometry.dispose();
    texture.dispose();
  }

  return { shadows, texture, setEntries, update, dispose };
}

export function createTableRipples({ THREE, scene }) {
  const duration = 650;
  const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 3 }, () => {
    const material = new THREE.ShaderMaterial({
      uniforms: { ink: { value: new THREE.Color('#f5d388') }, opacity: { value: 0 } },
      vertexShader: `
        varying vec2 ringUV;
        void main() {
          ringUV = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec2 ringUV;
        uniform vec3 ink;
        uniform float opacity;
        void main() {
          float r = length(ringUV);
          float ring = smoothstep(0.68, 0.84, r) * (1.0 - smoothstep(0.86, 1.0, r));
          gl_FragColor = vec4(ink, ring * opacity);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'WizardTableRipple';
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, start: -Infinity, won: false };
  });
  let enabled = false, disposed = false;

  function drawRing(ring, age) {
    const remaining = (1 - age) ** 2, expansion = 1 - remaining;
    ring.mesh.scale.setScalar(ring.won ? .54 + 1.05 * expansion : .31 + .68 * expansion);
    ring.mesh.material.uniforms.opacity.value = (ring.won ? .26 : .19) * remaining;
  }

  function trigger({ x, z, color = '#f5d388', time, won = false }) {
    if (!enabled || disposed) return;
    // Preserve a win accent when multiple cards land together.
    const ring = rings.find(({ mesh }) => !mesh.visible)
      ?? rings.reduce((oldest, next) => oldest.won !== next.won
        ? oldest.won ? next : oldest : oldest.start <= next.start ? oldest : next);
    if (ring.won && ring.mesh.visible && !won) return;
    ring.start = time;
    ring.won = won;
    ring.mesh.position.set(x, .3548, z);
    ring.mesh.material.uniforms.ink.value.set(color);
    ring.mesh.visible = true;
    drawRing(ring, 0);
  }

  function update({ lowPower, reducedMotion, paused, time }) {
    if (disposed) return;
    enabled = !lowPower && !reducedMotion && !paused;
    for (const ring of rings) {
      if (!ring.mesh.visible) continue;
      const age = (time - ring.start) / duration;
      if (!enabled || age >= 1) {
        ring.mesh.visible = false;
        continue;
      }
      drawRing(ring, Math.max(0, age));
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const { mesh } of rings) {
      mesh.visible = false;
      mesh.removeFromParent();
      mesh.material.dispose();
    }
    geometry.dispose();
  }

  return { trigger, update, dispose, meshes: rings.map(({ mesh }) => mesh),
    get hasActiveRipples() { return rings.some(({ mesh }) => mesh.visible); } };
}

export function createTableSparkles({ THREE, scene }) {
  const perBurst = 16, duration = 680;
  const positions = new THREE.Float32BufferAttribute(new Float32Array(perBurst * 2 * 3), 3);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(perBurst * 2 * 4), 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage));
  const map = createSoftDiscTexture(THREE, 32);
  const material = new THREE.PointsMaterial({ map, size: .13, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
  const points = new THREE.Points(geometry, material);
  points.name = 'WizardTableSparkles';
  points.frustumCulled = points.visible = false;
  scene.add(points);
  const gold = new THREE.Color('#f5dfaf');
  const slots = [0, perBurst].map(offset => ({ offset, active: false, won: false, start: 0, x: 0, z: 0 }));
  const motes = Array.from({ length: perBurst }, (_, i) => {
    const angle = i * 2.39996, reach = .28 + .36 * ((i * 7) % perBurst) / perBurst;
    return { dx: Math.cos(angle) * reach, dz: Math.sin(angle) * reach, rise: .29 + .024 * (i % 6) };
  });
  let enabled = true, disposed = false;

  function draw(slot, age) {
    const spread = 1 - (1 - age) ** 2;
    const opacity = THREE.MathUtils.smoothstep(age, 0, .18) * (1 - age) ** 1.45;
    for (let i = 0; i < perBurst; i++) {
      const { dx, dz, rise } = motes[i], index = slot.offset + i;
      positions.setXYZ(index, slot.x + dx * spread, .37 + rise * age, slot.z + dz * spread);
      colors.setW(index, opacity * (.76 + .22 * Math.sin(age * 15 + i)));
    }
    positions.needsUpdate = colors.needsUpdate = true;
  }

  // Colors and card targets are borrowed. Copy directly into the two fixed
  // vertex ranges so a simultaneous landing cannot displace a winner.
  function trigger(target, time, color = gold, shimmer = false) {
    if (!enabled || disposed) return;
    const won = color === gold;
    const a = slots[0], b = slots[1];
    let slot = a.active ? b : a;
    if (a.active && b.active) {
      if (a.won !== b.won) slot = a.won ? b : a;
      else slot = a.start <= b.start ? a : b;
    }
    if (slot.active && slot.won && !won) return;
    slot.x = target.x;
    slot.z = target.z;
    slot.start = time;
    slot.won = won;
    for (let i = 0; i < perBurst; i++) {
      const c = shimmer && i % 4 === 0 ? gold : color;
      colors.setXYZ(slot.offset + i, c.r, c.g, c.b);
    }
    slot.active = points.visible = true;
    draw(slot, 0);
  }

  function update({ time, lowPower, reducedMotion, paused }) {
    if (disposed) return;
    enabled = !lowPower && !reducedMotion && !paused;
    if (!points.visible) return;
    for (const slot of slots) {
      if (!slot.active) continue;
      const age = enabled ? THREE.MathUtils.clamp((time - slot.start) / duration, 0, 1) : 1;
      draw(slot, age);
      slot.active = age < 1;
    }
    points.visible = slots[0].active || slots[1].active;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    points.visible = slots[0].active = slots[1].active = false;
    points.removeFromParent();
    geometry.dispose();
    material.dispose();
    map.dispose();
  }
  return { points, trigger, update, dispose, get hasActive() { return points.visible; } };
}

export function createRuneInlay({ THREE, inlay, state }) {
  const assignments = [], clones = new Map();
  let intensity = .32, disposed = false;
  inlay.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.material;
    const cloneBrass = material => {
      if (!clones.has(material)) {
        const clone = material.clone();
        clone.color.set('#a98a4a');
        clone.metalness = .78;
        clone.roughness = .34;
        clone.envMapIntensity = 1.4;
        clone.side = THREE.FrontSide;
        clone.transparent = true;
        clone.depthWrite = false;
        clones.set(material, clone);
      }
      return clones.get(material);
    };
    mesh.material = Array.isArray(original) ? original.map(cloneBrass) : cloneBrass(original);
    assignments.push({ mesh, original });
  });

  function update({ lowPower, reducedMotion, paused, time = 0, heroGlow = 0 } = {}) {
    if (disposed) return;
    if (lowPower || reducedMotion) intensity = .28;
    else if (!paused) intensity = .32 + .08 * Math.sin(time * .0016) + heroGlow;
    for (const material of clones.values()) {
      material.emissive.copy(state.color);
      material.emissiveIntensity = intensity;
      material.opacity = state.opacity;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const { mesh, original } of assignments) mesh.material = original;
    for (const material of clones.values()) material.dispose();
  }

  update();
  function setEnvironment(texture) {
    if (disposed) return;
    for (const [original, clone] of clones) setMaterialEnvironment(clone, texture ?? original.envMap);
  }

  return { update, setEnvironment, dispose };
}

