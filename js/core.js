const OrbitCore = (() => {
  'use strict';

  const TAU = Math.PI * 2;

  const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const damp = (rate, dt) => -Math.expm1(-rate * dt);
  const wrapTurn = turn => turn - Math.round(turn);

  function randomStream(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function frameValue(values, frame) {
    const i = Math.floor(frame);
    return mix(values[i], values[Math.min(i + 1, values.length - 1)], frame - i);
  }

  function surfaceGeometry(positions, uv, indices) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  return { TAU, clamp, mix, damp, wrapTurn, randomStream, frameValue, surfaceGeometry };
})();
