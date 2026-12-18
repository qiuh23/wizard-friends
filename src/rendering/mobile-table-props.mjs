import * as THREE from 'three';
import { openCardSlot } from '../table-layout.js';
import { decorationViewport } from './decoration-viewport.mjs';

// Use the same viewport-space obstacles as the DOM card layout, including
// empty seats' reserved slots. The canvas can be offset from the viewport.
function obstaclesFor(snapshot, width, height) {
  const canvas = snapshot?.canvasRect;
  if (canvas?.width !== width || canvas.height !== height) return [];
  const boxes = [...(snapshot.zones?.stageObstacles ?? [])];
  for (const items of [snapshot.seats, snapshot.layout?.slots]) {
    for (const { rect, detail } of items?.values() ?? []) {
      if (rect) boxes.push(rect);
      if (detail) boxes.push(detail);
    }
  }
  return boxes.map(b => ({
    left: b.left - canvas.left, right: b.right - canvas.left,
    top: b.top - canvas.top, bottom: b.bottom - canvas.top,
  }));
}

// Measure once at unit scale. Reserve the swept bounds of moving rings so
// changes to the round or animation clock don't require another layout.
function meshBounds(group) {
  const box = new THREE.Box3(), part = new THREE.Box3();
  group.updateWorldMatrix(true, true);
  group.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isSprite || mesh.userData.isContactShadow) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    part.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    if (mesh.parent.name === 'AstrolabeRings' || mesh.name === 'OrbTrumpRuneHalo') {
      const radius = mesh.geometry.boundingBox.max.length();
      const center = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
      // Halo tilt is fixed at .28 rad, astrolabe precession is at most .14.
      const halfHeight = mesh.name === 'OrbTrumpRuneHalo' ? radius * Math.sin(.28)
        : mesh.geometry.boundingBox.max.y + radius * Math.sin(.14);
      part.setFromCenterAndSize(center, new THREE.Vector3(2*radius, 2*halfHeight, 2*radius));
    }
    box.union(part);
  });
  return box;
}

