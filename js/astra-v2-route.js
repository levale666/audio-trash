const OrbitAstraV2Route = (() => {
  'use strict';

  const { clamp, mix, damp, frameValue } = OrbitCore;
  const { RING, Route } = OrbitRoute;
  const FIRST = -128, FIELDS = 11;
  const ease = v => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };

  function travel(route, score) {
    const { fps } = score;
    const speeds = route.speeds = score.speed;
    const distances = route.distances = new Float64Array(speeds.length);
    for (let i = 1; i < speeds.length; i++) {
      distances[i] = distances[i - 1] + (speeds[i - 1] + speeds[i]) / (2 * fps);
    }
  }

  // Add the derivative of a bell-shaped hill to the pitch at each ring.
  // The centre lands on the onset. A radial change is felt even upside down.
  function relief(route, score, count) {
    const hills = new Float32Array(count), pinch = new Float32Array(count);
    const events = score.impacts;
    for (let j = 0; j < events.length; j++) {
      const { frame, strength, kick } = events[j];
      const distance = route.distances[frame], speed = route.speeds[frame];
      const before = j ? distance - route.distances[events[j - 1].frame] : Infinity;
      const after = j + 1 < events.length ? route.distances[events[j + 1].frame] - distance : Infinity;
      const width = clamp(Math.min(.30 * Math.min(before, after), speed * .13), 2.75, 14);
      const signed = (kick ? 1 : -.72) * (.17 + .83 * strength);
      const amplitude = signed * Math.min(.155, .031 * width);
      const center = (distance - FIRST) / RING;
      const span = 3.5 * width / RING;
      const start = Math.max(0, Math.ceil(center - span));
      const end = Math.min(count - 1, Math.floor(center + span));
      for (let i = start; i <= end; i++) {
        const u = (i - center) * RING / width;
        const shape = Math.exp(-.5 * u * u);
        hills[i] -= 1.64872 * amplitude * u * shape;
        pinch[i] += .67 * signed * shape * shape;
      }
    }
    return { hills, pinch };
  }

  // Centre the result between upper and lower slope bounds to treat climbs
  // and dives equally. Smooth the joins symmetrically to preserve hit timing.
  function limitSlope(row, limit) {
    const upper = row.slice();
    for (let i = 1; i < row.length; i++) {
      row[i] = Math.min(row[i], row[i - 1] + limit);
      upper[i] = Math.max(upper[i], upper[i - 1] - limit);
    }
    for (let i = row.length - 2; i >= 0; i--) {
      row[i] = Math.min(row[i], row[i + 1] + limit);
      upper[i] = Math.max(upper[i], upper[i + 1] - limit);
    }
    for (let i = 0; i < row.length; i++) upper[i] = .5 * (row[i] + upper[i]);
    for (let i = 1; i < row.length - 1; i++) row[i] = .25 * (upper[i - 1] + 2 * upper[i] + upper[i + 1]);
  }

  function sculpt(route, score) {
    const { fps, energy } = route.features;
    const count = Math.ceil((route.distances.at(-1) + 560 - FIRST) / RING) + 2;
    const knots = route.knots = new Float64Array(count * FIELDS);
    const fixedWidth = OrbitSettings.fixedWidths[route.settings.difficulty];
    const { hills, pinch } = relief(route, score, count);
    const yaw = new Float32Array(count), pitch = new Float32Array(count);
    let roll = 0, previousTime = 0, rate = 0, center = 0, steer = 0;
    let width = fixedWidth ?? 1 / 3;

    for (let i = 0; i < count; i++) {
      const distance = FIRST + RING * i;
      const time = route.timeAt(distance);
      const frame = clamp(time * fps, 0, energy.length - 1);
      const at = row => frameValue(row, frame);
      const seconds = i ? time - previousTime : 0;
      previousTime = time;
      const sound = at(score.sound) * ease(1 + time * 3) * ease(1 + (route.duration - time) * 3);
      const pace = at(score.pace), e = at(energy);
      const lead = at(score.lead), line = at(score.line), phrase = at(score.phrase);
      const groove = at(score.groove), surge = at(score.surge);
      const turn = frameValue(score.direction, Math.min(frame + 4, energy.length - 1));
      const swell = at(score.drop);
      // In a melody alone the path has a position, not a spin rate. Holding
      // a note can hold a bank but cannot wind the ribbon around the tunnel.
      const bend = .36 * phrase + .18 * line + .37 * turn * groove;
      yaw[i] = sound * (bend + .14 * turn * surge);
      pitch[i] = sound * clamp(.13 * lead + .31 * line + .16 * phrase
        + (.22 + .16 * groove + .15 * Math.abs(phrase)) * swell, -.82, .82);
      const bank = sound * (.50 * bend + .17 * turn * surge);
      roll = mix(roll, bank, damp(4.5, seconds));
      const radius = 10.65 - 1.46 * pace + .65 * surge - pinch[i];

      // Integrate drum-driven rotation independently of the gentle melodic
      // steering. A phrase can reverse a roll without changing flight speed.
      const speed = at(route.speeds);
      const spin = groove * (.06 + .34 * pace * pace + .046 * at(score.push));
      const target = sound * turn * Math.min(.445, spin, .0052 * speed);
      const next = mix(rate, target, damp(10, seconds));
      center += .5 * (rate + next) * seconds;
      rate = next;
      const aim = sound * (.096 * phrase + .02 * line + .023 * turn * surge) * (1 - .63 * groove);
      const limit = Math.max(0, Math.min(.475, .091 + .41 * groove, .006 * speed) - Math.abs(rate)) * seconds;
      steer += clamp((aim - steer) * damp(2.5, seconds), -limit, limit);
      if (fixedWidth === undefined) {
        const desired = mix(1 / 3, .115, ease((speed - 22) / 73)) + .037 * (1 - Math.abs(turn));
        width = mix(width, Math.min(1 / 3, desired), damp(5, seconds));
      }
      const k = i * FIELDS;
      knots[k + 6] = roll;
      knots[k + 7] = radius;
      knots[k + 8] = e;
      knots[k + 9] = center + steer - width * .5;
      knots[k + 10] = width;
    }

    limitSlope(yaw, .014 * RING);
    limitSlope(pitch, .016 * RING);
    for (let i = 0; i < count; i++) pitch[i] += hills[i];
    limitSlope(pitch, .038 * RING);
    for (let i = 0; i < count; i++) {
      const k = i * FIELDS, prev = k - FIELDS;
      knots[k + 3] = Math.sin(yaw[i]) * Math.cos(pitch[i]);
      knots[k + 4] = Math.sin(pitch[i]);
      knots[k + 5] = -Math.cos(yaw[i]) * Math.cos(pitch[i]);
      if (!i) { knots[k + 2] = -FIRST; continue; }
      for (let axis = 0; axis < 3; axis++) {
        knots[k + axis] = knots[prev + axis] + .5 * RING * (knots[prev + 3 + axis] + knots[k + 3 + axis]);
      }
    }
    const origin = -FIRST / RING * FIELDS;
    route.ribbonOrigin = knots[origin + 9] + knots[origin + 10] * .5;
  }

  function create(features, duration, seed, settings) {
    const n = features.astraV2;
    if (!n) throw new Error(OrbitI18n.t('analysisError'));
    const score = OrbitAstraV2Score.plan(n);
    const route = Object.create(Route.prototype);
    // Only the renderer's vertex layout is shared. No Neon analysis or route.
    const sound = { fps: n.fps, energy: score.energy, pace: score.pace, phrase: score.phrase,
      kick: score.kick, snare: score.snare, air: score.air, melody: score.line,
      melodyMotion: score.motion, melodyPresence: n.clarity, harmFlux: n.attack,
      beatPulse: score.note, barPulse: score.gate, accentCurve: score.gate, color: score.color, audible: score.sound };
    Object.assign(route, {
      duration, settings, preview: false, astraV2: true, neon: sound, openRide: settings.openRide === true,
      features: { ...features, fps: n.fps, energy: score.energy, drive: score.pace, sub: score.kick,
        melody: score.lead, accents: score.accents, tempo: features.tempo ?? new Float32Array(n.level.length) },
      impacts: score.impacts, sections: score.sections, arcs: score.arcs, openings: []
    });
    travel(route, score);
    sculpt(route, score);
    OrbitNeonRoute.attachVisuals(route, sound);
    const snap = time => Math.round(route.distanceAt(time) / RING) * RING;
    let last = -12;
    for (const { time, strength, sign } of score.sections) {
      if (time < 3 || time > duration - 4 || time - last < 10 || strength < .57) continue;
      const hold = 1.1 + 1.35 * strength;
      route.openings.push({ start: snap(time - .64), fullStart: snap(time), fullEnd: snap(time + hold),
        end: snap(time + hold + .84), coverage: sign > 0 ? .24 : .32 });
      last = time;
    }
    return route;
  }

  return { create };
})();
