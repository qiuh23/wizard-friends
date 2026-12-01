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
  const material = new THREE.MeshBasicMaterial({ color: '#a8f0ff', transparent: true,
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

export function createCardFoil(THREE) {
  return new THREE.ShaderMaterial({
    uniforms: { angle: { value: 0 }, gold: { value: new THREE.Color('#f5d388') } },
    vertexShader: `
      varying vec2 foilUV;
      void main() {
        foilUV = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 gold;
      uniform float angle;
      varying vec2 foilUV;
      void main() {
        float sweep = (foilUV.x + 0.65 * foilUV.y) - (0.825 + 0.92 * sin(angle * 2.0));
        float band = 1.0 - smoothstep(0.025, 0.23, abs(sweep));
        gl_FragColor = vec4(gold, 0.14 * band);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  });
}