export function layoutMobileProps(table, width, height, compact, padding) {
  const { camera, candles, book, deck, coins, orbStand, assets } = table;
  const portrait = height > width;
  const safe = decorationViewport(width, height, padding);
  const viewport = { left: safe.x(0)*width + 9, right: safe.x(1)*width - 9,
    top: safe.y(0)*height + 57, bottom: safe.y(1)*height - 101 };
  const occupied = obstaclesFor(table.layoutSnapshot, width, height);
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -.36), ray = new THREE.Raycaster();
  const pointAt = (x, y) => {
    ray.setFromCamera(new THREE.Vector2(2*x/width - 1, 1 - 2*y/height), camera);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  };
  const screenX = (x,z) => (1 + new THREE.Vector3(x,.36,z).project(camera).x)*width/2;
  const screenY = z => (1 - new THREE.Vector3(0,.36,z).project(camera).y)*height/2;
  const place = (group, x, y, pixels, footprint) => {
    if (!group.visible) return;
    // A full strip of cards can leave more room on the opposite side.
    // Keep each cluster on its own flank even when it has to shrink.
    const limits = { ...viewport };
    if (!portrait || group === deck) {
      if (x < .5) limits.right = safe.x(.28)*width;
      else limits.left = safe.x(.72)*width;
    }
    const preferred = { x: safe.x(x)*width, y: safe.y(y)*height };
    const point = pointAt(preferred.x, preferred.y);
    if (!point) return;
    const box = meshBounds(group);
    const ground = box.isEmpty() ? 0 : box.min.y - group.position.y;
    if (!box.isEmpty()) box.translate(new THREE.Vector3(-group.position.x, -box.min.y, -group.position.z));
    const origin = point.clone().project(camera);
    const edge = point.clone().add(new THREE.Vector3(1, 0, 0)).project(camera);
    const unit = Math.abs(edge.x - origin.x) * width / 2;
    let scale = pixels / (unit * (footprint ?? (box.getSize(new THREE.Vector3()).x || 1)));
    // Reserve a readable anchor before fitting any optional study props.
    // A packed 320px six-seat grid can leave just 8px of safe rail.
    const minimum = group === deck ? scale * (7 / pixels) : 0;
    // Perspective changes the silhouette as we move. Reproject the entire
    // grounded mesh box after each correction, including the lantern cluster.
    const projected = new THREE.Box3();
    for (let pass = 0; pass < 18; pass++) {
      point.x = THREE.MathUtils.clamp(point.x, -6, 6);
      point.z = THREE.MathUtils.clamp(point.z, -3.9, 3.9);
      group.position.set(point.x, .36 - ground * scale, point.z);
      group.scale.setScalar(scale);
      if (box.isEmpty()) return;
      projected.min.copy(box.min).multiplyScalar(scale).add(point);
      projected.max.copy(box.max).multiplyScalar(scale).add(point);
      projected.applyMatrix4(projection);
      const left = (1 + projected.min.x)*width/2, right = (1 + projected.max.x)*width/2;
      const top = (1 - projected.max.y)*height/2, bottom = (1 - projected.min.y)*height/2;
      const w = right - left, h = bottom - top;
      if (!footprint && Math.max(w, h) > pixels + .25) {
        scale *= pixels / Math.max(w, h);
        continue;
      }
      const clear = left >= limits.left-.5 && right <= limits.right+.5 &&
        top >= limits.top-.5 && bottom <= limits.bottom+.5 &&
        occupied.every(b => right+1 <= b.left || left >= b.right+1 || bottom+1 <= b.top || top >= b.bottom+1);
      if (clear) {
        occupied.push({ left, top, right, bottom });
        return;
      }
      // Only offer slots reachable on the physical timber. On a very short
      // phone a reserved six-card row can leave just a narrow strip of rail.
      const px = screenX(point.x, point.z), py = screenY(point.z);
      const area = {
        left: Math.max(limits.left, screenX(-6, point.z) + left - px),
        right: Math.min(limits.right, screenX(6, point.z) + right - px),
        top: Math.max(limits.top, screenY(-3.9) + top - py),
        bottom: Math.min(limits.bottom, screenY(3.9) + bottom - py),
      };
      let slot = openCardSlot(area, occupied, Math.ceil(w), Math.ceil(h), preferred, 2);
      if (!slot && group === deck && limits.left === viewport.left) {
        const other = { ...area, left: safe.x(.72)*width,
          right: Math.min(viewport.right, screenX(6, point.z) + right - px) };
        slot = openCardSlot(other, occupied, Math.ceil(w), Math.ceil(h), preferred, 2);
        if (slot) {
          limits.left = other.left;
          limits.right = viewport.right;
        }
      }
      if (!slot) {
        if (scale <= minimum) break;
        scale = Math.max(minimum, scale*.75);
        continue;
      }
      const next = pointAt(px + slot.x - (left + right)/2, py + slot.y - (top + bottom)/2);
      if (next) point.copy(next);
    }
    if (group !== deck) {
      group.visible = false;
      return;
    }
    // A fully occupied layout has no collision-free rectangle. Keep the
    // casket on the safe left flank and let remaining decorations yield.
    const px = (viewport.left + safe.x(.28)*width)/2, py = (viewport.top + viewport.bottom)/2;
    const flank = pointAt(px, py);
    if (flank) {
      flank.x = THREE.MathUtils.clamp(flank.x, -6, 6);
      flank.z = THREE.MathUtils.clamp(flank.z, -3.9, 3.9);
      group.position.set(flank.x, .36-ground*minimum, flank.z);
      group.scale.setScalar(minimum);
      projected.min.copy(box.min).multiplyScalar(minimum).add(flank);
      projected.max.copy(box.max).multiplyScalar(minimum).add(flank);
      projected.applyMatrix4(projection);
      occupied.push({ left:(1+projected.min.x)*width/2, right:(1+projected.max.x)*width/2,
        top:(1-projected.max.y)*height/2, bottom:(1-projected.min.y)*height/2 });
    }
  };

  deck.visible = true;
  place(deck, portrait ? .21 : .16, portrait ? .755 : .62, 32);

  for (let i = 0; i < candles.length; i++) {
    const left = i%2 === 0, outer = i < 2;
    if (portrait) place(candles[i], left ? .055 : .945, outer ? .225 : .725, 21, .78);
    else place(candles[i], left ? .065 : .935, outer ? .30 : .65, compact ? 24 : 22, .78);
  }
  if (portrait) {
    place(book, .20, .19, 38);
    place(orbStand, .80, .19, 38);
    place(coins, .80, .755, 24);
  } else {
    place(book, .08, .48, 44);
    place(orbStand, .925, .445, 40);
    place(coins, .91, .58, 26);
  }
  for (const accent of assets?.accents ?? []) {
    place(accent.wrapper, ...(portrait ? accent.portrait : accent.flank));
    accent.fits = accent.wrapper.visible;
  }
}
