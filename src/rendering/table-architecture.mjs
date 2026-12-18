import * as THREE from 'three';
import { RAIL_EXTENSION, TABLE_DEPTH_SCALE } from './table-framing.mjs';

export function brushedBrass(color = '#c9a96d') {
  return new THREE.MeshStandardMaterial({ color, roughness: .41, metalness: .72, envMapIntensity: .46 });
}

// Local XY is the plan view. After rotation, positive extrusion faces up.
function relief(points, depth, bevel = 0, cutout) {
  const outline = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  if (cutout) outline.holes.push(new THREE.Path(cutout.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ExtrudeGeometry(outline, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2,
  }).rotateX(-Math.PI / 2);
}

function chamfer(x, z, cut) {
  return [[x-cut,z], [-x+cut,z], [-x,z-cut], [-x,-z+cut],
    [-x+cut,-z], [x-cut,-z], [x,-z+cut], [x,z-cut]];
}

// Apply only to the runtime clones of the table GLBs, never to shared prop materials.
export function finishJoinery(materials) {
  for (const material of materials) {
    const name = material.name.split('.')[0];
    if (name === 'Felt_emerald') material.color.set('#183933');
    if (['Walnut', 'Dark_wood', 'Wood_recess'].includes(name)) {
      material.color.set(name === 'Walnut' ? '#282019' : '#1d1713');
      material.roughness = .74;
    }
    if (name === 'Antique_brass' || name === 'Brass_highlight') {
      material.color.set(name === 'Antique_brass' ? '#c9a96d' : '#e6c486');
      material.roughness = .41;
      material.metalness = .72;
      material.envMapIntensity = .46;
    }
  }
}

export function createTableArchitecture(scene) {
  const ebony = new THREE.MeshStandardMaterial({ color: '#282019', roughness: .76 });
  const edge = new THREE.MeshStandardMaterial({ color: '#1d1713', roughness: .72 });
  const brass = brushedBrass();
  const add = (mesh, name, y) => {
    mesh.name = name;
    mesh.position.y = y;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  // The v6 frame spans ±6.50 × ±4.40003, crown .3475. Only the core and
  // cushion yield to the GLBs. Keep a lower opaque bed throughout both fades.
  const core = add(new THREE.Mesh(relief(chamfer(6.39, 4.29, .31), .635, .03), edge), 'ebony-core', -.355);
  const cloth = new THREE.MeshStandardMaterial({ color: '#183933', roughness: .95 });
  const felt = add(new THREE.Mesh(relief(chamfer(5.16, 3.235, .055), .031, .004), cloth), 'velvet-felt', .31);

  core.scale.z = felt.scale.z = TABLE_DEPTH_SCALE;

  const trim = add(new THREE.Group(), 'architectural-rails', 0);
  const matrix = new THREE.Matrix4();
  const batch = (name, geometry, material, transforms) => {
    const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
    mesh.name = name;
    transforms.forEach(([x, y, z, angle], i) => mesh.setMatrixAt(i, matrix.makeRotationY(angle).setPosition(x,y,z)));
    mesh.receiveShadow = true;
    trim.add(mesh);
  };
  // Leave the carved inner reveal and the four v6 plates
  // exposed. Recess the dark line between two softly rolled shoulders.
  const groove = new THREE.MeshStandardMaterial({ color: '#0e0c0a', roughness: .9 });
  for (const [span, radius, angle] of [[5.64,4.24 + RAIL_EXTENSION,0],[3.54 + RAIL_EXTENSION,6.34,Math.PI/2]]) {
    const pair = (r, y) => [[Math.sin(angle)*r,y,Math.cos(angle)*r,angle],
      [-Math.sin(angle)*r,y,-Math.cos(angle)*r,angle+Math.PI]];
    const cut = chamfer(span-.14, .046, .024).map(([x,y]) => [x,y-.096]);
    batch('hand-rest-rail', relief(chamfer(span, .205, .11), .145, .036, cut), ebony, pair(radius,.19));
    batch('etched-groove', relief(chamfer(span-.14, .046, .024), .012), groove, pair(radius+.096,.35));
  }
  const end = 4.45 + RAIL_EXTENSION;
  const corners = [[6.55,.15,end,0], [6.55,.15,-end,Math.PI/2],
    [-6.55,.15,-end,Math.PI], [-6.55,.15,end,-Math.PI/2]];
  const wing = [[-.87,.48],[-.87,-.035],[-.58,-.16],[-.19,-.16],[.16,.19],[.16,.58],[.035,.87],[-.48,.87],[-.48,.56],[-.56,.48]];
  batch('corner-ear-wing', relief(wing, .206, .035), edge, corners);
  const clasp = [[-.66,.026],[-.16,.026],[-.026,.16],[-.026,.66],[.016,.62],[.016,.14],[-.14,-.016],[-.62,-.016]];
  batch('corner-brass-clasp', relief(clasp, .009, .003), brass, corners.map(([x,,z,a]) => [x,.392,z,a]));
  return { surfaces: [core, trim, felt], trim, brass };
}
