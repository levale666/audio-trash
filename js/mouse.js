const OrbitMouse = (() => {
  'use strict';

  const { clamp, damp } = OrbitCore;

  function attach(surface, button, guide, canSteer, sensitivity = () => 7) {
    const locked = () => document.pointerLockElement === surface;
    let pendingAngle = 0;
    let requesting = false;
    let drag;
    let tapped = false;

    function steer(pixels) {
      const factor = 2 ** ((sensitivity() - 7) / 3);
      if (Number.isFinite(pixels)) pendingAngle = clamp(pendingAngle + pixels * .0065 * factor, -.82 * factor, .82 * factor);
    }

    function status(active, fallback = false) {
      button.setAttribute('aria-pressed', String(active));
      guide.textContent = OrbitI18n.t(active ? 'mouseRelease' : 'mouseDrag');
      guide.hidden = !canSteer() || !(active || fallback);
    }

    function reset() {
      pendingAngle = 0;
      requesting = false;
      tapped = false;
      const pointer = drag?.id;
      drag = null;
      if (pointer !== undefined && surface.hasPointerCapture(pointer)) surface.releasePointerCapture(pointer);
      if (locked()) document.exitPointerLock();
      status(false);
    }

    function lockFailed() {
      if (!requesting) return;
      requesting = false;
      status(false, true);
    }

    function requestLock() {
      if (!canSteer() || requesting) return;
      if (locked()) { reset(); return; }
      requesting = true;
      try {
        if (surface.requestPointerLock) surface.requestPointerLock()?.catch(lockFailed);
        else lockFailed();
      } catch { lockFailed(); }
    }

    document.addEventListener('pointerlockchange', () => {
      const active = locked();
      if (active && (!requesting || !canSteer())) {
        document.exitPointerLock();
        return;
      }
      requesting = false;
      pendingAngle = 0;
      if (active) button.blur();
      status(active);
    });
    document.addEventListener('pointerlockerror', lockFailed);
    document.addEventListener('mousemove', event => {
      if (locked() && canSteer()) steer(event.movementX);
    });
    button.addEventListener('click', requestLock);

    // Drag steering also works where the browser does not offer a locked cursor.
    surface.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'mouse' || event.button !== 0 || !canSteer() || locked()) return;
      tapped = false;
      drag = { id: event.pointerId, x: event.clientX, moved: false };
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId || !canSteer() || locked()) return;
      const change = event.clientX - drag.x;
      if (!drag.moved && Math.abs(change) < 3) return;
      drag.x = event.clientX;
      drag.moved = true;
      steer(change);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      surface.addEventListener(type, event => {
        if (drag?.id !== event.pointerId) return;
        tapped = type === 'pointerup' && !drag.moved;
        drag = null;
      });
    }
    surface.addEventListener('click', () => {
      if (!tapped) return;
      tapped = false;
      requestLock();
    });

    return {
      reset,
      step(dt) {
        const factor = 2 ** ((sensitivity() - 7) / 3);
        const step = clamp(pendingAngle * damp(20, dt), -8.2 * dt * factor, 8.2 * dt * factor);
        pendingAngle -= step;
        return step;
      }
    };
  }

  return { attach };
})();
