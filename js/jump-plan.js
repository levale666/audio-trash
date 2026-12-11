const OrbitJumpPlan = (() => {
  'use strict';
  const { clamp, frameValue, mix, randomStream } = OrbitCore;
  const DURATION = 1.05;
  const MIN_DURATION = .65;

  function fit(route, ribbonAt, time, duration) {
    const tolerance = Math.min(.16, duration * .2);
    const first = time - tolerance;
    const last = time + duration + tolerance + .2;
    const start = route.distanceAt(first - .2), end = route.distanceAt(last + .2);
    if (!route.openRide && route.openings.some(section => section.start < end && section.end > start)) return null;

    const band = {};
    const steps = Math.ceil((last - first) * Math.max(30, route.features.fps));
    const dt = (last - first) / steps;
    let low = Infinity, high = -Infinity, width = .054, previous;
    for (let i = 0; i <= steps; i++) {
      ribbonAt(route.distanceAt(first + i * dt), band);
      low = Math.min(low, band.center);
      high = Math.max(high, band.center);
      width = Math.min(width, band.halfWidth);
      if (high - low > Math.min(.014, .28 * width)) return null;
      if (i && Math.abs(band.center - previous) / dt > .035) return null;
      previous = band.center;
    }

    let drift = 0;
    for (const phase of [-1, -.5, 0, .5, 1]) {
      const launch = time + phase * tolerance;
      ribbonAt(route.distanceAt(launch), band);
      const center = band.center, launchWidth = band.halfWidth;
      ribbonAt(route.distanceAt(launch + duration), band);
      const shift = Math.abs(band.center - center);
      if (shift > Math.min(.006, .15 * Math.min(width, launchWidth, band.halfWidth))) return null;
      if (band.halfWidth < launchWidth * .9) return null;
      drift = Math.max(drift, shift);
    }
    return { duration, tolerance, drift };
  }

  function plan(route, seed, tuning = null) {
    const duration = tuning?.jumpDuration ?? DURATION;
    const gapScale = tuning?.jumpGap ?? 1;
    const interval = tuning?.jumpInterval ?? 17;
    const random = randomStream(seed ^ 0x4A50F819);
    const { fps, accents, energy, drive, melody } = route.features;
    const ribbonAt = route.ribbonAt.bind(route);
    const lengths = [];
    for (let value = duration; value > MIN_DURATION + .001; value -= .05) lengths.push(value);
    lengths.push(Math.min(duration, MIN_DURATION));
    const events = [];
    let first = Math.min(8.2, route.duration * .38);
    while (first < route.duration - duration - 2) {
      const last = Math.min(route.duration - duration - 1.5, first + 4.8);
      let selected = null, highest = .30;
      for (let i = Math.ceil(first * fps); i < Math.floor(last * fps); i++) {
        if (energy[i] < .09 || accents[i] < accents[i - 1] || accents[i] <= accents[i + 1]) continue;
        const time = i / fps;
        let landing;
        for (const length of lengths) {
          landing = fit(route, ribbonAt, time, length);
          if (landing) break;
        }
        if (!landing) continue;
        const phrase = Math.abs(drive[Math.min(drive.length - 1, i + 30)] - drive[Math.max(0, i - 30)]);
        const contour = melody ? Math.abs(melody[Math.min(melody.length - 1, i + 10)] - melody[Math.max(0, i - 10)]) : 0;
        const score = accents[i] + .45 * phrase + .20 * contour + .045 * random()
          + .08 * landing.duration / duration - 5 * landing.drift;
        if (score > highest) { highest = score; selected = { time, ...landing }; }
      }
      if (!selected) { first = last + .5; continue; }
      const entry = selected.time + selected.duration * (.5 - .22 * gapScale);
      const exit = selected.time + selected.duration * (.5 + .22 * gapScale);
      const start = route.distanceAt(entry), end = route.distanceAt(exit);
      events.push({ ...selected, endTime: selected.time + selected.duration, start, end, rim: (end - start) * .16 });
      const activity = frameValue(drive, clamp(selected.time * fps, 0, drive.length - 1));
      first = selected.time + interval * mix(.72, 1.54, random()) * mix(1.1, .82, activity);
    }
    return { events, duration };
  }
  return { plan, DURATION };
})();
