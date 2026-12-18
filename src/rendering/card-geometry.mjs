const WIDTH = 1.12;
const HEIGHT = 1.68;
const THICKNESS = .032;
const RADIUS = .068;
const BEVEL = .006;
const FACE_INSET = .01;
const INNER_RIM = [1.16, 1.72, .088];
const OUTER_RIM = [1.20, 1.76, .108];
export const CARD_FACE_Y = .024;

function roundedRectangle(path, width, height, radius, clockwise = false) {
  const x = width / 2 - radius, y = height / 2 - radius;
  const corners = [[x, y], [-x, y], [-x, -y], [x, -y]];
  const step = clockwise ? -Math.PI / 2 : Math.PI / 2;
  if (clockwise) corners.reverse();
  corners.forEach(([cx, cy], index) => path.absarc(cx, cy, radius, index * step,
    (index + 1) * step, clockwise));
  path.closePath();
  return path;
}

export function createCardGeometry({ THREE }) {
  const outline = (width, height, radius) => roundedRectangle(new THREE.Shape(), width, height, radius);
  const body = new THREE.ExtrudeGeometry(outline(WIDTH - 2 * BEVEL, HEIGHT - 2 * BEVEL, RADIUS - BEVEL), {
    depth: THICKNESS - 2 * BEVEL, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL,
    bevelSegments: 2, steps: 1, curveSegments: 5,
  });
  body.translate(0, 0, -THICKNESS / 2 + BEVEL);

  const faceWidth = WIDTH - 2 * FACE_INSET, faceHeight = HEIGHT - 2 * FACE_INSET;
  const face = new THREE.ShapeGeometry(outline(faceWidth, faceHeight, RADIUS - FACE_INSET), 8);
  face.computeBoundingBox();
  const { min, max } = face.boundingBox;
  const positions = face.attributes.position, uvs = face.attributes.uv;
  for (let i = 0; i < positions.count; i++) {
    uvs.setXY(i, (positions.getX(i) - min.x) / (max.x - min.x),
      (positions.getY(i) - min.y) / (max.y - min.y));
  }
  const border = (width, height, radius, inset) => {
    const shape = outline(width, height, radius);
    shape.holes.push(roundedRectangle(new THREE.Path(), width - inset * 2, height - inset * 2,
      radius - inset, true));
    return new THREE.ShapeGeometry(shape, 8);
  };
  const rim = border(...INNER_RIM, .035);
  const rimBack = border(...OUTER_RIM, .055);
  const resources = new Set([body, face, rim, rimBack]);
  return { body, face, rim, rimBack, resources };
}

export function createCardEdgeMaterial(THREE) {
  return new THREE.MeshStandardMaterial({ color: '#d9be7c', metalness: .58, roughness: .32,
    envMapIntensity: 1.25, fog: false });
}

export function createCardRimMaterial(THREE) {
  const material = new THREE.MeshBasicMaterial({ color: '#e6c486', transparent: true,
    depthWrite: false, toneMapped: false, fog: false });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec2 cardLocal;').replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncardLocal = position.xy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec2 cardLocal;').replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 box = abs(cardLocal) - vec2(0.492, 0.772);
      float distanceToEdge = length(max(box, 0.0)) + min(max(box.x, box.y), 0.0) - 0.088;
      diffuseColor.a *= smoothstep(0.0, 0.012, -distanceToEdge)
        * (1.0 - smoothstep(0.023, 0.034, -distanceToEdge));
    `);
  };
  return material;
}

function paperTexture(THREE) {
  const size = 128, data = new Uint8Array(size*size*4);
  for (let i=0; i<size*size; i++) {
    const grain = Math.imul(i+1, 0x45d9f3b);
    const value = 238 + ((grain ^ grain >>> 16) & 15);
    data.set([value,value,value,255], i*4);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.name = 'Ivory paper grain';
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2,3);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createCardFaceMaterial(THREE, geometry, map, environment) {
  // The geometry pool owns the map even while no played cards are on the table.
  if (!geometry.paper) {
    geometry.paper = paperTexture(THREE);
    geometry.resources.add(geometry.paper);
  }
  return new THREE.MeshStandardMaterial({
    map, color: '#ffffff', roughnessMap: geometry.paper, roughness: .78, metalness: .04,
    envMap: environment ?? null, envMapIntensity: .42, toneMapped: true, fog: false,
    emissive: '#12100c', emissiveIntensity: .08,
  });
}

const sheenColors = { wizard: '#c8aef0', jester: '#e8d8df', trump: '#e6c486' };
export function createSpecialCardSheen(THREE, kind = 'wizard') {
  const color = sheenColors[kind];
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tint: { value: new THREE.Color(color) },
      thread: { value: new THREE.Color(kind === 'wizard' ? '#e8e2f8' : color) },
      still: { value: false }, fade: { value: 1 },
    },
    vertexShader: `
      varying vec2 satinUV;
      varying vec3 vNormal, vViewDir, vGrain;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalMatrix * normal;
        vGrain = mat3(modelViewMatrix) * vec3(1.0, 0.56, 0.0);
        vViewDir = -view.xyz;
        satinUV = uv - 0.5;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      varying vec2 satinUV;
      varying vec3 vNormal, vViewDir, vGrain;
      uniform vec3 tint, thread;
      uniform bool still;
      uniform float fade;
      void main() {
        vec3 eye = normalize(vViewDir);
        float facing = clamp(dot(normalize(vNormal), eye), 0.0, 1.0);
        float direction = dot(normalize(vGrain), eye);
        float phase = still ? 0.10 : direction * 0.62;
        float offset = dot(satinUV, vec2(1.0, 0.56)) - phase;
        float band = 1.0 - smoothstep(0.01, 0.27, abs(offset));
        float sheen = still ? 0.44 : (1.0 - 0.54 * facing) * (1.0 - 0.3 * abs(direction));
        gl_FragColor = vec4(mix(tint, thread, band), 0.20 * fade * band * sheen);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false, fog: false,
  });
  material.name = kind;
  return material;
}
