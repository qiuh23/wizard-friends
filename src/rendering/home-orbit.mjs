import { MathUtils, Vector2 } from 'three';
import { orbitHomeCamera } from './table-framing.mjs';

// All easing uses the scene clock. No separate RAF or release timer to suspend.
export class HomeOrbit {
  constructor(host, enabled) {
    this.host = host;
    this.pointer = new Vector2();
    this.parallax = new Vector2();
    this.reset();
    const ignores = event => !enabled() || event.target.closest?.('button, .home-stage-toggle');
    const start = event => {
      if (this.drag || event.button !== 0 || event.isPrimary === false || ignores(event)) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: this.yaw, pitch: this.pitch };
      this.pointer.set(0, 0);
      host.setPointerCapture(event.pointerId);
    };
    const move = event => {
      if (ignores(event)) return;
      const drag = this.drag;
      const rect = host.getBoundingClientRect();
      if (drag) {
        if (drag.id !== event.pointerId) return;
        this.yaw = MathUtils.clamp(drag.yaw + (drag.x - event.clientX) * .85 / rect.width, -.30, .30);
        this.pitch = MathUtils.clamp(drag.pitch + (event.clientY - drag.y) * .48 / rect.height, -.10, .13);
      } else if (event.pointerType === 'mouse') {
        this.pointer.set(MathUtils.clamp(2 * (event.clientX - rect.left) / rect.width - 1, -1, 1),
          MathUtils.clamp(1 - 2 * (event.clientY - rect.top) / rect.height, -1, 1));
      }
    };
    const end = event => {
      if (this.drag?.id !== event.pointerId) return;
      this.drag = null;
      this.release = { time: this.time, yaw: this.yaw, pitch: this.pitch };
    };
    this.events = { pointerdown: start, pointermove: move, pointerup: end, pointercancel: end,
      lostpointercapture: end, pointerleave: () => this.pointer.set(0, 0) };
    for (const [type, handler] of Object.entries(this.events)) host.addEventListener(type, handler);
  }

  reset() {
    const drag = this.drag;
    this.drag = this.release = null;
    if (drag && this.host.hasPointerCapture(drag.id)) this.host.releasePointerCapture(drag.id);
    this.pointer.set(0, 0);
    this.parallax.set(0, 0);
    this.yaw = this.pitch = this.time = 0;
  }

  update(camera, pose, time, still) {
    if (still) {
      this.reset();
      orbitHomeCamera(camera, pose, 0, 0);
      return;
    }
    const elapsed = Math.max(0, time - this.time);
    this.time = time;
    if (!this.drag && this.release) {
      const weight = 1 - MathUtils.smoothstep(time - this.release.time, 1400, 3600);
      this.yaw = this.release.yaw * weight;
      this.pitch = this.release.pitch * weight;
      if (!weight) this.release = null;
    }
    const { x, y } = this.parallax.lerp(this.pointer, 1 - Math.exp(-elapsed / 320));
    orbitHomeCamera(camera, pose,
      this.yaw + x * .032 + .022 * Math.sin(time * 2 * Math.PI / 26000),
      this.pitch + y * .018 + .008 * Math.sin(time * 2 * Math.PI / 19000));
  }

  dispose() {
    this.reset();
    for (const [type, handler] of Object.entries(this.events)) this.host.removeEventListener(type, handler);
  }
}
