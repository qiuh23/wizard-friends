import * as THREE from 'three';

// Opaque mesh bounds, not pivots or the deliberately soft candle glow sprites.
export function homePropBounds(root, camera, width, height) {
  const bounds = {left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity,worldBottom:Infinity};
  root.updateWorldMatrix(true,true);
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSprite || mesh.userData.isContactShadow) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box=mesh.geometry.boundingBox;
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]) {
      const p=new THREE.Vector3(x,y,z).applyMatrix4(mesh.matrixWorld);
      bounds.worldBottom=Math.min(bounds.worldBottom,p.y);p.project(camera);
      const px=(p.x+1)*width/2,py=(1-p.y)*height/2;
      bounds.left=Math.min(bounds.left,px);bounds.right=Math.max(bounds.right,px);
      bounds.top=Math.min(bounds.top,py);bounds.bottom=Math.max(bounds.bottom,py);
    }
  });
  return bounds;
}

// Keep the near half of the felt free for the fan. In narrow views the
// side bays move inward and the candles retreat toward the back rail.
export function layoutHomeTableProps(table, width, height) {
  const wide = THREE.MathUtils.smoothstep(width / height, 1, 2.15);
  const side = 3.01 + 1.39 * wide;
  const rear = 2.74 + 1.7 * wide;
  const place = (group, x, z, scale) => {
    group.position.x = x;
    group.position.z = z;
    group.position.y = .36 + (group.position.y - .36) * scale;
    // The tilted coin rim dips below the stack’s nominal base.
    if (group === table.coins) group.position.y += .013 * scale;
    group.scale.multiplyScalar(scale);
  };
  for (const [index, sign] of [-1, 1].entries()) {
    place(table.candles[index], sign * rear, -2.58, .64 + .17 * wide);
    place(table.candles[index + 2], sign * (rear - 1.32), -2.06, .48 + .18 * wide);
  }
  place(table.book, -side, 1.86 - .3 * wide, .42 + .42 * wide);
  place(table.orbStand, side, 1.90, .48 + .40 * wide);
  place(table.deck, -side, -.64 + .30 * wide, .54 + .22 * wide);
  place(table.coins, side - .28, -.64, .72 + .28 * wide);
}
