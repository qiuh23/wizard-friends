/** A clear shell around a soft blue core, without bloom or a transmission pass. */
export function createCrystalOrb({ THREE, orb, scene, camera = null, trumpColor: initialTrumpColor = null }) {
  const original = orb.material;
  const originalOrder = orb.renderOrder;
  const shell = new THREE.MeshPhysicalMaterial({ color: '#a6d8f1', emissive: '#174a70', emissiveIntensity: .22, roughness: .2,
    metalness: 0, clearcoat: 1, clearcoatRoughness: .1, transparent: true,
    opacity: .40, transmission: 0, envMapIntensity: 1.5, depthWrite: false, side: THREE.FrontSide });
  shell.name = 'CrystalShell';
  orb.material = shell;
  // Composite the glass highlights after its inner glow, still depth-tested
  // against the opaque tabletop/stand. No always-on-top UI glow.
  orb.renderOrder = 1;
  // A tiny radial texture is shared by the core, halo and tabletop reflection.
  // DataTexture also allows the exact resource to be tested without a DOM.
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1);
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(255 * Math.max(0, 1 - r * r) ** 3);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  orb.geometry.computeBoundingSphere();
  const radius = orb.geometry.boundingSphere.radius;
  const center = orb.geometry.boundingSphere.center;
  const sprite = (name, color, opacity, diameter) => {
    const material = new THREE.SpriteMaterial({ map: texture, color, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const object = new THREE.Sprite(material); object.name = name;
    object.position.copy(center); object.scale.setScalar(radius * diameter);
    orb.add(object); return object;
  };
  // An opaque inner sphere keeps a complete silhouette even against the brass cradle.
  // Sprite-only cores let the stand show through and read as a hollow half-shell.
  const heart = new THREE.Mesh(new THREE.SphereGeometry(radius * .82, 20, 14),
    new THREE.MeshStandardMaterial({ color: '#2d7fc1', emissive: '#2d7fc1',
      emissiveIntensity: .7, roughness: .32, metalness: .05 }));
  const deepBlue = new THREE.Color('#2d7fc1'), brightBlue = new THREE.Color('#a8e8ff');
  const tint = new THREE.Color();
  const mist = {
    orbTime: { value: 0 }, orbDetail: { value: 1 }, orbScale: { value: 1 / (radius * .82) },
    nebulaBlue: { value: deepBlue.clone() }, nebulaLight: { value: brightBlue.clone() },
  };
  heart.material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, mist);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec3 orbLocal;
      uniform float orbScale;
    `).replace('#include <begin_vertex>', '#include <begin_vertex>\norbLocal = position * orbScale;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 orbLocal;
      uniform float orbTime, orbDetail;
      uniform vec3 nebulaBlue, nebulaLight;
      float orbHash(vec3 p) {
        p = fract(p * 0.31831 + vec3(0.17, 0.31, 0.43)) * 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float orbNoise(vec3 p) {
        vec3 cell = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(orbHash(cell), orbHash(cell + vec3(1,0,0)), f.x),
              mix(orbHash(cell + vec3(0,1,0)), orbHash(cell + vec3(1,1,0)), f.x), f.y),
          mix(mix(orbHash(cell + vec3(0,0,1)), orbHash(cell + vec3(1,0,1)), f.x),
              mix(orbHash(cell + vec3(0,1,1)), orbHash(cell + vec3(1,1,1)), f.x), f.y), f.z);
      }
    `).replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      if (orbDetail > 0.5) {
        float turn = length(orbLocal.xz) * 3.8 + orbLocal.y * 2.8 + orbTime * 0.44;
        float c = cos(turn), s = sin(turn);
        vec2 curl = mat2(c, -s, s, c) * orbLocal.xz;
        vec3 p = vec3(curl.x, orbLocal.y, curl.y);
        float cloud = 0.66 * orbNoise(p * vec3(3.9, 6.0, 3.9))
          + 0.34 * orbNoise(p * 9.0 + vec3(0.0, -orbTime * 0.32, 0.0));
        float filament = smoothstep(0.34, 0.72, cloud);
        float fresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5);
        totalEmissiveRadiance += mix(nebulaBlue * 0.08, nebulaLight * 0.30, filament)
          + nebulaLight * (0.24 * fresnel);
      }
    `);
  };
  heart.name = 'OrbCrystalHeart'; heart.position.copy(center); orb.add(heart);
  const core = sprite('OrbBlueCore', '#a8e8ff', .78, .8);
  const halo = sprite('OrbBlueHalo', '#318ee8', .16, 2.5);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: texture, color: '#2684b8', transparent: true, opacity: .12,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  }));
  pool.name = 'OrbTableGlow'; pool.rotation.x = -Math.PI / 2; scene.add(pool);
  const position = new THREE.Vector3(), scale = new THREE.Vector3(), view = new THREE.Vector3();
  let pulse = 1, lastTrump, disposed = false;
  function setTrumpColor(color) {
    if (color === lastTrump) return;
    lastTrump = color;
    mist.nebulaBlue.value.copy(deepBlue);
    mist.nebulaLight.value.copy(brightBlue);
    if (color != null) {
      tint.set(color);
      mist.nebulaBlue.value.lerp(tint, .22);
      mist.nebulaLight.value.lerp(tint, .22);
    }
    heart.material.color.copy(mist.nebulaBlue.value);
    heart.material.emissive.copy(mist.nebulaBlue.value);
    core.material.color.copy(mist.nebulaLight.value);
  }
  setTrumpColor(initialTrumpColor);
  function update({ visible, small, reducedMotion, paused, time = 0, trumpColor = initialTrumpColor }) {
    if (disposed) return;
    if (reducedMotion) { pulse = 1; mist.orbTime.value = 0; }
    else if (!paused) {
      pulse = 1 + Math.sin(time * .0008) * .035;
      mist.orbTime.value = time * .001;
    }
    mist.orbDetail.value = small ? 0 : 1;
    setTrumpColor(trumpColor);
    // Keep the small highlight in front of the opaque heart but inside the shell.
    // A center-plane sprite would be entirely hidden by the new inner sphere.
    if (camera) { camera.getWorldPosition(view); orb.worldToLocal(view); view.sub(center).normalize(); }
    else view.set(0, 0, 1);
    core.position.copy(center).addScaledVector(view, radius * .86);
    heart.material.emissiveIntensity = .7 * pulse;
    core.material.opacity = .78 * pulse;
    halo.material.opacity = .16 * pulse;
    // Keep the small light pool below every played card, never over the UI.
    orb.getWorldPosition(position); orb.getWorldScale(scale);
    pool.position.set(position.x, .356, position.z);
    pool.scale.setScalar(radius * 4.6 * Math.max(Math.abs(scale.x), Math.abs(scale.z)));
    pool.material.opacity = (small ? .12 : .07) * pulse;
    pool.visible = visible;
  }
  function dispose() {
    if (disposed) return; disposed = true;
    orb.material = original; orb.renderOrder = originalOrder;
    for (const object of [core, halo, pool, heart]) {
      object.removeFromParent(); object.material.dispose();
    }
    pool.geometry.dispose(); heart.geometry.dispose(); shell.dispose(); texture.dispose();
  }
  return { update, dispose, shell, core, halo, pool, heart, texture };
}
