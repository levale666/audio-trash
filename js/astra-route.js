const OrbitAstraRoute = (() => {
  'use strict';
  const { clamp, mix, damp, frameValue, randomStream, TAU } = OrbitCore;
  const STEP = 2, FIRST = -128, FIELDS = 11;
  const ease = v => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

  function create(legacy, duration, seed, settings, tuning = null) {
    const a = legacy.astra;
    if (!a) throw new Error(OrbitI18n.t('astraError'));
    const route = Object.create(OrbitRoute.Route.prototype);
    Object.assign(route, { duration, settings, preview: false, flyS: false, astra: a,
      director: null, openRide: settings.openRide === true, openings: [] });
    const count = a.energy.length, fps = a.fps;
    route.features = { ...legacy, fps, energy: a.energy, sub: a.kick, drive: a.pace,
      melody: a.melody, tempo: a.tempo,
      accents: a.kick.map((v, i) => clamp(Math.max(v, a.snare[i] * .85, a.air[i] * .38), 0, 1)) };
    const speeds = route.speeds = tuning?.speeds ?? new Float32Array(count);
    const distances = route.distances = new Float64Array(count);
    let speed = 25, acceleration = 0;
    for (let i = 0; i < count; i++) {
      // Keep the existing 113 ceiling. Loud pads alone cannot request a fast ride.
      const intensity = clamp(a.pace[i] / .96, 0, 1);
      const target = clamp(23 + 90 * intensity + 3 * a.energy[i] * (1 - intensity)
        + 4 * Math.max(0, a.phrase[i]) * intensity, 23, 113);
      const desired = clamp((target - speed) * (target > speed ? 1.8 : 2.6), -36, 29);
      acceleration = mix(acceleration, desired, damp(6, 1 / fps));
      speed = clamp(speed + acceleration / fps, 23, 113);
      if (!tuning) speeds[i] = speed;
      if (i) distances[i] = distances[i - 1] + (speeds[i - 1] + (tuning ? speeds[i] : speed)) / (2 * fps);
    }
    route.timeAt = distance => {
      if (distance <= 0) return distance / speeds[0];
      if (distance >= distances[count - 1]) return (count - 1) / fps + (distance - distances[count - 1]) / speeds[count - 1];
      let left = 0, right = count - 1;
      while (right - left > 1) { const mid = (left + right) >>> 1; if (distances[mid] <= distance) left = mid; else right = mid; }
      return (left + (distance - distances[left]) / (distances[right] - distances[left])) / fps;
    };
    route.astraAt = (time, out = {}) => {
      const frame = clamp(time * fps, 0, count - 1);
      for (const name of ['energy', 'kick', 'snare', 'air', 'articulation', 'melody', 'brightness', 'color', 'phrase', 'pace']) out[name] = frameValue(a[name], frame);
      out.speed = frameValue(speeds, frame);
      return out;
    };

    // Normalize expressive contour independently of loudness and travel speed. A quiet
    // lead must still have a full climb/descent, without magnifying numerical noise.
    const scale = (row, floor) => {
      const sorted = Array.from(row, Math.abs).sort((a, b) => a - b);
      return Math.max(floor, sorted[Math.floor((sorted.length - 1) * .85)]);
    };
    const leadScale = scale(a.melody, .16), voiceScale = scale(a.articulation, .30);
    // Phrase anchors come from actual arrivals and changes, never distance oscillators.
    const random = randomStream(seed ^ 0xA57A14);
    const gestures = [{ time: 0, direction: random() < .5 ? -1 : 1, vertical: 1, strength: .65 }];
    let last = 0, lastReversal = 0, direction = gestures[0].direction;
    for (let i = 12; i < count - 12; i++) {
      const time = i / fps, gap = time - last;
      const contour = Math.abs(a.melody[i + 10] - a.melody[i - 10]);
      const change = Math.abs(a.phrase[i + 10] - a.phrase[i - 10]);
      const cue = .55 * a.snare[i] + .35 * a.kick[i] + .65 * contour + .75 * change;
      const minGap = tuning ? mix(tuning.turnSlow, tuning.turnFast, a.pace[i]) : mix(3.8, 2.6, a.pace[i]);
      if (gap < minGap || cue < .28 || a.energy[i] < .07) continue;
      const previousDirection = direction;
      if (time - lastReversal > mix(8, 6, a.pace[i])) direction = -direction;
      else if (contour > .20) direction = Math.sign(a.melody[i + 10] - a.melody[i - 10]);
      else if (random() > .38 || gap > 6) direction = -direction;
      if (direction !== previousDirection) lastReversal = time;
      if (tuning?.direction === 'alternate') direction = -gestures.at(-1).direction;
      if (tuning?.direction === 'random') direction = random() < .5 ? -1 : 1;
      if (tuning?.direction === 'left') direction = -1;
      if (tuning?.direction === 'right') direction = 1;
      const vertical = Math.sign(a.melody[i + 10] - a.melody[i - 10] + .6 * (a.phrase[i + 10] - a.phrase[i - 10])) || 1;
      gestures.push({ time, direction, vertical, strength: clamp(.6 + cue, .6, 1) });
      last = time;
    }
    route.gestures = gestures;
    // Pitch lobes put a crest under each bass arrival and a valley under a middle
    // arrival. At low speed they become wider roads, not vanishingly small bumps.
    const impacts = a.events.filter(event => event.band < 2).map(event => ({
      distance: route.distanceAt(event.time),
      width: Math.max(tuning?.minHillWidth ?? 9, frameValue(speeds, event.time * fps) * (event.band === 0 ? .14 : .11)) * (tuning?.impactWidth ?? 1),
      amount: event.strength * (event.band === 0 ? tuning?.kickHill ?? .46 : -(tuning?.snareHill ?? .29) * (1 - .9 * frameValue(a.kick, event.time * fps)))
        * (tuning && !['astra','both'].includes(tuning.hillSource) ? 0 : 1)
    }));
    const knotCount = Math.ceil((distances[count - 1] + 560 - FIRST) / STEP) + 2;
    const knots = route.knots = new Float64Array(knotCount * FIELDS);
    const fixedWidth = OrbitSettings.fixedWidths[settings.difficulty];
    let x = 0, y = 0, z = -FIRST, yaw = 0, pitch = 0, roll = 0, radius = tuning?.radius ?? 10.8;
    let edge = 0, ribbonRate = 0, width = fixedWidth ?? 1 / 3, gestureIndex = 0, impactIndex = 0;
    const sample = {};
    const eventFrame = {};
    for (let i = 0; i < knotCount; i++) {
      const d = FIRST + i * STEP, time = route.timeAt(d);
      route.astraAt(time, sample);
      const live = time >= 0 && time <= duration ? 1 : 0;
      const seconds = STEP / sample.speed;
      while (gestureIndex + 1 < gestures.length && gestures[gestureIndex + 1].time <= time) gestureIndex++;
      const gesture = gestures[gestureIndex];
      const end = Math.min(gesture.time + 6, gestures[gestureIndex + 1]?.time ?? gesture.time + 4.5);
      const progress = clamp((time - gesture.time) / (end - gesture.time), 0, 1);
      const audible = live * ease(sample.energy / .13);
      const lead = clamp(sample.melody / leadScale, -1, 1);
      const voice = clamp(sample.articulation / voiceScale, -1, 1);
      const bend = gesture.direction * Math.sin(Math.PI * progress * (tuning?.curveFrequency ?? 1)) * gesture.strength;
      const hill = gesture.vertical * Math.sin(TAU * progress * (tuning?.curveFrequency ?? 1)) * gesture.strength;
      // Advance the target slightly to compensate the bounded pitch follower. The
      // player's centerline, not the camera offset, carries the musical impact.
      const impactDistance = d + sample.speed * .10;
      while (impactIndex < impacts.length && impacts[impactIndex].distance < impactDistance - 50) impactIndex++;
      let impact = 0;
      for (let j = impactIndex; j < impacts.length && impacts[j].distance < impactDistance + 50; j++) {
        const hit = impacts[j], u = (impactDistance - hit.distance) / hit.width;
        if (Math.abs(u) < 3) impact -= hit.amount * u * Math.exp(.5 * (1 - u * u));
      }
      let yawTarget = audible * clamp(.76 * bend + .28 * lead, -.95, .95);
      let pitchTarget = clamp(audible * (.42 * hill + (tuning?.astraLead ?? .43) * lead + (tuning?.astraVoice ?? .16) * voice
        + (tuning?.astraPhrase ?? .40) * sample.phrase) + clamp(impact, -.50, .50), -.90, .90);
      const transition = tuning?.director?.sample(time, eventFrame);
      if (tuning) {
        yawTarget *= tuning.yawScale;
        pitchTarget *= tuning.pitchScale;
        if (transition) { yawTarget += transition.yaw; pitchTarget += transition.pitch; }
      }
      const beforeYaw = yaw;
      const yawBound = STEP * (tuning?.yawLimit ?? .024);
      const pitchBound = STEP * (tuning?.pitchLimit ?? .028);
      yaw += clamp((yawTarget - yaw) * damp(tuning ? 4 * tuning.yawResponse / .16 : 4, seconds), -yawBound, yawBound);
      pitch += clamp((pitchTarget - pitch) * damp(tuning ? 8 * tuning.pitchResponse / .15 : 8, seconds), -pitchBound, pitchBound);
      const tx = Math.sin(yaw) * Math.cos(pitch), ty = Math.sin(pitch), tz = -Math.cos(yaw) * Math.cos(pitch);
      const k = i * FIELDS;
      if (i) { x += STEP * .5 * (knots[k - FIELDS + 3] + tx); y += STEP * .5 * (knots[k - FIELDS + 4] + ty); z += STEP * .5 * (knots[k - FIELDS + 5] + tz); }
      // Banking follows actual curvature, with melodic phrasing rather than a distance oscillator.
      roll = mix(roll, clamp((yaw - beforeYaw) / STEP * 22 + audible * (.36 * bend + .12 * lead), -.95, .95), damp(3, seconds));
      const radiusTarget = tuning ? tuning.radius + tuning.radiusVariation * (.55 * sample.phrase - .20 * sample.kick)
        - tuning.radiusEnergy * sample.pace + (transition?.radius ?? 0)
        : 10.8 - 1.35 * sample.pace + .55 * sample.phrase - .20 * sample.kick;
      radius = mix(radius, radiusTarget, damp(3, seconds));
      const bank = tuning ? roll * tuning.rollScale * (.5 + .5 * Math.cos((tuning.rollFrequency - 1) * progress * Math.PI))
        + (transition?.roll ?? 0) : roll;
      const tubeRadius = tuning ? Math.max(4.5, radius) : radius;
      // Orbit has its own sustained intent: lead and rhythm shape its pace, but
      // cannot cancel it into a straight lane. Phrase changes choose reversals.
      const activity = .4 + .6 * ease(2 * sample.pace + .65 * Math.abs(lead) + .5 * Math.abs(voice));
      let targetRate = audible * gesture.direction * activity * (.15 + .19 * sample.pace
        + .04 * Math.abs(lead) + .04 * sample.kick + .025 * sample.snare);
      if (tuning) targetRate = clamp(targetRate * (tuning.turnBase + tuning.turnEnergy * sample.pace ** tuning.turnPower
        + tuning.turnAccent * sample.kick) / (.082 + .29 * sample.pace ** 1.4 + .095 * sample.kick), -tuning.turnLimit, tuning.turnLimit);
      const nextRate = mix(ribbonRate, targetRate, damp(tuning ? 4.2 * tuning.turnResponse / 9 : 4.2, seconds));
      edge += .5 * seconds * (ribbonRate + nextRate); ribbonRate = nextRate;
      if (tuning) width = OrbitCustomRoute.ribbonWidth(tuning, settings.difficulty, sample.speed, width, STEP, true);
      else if (fixedWidth === undefined) width = mix(width, mix(1 / 3, .108, ease((sample.speed - 34) / 59)), damp(3, seconds));
      knots.set([x, y, z, tx, ty, tz, bank, tubeRadius, sample.energy, edge, width], k);
    }
    const start = -FIRST / STEP * FIELDS;
    route.ribbonOrigin = knots[start + 9] + .5 * knots[start + 10];
    // Open the architecture at musical releases; never on a free-running timer.
    let lastOpening = -10;
    for (let i = fps * 3; i < count - fps * 3; i += 5) {
      const time = i / fps;
      if (time - lastOpening < 10 / (tuning?.openingFrequency ?? 1) || a.phrase[i] > -.16 || a.phrase[i] >= a.phrase[i - 5] || a.energy[i] < .10) continue;
      const snap = t => Math.round(route.distanceAt(t) / STEP) * STEP;
      route.openings.push({ start: snap(time - .8), fullStart: snap(time + .2), fullEnd: snap(time + 2.2), end: snap(time + 3.3), coverage: .30 });
      lastOpening = time;
    }
    return route;
  }
  return { create };
})();
