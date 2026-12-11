const OrbitHills = (() => {
  'use strict';

  const { clamp, mix } = OrbitCore;

  function smoothLowSpeed(bumps, events, speeds, fps) {
    let hills;
    for (let i = 0; i < events.length; i += 4) {
      const center = events[i];
      const gap = events[i + 1];
      const half = events[i + 2];
      const height = events[i + 3];
      const speed = speeds[center];
      const slow = clamp((52 - speed) / 22, 0, 1);
      const blend = slow * slow * (3 - 2 * slow);
      if (blend === 0) continue;

      // Aim for a longer slope in track units, within the space between musical hits.
      const halfSpan = Math.max(half, Math.min(.47 * gap, .44 * fps, 10.2 * fps / speed));
      const lowHeight = height * clamp(halfSpan * speed / (10 * fps), .35, .94);
      hills ??= Float64Array.from(bumps);
      for (let offset = -Math.floor(halfSpan); offset <= halfSpan; offset++) {
        const frame = center + offset;
        if (frame < 0 || frame >= hills.length) continue;
        const original = Math.abs(offset) <= half ? height * Math.cos(Math.PI * offset / (2 * half)) ** 2 : 0;
        // Both slope and curvature taper to zero where the new hill meets the track.
        const shape = (1 - (offset / halfSpan) ** 2) ** 3;
        hills[frame] += mix(original, lowHeight * shape, blend) - original;
      }
    }
    return hills ? hills.map(value => Math.max(0, value)) : bumps;
  }

  return { smoothLowSpeed };
})();
