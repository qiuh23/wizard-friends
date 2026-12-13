export function createWizardFlames({ THREE, candles, lowPower = false }) {
  const palette = ['#4c96ff', '#fff6d6', '#ffa93b', '#e85c17'].map(color => new THREE.Color(color));
  const staticFlame = new THREE.MeshBasicMaterial({ color: '#fff6d6', toneMapped: false });
  const flames = [], wax = [], waxMaterials = new Map();
  let low, seconds = 0, disposed = false;

  for (const { visualRoot, flame, companions = [] } of candles) {
    for (const mesh of [flame, ...companions.map(({ flame }) => flame)]) {
      mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox;
      const shader = new THREE.ShaderMaterial({
        uniforms: {
          fade: { value: 1 }, flameTime: { value: 0 }, motion: { value: 1 },
          phase: { value: flames.length * 1.3 }, baseY: { value: min.y },
          inverseHeight: { value: 1 / Math.max(max.y - min.y, .0001) },
          blue: { value: palette[0] }, ivory: { value: palette[1] },
          amber: { value: palette[2] }, red: { value: palette[3] },
        },
        vertexShader: `
          uniform float flameTime, motion, phase, baseY, inverseHeight;
          varying float vH;
          void main() {
            vH = clamp((position.y - baseY) * inverseHeight, 0.0, 1.0);
            vec3 swayed = position;
            float t = flameTime + phase;
            float bend = motion * smoothstep(0.12, 1.0, vH);
            swayed.x += bend * (0.014 * sin(2.1 * t) + 0.007 * sin(5.2 * t));
            swayed.z += bend * (0.008 * cos(1.7 * t) + 0.004 * sin(4.3 * t));
            gl_Position = projectionMatrix * modelViewMatrix * vec4(swayed, 1.0);
          }`,
        fragmentShader: `
          uniform float fade;
          uniform vec3 blue, ivory, amber, red;
          varying float vH;
          void main() {
            vec3 shade = mix(blue, ivory, smoothstep(0.0, 0.18, vH));
            shade = mix(shade, amber, smoothstep(0.18, 0.58, vH));
            shade = mix(shade, red, smoothstep(0.58, 0.88, vH));
            float alpha = mix(0.67, 1.0, smoothstep(0.0, 0.18, vH));
            alpha *= 1.0 - smoothstep(0.88, 1.0, vH);
            gl_FragColor = vec4(shade, alpha * fade);
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false, toneMapped: false,
      });
      shader.name = 'WizardCandleFlame';
      flames.push({ mesh, original: mesh.material, shader });
    }
    visualRoot.traverse(mesh => {
      if (!mesh.isMesh) return;
      const original = mesh.material;
      const illuminate = material => {
        if (material.name.split('.')[0] !== 'Warm_wax' || !material.isMeshStandardMaterial) return material;
        if (!waxMaterials.has(material)) {
          const clone = material.clone();
          clone.emissive.set('#5a2c0c');
          clone.emissiveIntensity = .14;
          waxMaterials.set(material, clone);
        }
        return waxMaterials.get(material);
      };
      const material = Array.isArray(original) ? original.map(illuminate) : illuminate(original);
      if (Array.isArray(original) ? material.some((item, i) => item !== original[i]) : material !== original) {
        wax.push({ mesh, original, material });
      }
    });
  }

  function update({ lowPower = false, reducedMotion = false, paused = false, time = 0 } = {}) {
    if (disposed) return;
    if (low !== lowPower) {
      low = lowPower;
      for (const { mesh, shader } of flames) mesh.material = low ? staticFlame : shader;
      for (const { mesh, original, material } of wax) mesh.material = low ? original : material;
    }
    if (reducedMotion) seconds = 0;
    else if (!paused) seconds = time * .001;
    if (low) return;
    for (const { shader } of flames) {
      shader.uniforms.flameTime.value = seconds;
      shader.uniforms.motion.value = reducedMotion ? 0 : 1;
    }
    let phase = 0;
    for (const material of waxMaterials.values()) {
      material.emissiveIntensity = .14 + (reducedMotion ? 0 : .014 * Math.sin(seconds * 2.1 + phase));
      phase += 1.3;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const { mesh, original, shader } of flames) {
      mesh.material = original;
      shader.dispose();
    }
    for (const { mesh, original } of wax) mesh.material = original;
    for (const material of waxMaterials.values()) material.dispose();
    staticFlame.dispose();
  }

  update({ lowPower });
  return { update, dispose };
}
