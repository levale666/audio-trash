const OrbitDirector = (() => {
  'use strict';

  const { clamp, randomStream } = OrbitCore;
  const LEAD_IN = 1.4;
  const TAIL = 2.8;
  const SHAPES = {
    lift: { pitch: .48, approach: -.16, yaw: .32, roll: .39, radius: -1.25, speed: 1, camera: 1 },
    release: { pitch: -.34, approach: .10, yaw: .26, roll: .32, radius: 1.6, speed: -.55, camera: -.66 },
    shift: { pitch: .20, approach: -.10, yaw: .37, roll: .44, radius: .75, speed: 0, camera: .60 }
  };

  function prefix(length, valueAt) {
    const sums = new Float64Array(length + 1);
    for (let i = 0; i < length; i++) sums[i + 1] = sums[i] + valueAt(i);
    return sums;
  }

  function mean(sums, start, end) {
    return (sums[end] - sums[start]) / (end - start);
  }

  function smooth(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function pulse(time, start, peak, end) {
    return smooth((time - start) / (peak - start)) * smooth((end - time) / (end - peak));
  }

  function contrast(row, frame, width, gap) {
    const left = frame - gap;
    const right = frame + gap;
    return mean(row, right, right + width) - mean(row, left - width, left);
  }

  function sustainedChange(near, far) {
    if (near * far <= 0) return 0;
    return Math.sign(near) * Math.min(Math.abs(near), 1.35 * Math.abs(far));
  }

  function sectionContrast(rows, frame, width, nearGap, farGap) {
    const left = frame - nearGap;
    const right = frame + nearGap;
    const before = mean(rows[0], left - width, left);
    const after = mean(rows[0], right, right + width);
    if (Math.max(before, after) < .09) return null;
    // Require the same change in two disjoint pairs of windows, with a gap to let single hits decay.
    const change = row => sustainedChange(contrast(row, frame, width, nearGap), contrast(row, frame, width, farGap));
    const level = sustainedChange(after - before, contrast(rows[0], frame, width, farGap));
    const drive = change(rows[1]);
    const attacks = change(rows[2]);
    let timbre = 0;
    for (let i = 3; i < rows.length; i++) {
      timbre += Math.abs(change(rows[i]));
    }
    // A quiet tail has a spectral profile too, but its colour is less reliable.
    const audible = smooth(Math.min(before, after) / .22);
    return {
      score: .44 * Math.abs(level) + .25 * Math.abs(drive) + .14 * Math.abs(attacks) + .20 * audible * timbre,
      change: .57 * level + .31 * drive + .12 * attacks,
      power: clamp(.45 * after + .55 * mean(rows[1], right, right + width), 0, 1),
      after
    };
  }

  function accentTime(time, { fps, accents }) {
    const center = Math.round(time * fps);
    const radius = Math.round(.32 * fps);
    let best = center;
    let strength = .30;
    for (let i = center - radius; i <= center + radius; i++) {
      if (accents[i] < accents[i - 1] || accents[i] <= accents[i + 1]) continue;
      const value = accents[i] * (1 - .62 * Math.abs(i - center) / radius);
      if (value <= strength) continue;
      best = i;
      strength = value;
    }
    return best === center ? time : best / fps;
  }

  function plan(features, duration, seed, tuning = null) {
    const profile = features.sectionTimbre;
    if (!profile) return null;
    const { fps, bands, frames } = profile;
    const length = Math.min(Math.floor(duration * fps), frames.length / bands);
    const nearGap = Math.round(.20 * fps);
    const width = Math.round(2.2 * fps);
    const farGap = Math.round(3.4 * fps);
    const margin = farGap + width;
    if (length <= 2 * margin + 2) return null;

    const stride = features.fps / fps;
    const rows = [features.energy, features.drive, features.accents].map(series => {
      const sums = prefix(series.length, i => series[i]);
      return prefix(length, i => mean(sums, i * stride, (i + 1) * stride));
    });
    for (let i = 0; i < bands; i++) rows.push(prefix(length, j => frames[j * bands + i]));

    const candidates = [];
    for (let frame = margin; frame <= length - margin; frame++) {
      const section = sectionContrast(rows, frame, width, nearGap, farGap);
      if (section && (frame <= .84 * length || section.after >= .065)) candidates.push({ frame, ...section });
    }
    if (!candidates.length) return null;

    const scores = candidates.map(candidate => candidate.score).sort((a, b) => a - b);
    const median = scores[Math.floor(scores.length / 2)];
    const deviations = scores.map(score => Math.abs(score - median)).sort((a, b) => a - b);
    const strongest = scores.at(-1);
    const threshold = Math.max(.078, median + 2.7 * deviations[Math.floor(deviations.length / 2)], strongest * .41) / (tuning?.eventSensitivity ?? 1);
    const spacing = tuning?.eventSpacing || clamp(duration * .08, 8.5, 15);
    const limit = tuning?.eventLimit || clamp(Math.round(duration / 22), 1, 9);
    const events = [];
    candidates.sort((a, b) => b.score - a.score);
    for (const candidate of candidates) {
      if (candidate.score < threshold || events.length >= limit) break;
      const time = accentTime(candidate.frame / fps, features);
      if (events.some(event => Math.abs(event.time - time) < spacing)) continue;
      const type = candidate.change > .075 ? 'lift' : candidate.change < -.075 ? 'release' : 'shift';
      const strength = clamp(.46 + 1.8 * (candidate.score - .078) + .18 * candidate.score / strongest, .42, 1);
      events.push({ time, type, strength, power: candidate.power });
    }
    if (!events.length) return null;

    events.sort((a, b) => a.time - b.time);
    const random = randomStream(seed ^ 0x61A7D251);
    for (const event of events) event.direction = random() < .5 ? -1 : 1;
    return { events, sample };

    function sample(time, out) {
      for (const event of events) {
        const elapsed = (time - event.time) / (tuning?.eventWidth ?? 1);
        if (elapsed < -LEAD_IN) break;
        if (elapsed >= TAIL) continue;
        const shape = SHAPES[event.type];
        const approach = event.strength * pulse(elapsed, -LEAD_IN, -.54, .38);
        const curve = event.strength * pulse(elapsed, -.80, .44, TAIL);
        const impact = event.strength * pulse(elapsed, -.16, .32, 1.65);
        out.pitch = shape.pitch * curve + shape.approach * approach;
        out.yaw = event.direction * shape.yaw * (curve - .28 * approach);
        out.roll = event.direction * shape.roll * curve;
        out.radius = shape.radius * curve;
        out.speed = shape.speed * (8 + 15 * event.power) * impact;
        out.camera = shape.camera * (.70 + .30 * event.power) * impact;
        if (tuning) {
          const reaction = tuning[event.type + 'Reaction'];
          if (reaction === 'off') return null;
          if (reaction === 'sweep') out.pitch = 0;
          if (reaction === 'climb') out.pitch = Math.abs(out.pitch);
          if (reaction === 'dive') out.pitch = -Math.abs(out.pitch);
          for (const key of ['pitch', 'yaw', 'roll', 'radius']) out[key] *= tuning.eventCurve;
          out.speed *= tuning.eventSpeed;
          out.camera *= tuning.eventCamera;
        }
        return out;
      }
      return null;
    }
  }

  return { plan };
})();
