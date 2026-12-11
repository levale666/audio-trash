// Frozen V0.19c (Neon Blev) route baseline — preserved separately from experimental Fly Neon.
const OrbitNeonBlevRoute = (() => {
  'use strict';

  const { clamp, mix, damp, frameValue, randomStream } = OrbitCore;
  const STEP = 2;
  const FIRST = -128;
  const FIELDS = 11;
  const ease = v => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

  function create(legacy, duration, seed, settings) {
    const rawNeon = legacy.neon;
    if (!rawNeon) throw new Error(OrbitI18n.t('neonError'));
    const n = { ...rawNeon, pace: rawNeon.paceBlev ?? rawNeon.pace, melodySlow: rawNeon.melodySlowBlev ?? rawNeon.melodySlow };

    const route = Object.create(OrbitRoute.Route.prototype);
    const director = OrbitDirector.plan(legacy, duration, seed);
    Object.assign(route, {
      duration, settings, preview: false, flyS: false, astra: null, neon: n,
      director, openRide: settings.openRide === true, openings: []
    });

    const count = n.energy.length;
    const fps = n.fps;
    const accents = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      accents[i] = clamp(Math.max(n.kick[i], n.snare[i] * .85, n.barPulse[i] * .65, n.air[i] * .32), 0, 1);
    }
    const tempoRow = new Float32Array(count).fill(clamp(n.bpm || 115, 65, 180));
    route.features = {
      ...legacy, fps,
      energy: n.energy, sub: n.kick, drive: n.pace,
      melody: n.melody, tempo: tempoRow, accents
    };

    // 1. Rich, progressive speed curve (NO double-smoothstep cliff!):
    //    Smoothly spans slow (24..45), medium (45..80), and fast (80..113) with gradual acceleration.
    const speeds = route.speeds = new Float32Array(count);
    const distances = route.distances = new Float64Array(count);
    const dirFrame = {};
    let speed = 28;
    let accel = 0;
    for (let i = 0; i < count; i++) {
      const time = i / fps;
      const intensity = clamp(n.pace[i], 0, 1);
      // Direct linear mapping (intensity is already gently shaped in neon-analysis.js).
      let target = clamp(
        23 + 84 * intensity + 3 * n.energy[i] * (1 - intensity) + 5 * Math.max(0, n.phrase[i]) * intensity,
        23, 108
      );
      const dir = director?.sample(time, dirFrame);
      if (dir) target = clamp(target + dir.speed * .68, 23, 113);
      const desired = clamp((target - speed) * (target > speed ? 1.55 : 1.95), -28, 22);
      accel = mix(accel, desired, damp(4.6, 1 / fps));
      speed = clamp(speed + accel / fps, 23, 113);
      speeds[i] = speed;
      if (i) distances[i] = distances[i - 1] + (speeds[i - 1] + speed) / (2 * fps);
    }

    route.timeAt = distance => {
      if (distance <= 0) return distance / speeds[0];
      if (distance >= distances[count - 1]) {
        return (count - 1) / fps + (distance - distances[count - 1]) / speeds[count - 1];
      }
      let left = 0;
      let right = count - 1;
      while (right - left > 1) {
        const mid = (left + right) >>> 1;
        if (distances[mid] <= distance) left = mid;
        else right = mid;
      }
      return (left + (distance - distances[left]) / (distances[right] - distances[left])) / fps;
    };

    const melodySlow = n.melodySlow ?? n.melody;
    const accentCurve = n.accentCurve ?? n.barPulse;
    route.neonAt = (time, out = {}) => {
      const frame = clamp(time * fps, 0, count - 1);
      out.energy = frameValue(n.energy, frame);
      out.pace = frameValue(n.pace, frame);
      out.phrase = frameValue(n.phrase, frame);
      out.kick = frameValue(n.kick, frame);
      out.snare = frameValue(n.snare, frame);
      out.air = frameValue(n.air, frame);
      out.melody = frameValue(n.melody, frame);
      out.melodySlow = frameValue(melodySlow, frame);
      out.melodyMotion = frameValue(n.melodyMotion, frame);
      out.melodyPresence = frameValue(n.melodyPresence, frame);
      out.harmFlux = frameValue(n.harmFlux, frame);
      out.beatPulse = frameValue(n.beatPulse, frame);
      out.barPulse = frameValue(n.barPulse, frame);
      out.accent = frameValue(accentCurve, frame);
      out.color = frameValue(n.color, frame);
      out.audible = frameValue(n.audible, frame);
      out.speed = frameValue(speeds, frame);
      return out;
    };

    const robustScale = (row, floor) => {
      const abs = new Float32Array(row.length);
      for (let i = 0; i < row.length; i++) abs[i] = Math.abs(row[i]);
      abs.sort();
      return Math.max(floor, abs[Math.floor((abs.length - 1) * .88)] || 0);
    };
    const leadScale = robustScale(melodySlow, .15);

    // 2. Macro racing phrases anchored to real DOWNBEATS (bars) or chord shifts.
    //    Long, smooth curves (2.5..5.5s) for steering — never rapid side-to-side jitter.
    const random = randomStream(seed ^ 0x4E454F4E);
    const anchors = [];
    const hasGrid = n.bars.length >= 2 && n.beatConfidence > .18;

    if (hasGrid) {
      let barIdx = 0;
      while (barIdx < n.bars.length) {
        const bar = n.bars[barIdx];
        const f = clamp(Math.round(bar.time * fps), 0, count - 1);
        const intense = n.pace[f] > .68;
        let step = 1;
        while (barIdx + step < n.bars.length) {
          const span = n.bars[barIdx + step].time - bar.time;
          if (span >= (intense ? 2.4 : 3.2)) break;
          if (span >= 1.8 && director?.events.some(e => Math.abs(e.time - n.bars[barIdx + step].time) < .6)) break;
          step++;
          if (step >= 4) break;
        }
        anchors.push(bar.time);
        barIdx += step;
      }
    } else {
      let last = 0;
      for (let i = fps; i < count - fps; i += 4) {
        const t = i / fps;
        if (t - last < 3.0) continue;
        if (n.audible[i] < .12) continue;
        const cue = .75 * n.harmFlux[i] + .55 * Math.abs(n.melodyMotion[i]) + .45 * Math.abs(n.phrase[i]);
        if (cue > .28 || t - last > 5.5) {
          anchors.push(t);
          last = t;
        }
      }
    }

    const phrases = [];
    const points = [0, ...anchors.filter(t => t > .8 && t < duration - .6), duration];
    const bigAccents = n.bigAccents ?? [];
    let dirSign = random() < .5 ? -1 : 1;
    let streak = 0;
    // Free 360° tube continuation (matches Fly Test v 1 freedom: up to 4 phrases in one direction -> real full-circle loops!).
    const continueChance = [1, .68, .54, .34, 0];

    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      const span = end - start;
      if (span < .4) continue;
      const f0 = clamp(Math.floor(start * fps), 0, count - 1);
      const f1 = clamp(Math.ceil(end * fps), f0 + 1, count);
      let sumPace = 0, sumEnergy = 0, sumPres = 0, sumMel = 0, sumMot = 0, sumAud = 0;
      for (let k = f0; k < f1; k++) {
        sumPace += n.pace[k];
        sumEnergy += n.energy[k];
        sumPres += n.melodyPresence[k];
        sumMel += n.melody[k];
        sumMot += n.melodyMotion[k];
        sumAud += n.audible[k];
      }
      const len = f1 - f0;
      const avgPace = sumPace / len;
      const avgEnergy = sumEnergy / len;
      const avgPres = sumPres / len;
      const avgMel = sumMel / len;
      const avgMot = sumMot / len;
      const avgAud = sumAud / len;

      // Quiet vocal intros & soft rhythmic passages STAY ACTIVE (only true silence or dead flat pads rest!).
      const isRelease = director?.events.some(e => e.type === 'release' && Math.abs(e.time - start) < 1.2);
      const isCalm = avgAud < .08 || (avgPace < .06 && avgPres < .12 && avgEnergy < .08) || (isRelease && avgPace < .14 && avgPres < .18);

      const hasBigAccent = bigAccents.some(a => a.time >= start - .25 && a.time <= end + .15);
      let nextDir = dirSign;
      const melTrend = avgMot * 1.15 + avgMel * .45;
      // On strong sections or big accents, prefer sweeping continuation to complete thrilling 360° barrel rolls!
      if (streak && random() >= continueChance[Math.min(streak, 4)]) {
        nextDir = -dirSign;
      } else if (avgPres > .35 && Math.abs(melTrend) > .16 && streak >= 2) {
        nextDir = melTrend >= 0 ? 1 : -1;
      }
      if (nextDir !== dirSign) streak = 1;
      else streak++;
      if (streak > 4) { nextDir = -dirSign; streak = 1; }
      dirSign = nextDir;

      const tailPause = isCalm ? 1 : hasBigAccent ? .04 : avgPace > .65 ? .06 : avgPace > .30 ? .11 : .16;
      phrases.push({
        start, end, span, direction: dirSign,
        calm: isCalm,
        tailPause,
        hasBigAccent,
        strength: clamp(.46 + .48 * avgPace + .24 * avgEnergy + .26 * avgPres + (hasBigAccent ? .14 : 0), .35, 1.05)
      });
    }
    if (!phrases.length) {
      phrases.push({ start: 0, end: Math.max(1, duration), span: Math.max(1, duration), direction: 1, calm: true, tailPause: 1, hasBigAccent: false, strength: .3 });
    }
    route.phrases = phrases;

    // Precompute smooth orbital spin surge & tube flare envelopes on BIG MUSICAL ACCENTS!
    const accentSpin = new Float32Array(count);
    const accentFlare = new Float32Array(count);
    for (const acc of bigAccents) {
      const i0 = Math.max(0, Math.floor((acc.time - .18) * fps));
      const i1 = Math.min(count - 1, Math.ceil((acc.time + 1.45) * fps));
      for (let i = i0; i <= i1; i++) {
        const dt = i / fps - acc.time;
        const u = dt < 0 ? (dt + .18) / .18 : 1 - dt / 1.45;
        if (u <= 0) continue;
        const env = (u * u * (3 - 2 * u));
        accentSpin[i] = Math.max(accentSpin[i], acc.strength * env);
        if (dt >= -.12 && dt <= .42) {
          const fu = dt < 0 ? (dt + .12) / .12 : 1 - dt / .42;
          accentFlare[i] = Math.max(accentFlare[i], acc.strength * Math.sin(Math.PI * fu * .5));
        }
      }
    }

    // 3. Integrate smooth base centerline:
    //    - Standard 10.3 tube radius (matches Fly Test v 1 scale, NOT Astra's bloated look!)
    //    - Zero-lag vertical macro slope: only moves when melody/chorus/speed truly changes (no aimless swaying!)
    //    - Smooth racing ribbon with spatial jerk limits (zero sawtooth teeth!)
    const knotCount = Math.ceil((distances[count - 1] + 560 - FIRST) / STEP) + 2;
    const knots = route.knots = new Float64Array(knotCount * FIELDS);
    const fixedWidth = OrbitSettings.fixedWidths[settings.difficulty];

    let x = 0, y = 0, z = -FIRST;
    let yaw = 0, pitch = 0, roll = 0, radius = 10.3;
    let edge = 0, ribbonSlope = 0;
    let width = fixedWidth ?? 1 / 3;
    let phraseIdx = 0;
    const s = {};
    const ahead = {};
    const dFrame = {};

    for (let i = 0; i < knotCount; i++) {
      const d = FIRST + i * STEP;
      const time = route.timeAt(d);
      route.neonAt(time, s);
      // Sample 0.14s ahead for pitch so the smooth pitch follower lands ON THE MUSIC (zero phase lag!).
      route.neonAt(time + .14, ahead);
      const live = time >= 0 && time <= duration ? 1 : 0;

      while (phraseIdx + 1 < phrases.length && phrases[phraseIdx + 1].start <= time) phraseIdx++;
      const ph = phrases[phraseIdx];
      const pProg = clamp((time - ph.start) / Math.max(.05, ph.span), 0, 1);

      const aud = live * ease(s.audible);
      const dir = live ? director?.sample(time, dFrame) : null;

      // HORIZONTAL YAW: wide, smooth racing sweeps tied to macro bar phrases & Director.
      const arcEnv = ph.calm ? 0 : Math.sin(Math.PI * pProg) * ph.strength;
      const activity = ease(1.25 * s.pace + .65 * s.energy + .35 * s.melodyPresence);
      let yawTarget = aud * clamp(.46 * ph.direction * arcEnv * (.30 + .70 * activity), -.72, .72);
      if (dir) yawTarget = clamp(yawTarget + dir.yaw * .88, -.92, .92);

      // VERTICAL MACRO SLOPE (Audiosurf coaster):
      // Quiet/flat parts stay LEVEL so real climbs, drops, and beat bumps stand out clearly!
      const melGate = ease((ahead.melodyPresence - .12) / .38);
      const lead = clamp(ahead.melodySlow / leadScale, -1, 1) * melGate;
      // Like Audiosurf: high speed/energy tilts gently downhill (rush!), calm buildup climbs gently uphill!
      const speedSlope = .26 * (.42 - ahead.pace) * ease(ahead.energy / .16);
      let pitchTarget = aud * (.42 * lead + speedSlope);
      if (dir) pitchTarget += dir.pitch * 1.15;
      pitchTarget = clamp(pitchTarget, -.78, .78);

      const yawBound = STEP * .014;
      const pitchBound = STEP * .018;
      yaw += clamp((yawTarget - yaw) * damp(.042, STEP), -yawBound, yawBound);
      pitch += clamp((pitchTarget - pitch) * damp(.15, STEP), -pitchBound, pitchBound);

      const tx = Math.sin(yaw) * Math.cos(pitch);
      const ty = Math.sin(pitch);
      const tz = -Math.cos(yaw) * Math.cos(pitch);
      const k = i * FIELDS;
      if (i) {
        x += STEP * .5 * (knots[k - FIELDS + 3] + tx);
        y += STEP * .5 * (knots[k - FIELDS + 4] + ty);
        z += STEP * .5 * (knots[k - FIELDS + 5] + tz);
      }

      const fTime = clamp(time * fps, 0, count - 1);
      const spinSurge = live ? frameValue(accentSpin, fTime) : 0;
      const flare = live ? frameValue(accentFlare, fTime) : 0;

      // Calm anti-wobble banking (max ~0.4 deg/m).
      const bankTarget = clamp(yaw * .36 + (dir ? dir.roll * .50 : 0), -.50, .50);
      roll += clamp((bankTarget - roll) * damp(.028, STEP), -STEP * .015, STEP * .015);

      // Standard 10.3 base radius (matching Fly Test v 1 scale) that narrows on speed and breathes wide on big accents!
      const radTarget = clamp(
        10.3 - 1.30 * s.pace + .35 * s.phrase + .65 * flare + (dir ? dir.radius * .75 : 0),
        8.2, 11.7
      );
      radius = mix(radius, radTarget, damp(.10, STEP));

      // FREE 360° ORBITAL RIBBON:
      // - No "floor pendulum": completes full 360° loops through the ceiling!
      // - Vocals/melody glide smoothly even in quiet intros!
      // - BIG MUSICAL ACCENTS launch smooth, thrilling orbital spin surges!
      // - Strictly spatial-jerk-limited -> silky smooth, zero sawtooth teeth!
      let targetRate = 0;
      if (aud > .02 && !ph.calm) {
        const activeSpan = 1 - ph.tailPause;
        const attack = ease(pProg / .18);
        const release = ease((activeSpan - pProg) / Math.max(.10, activeSpan * .22));
        const phraseEnv = attack * release;
        const vocalLift = .090 * s.melodyPresence * (.45 + .55 * Math.abs(s.melodyMotion));
        const baseOrbit = .15 + .23 * s.pace + .045 * s.energy + vocalLift;
        const accentBoost = .17 * spinSurge;
        const speedScale = clamp(.66 + .34 * (s.speed - 23) / 45, .66, 1.0);
        targetRate = clamp(
          aud * ph.direction * (phraseEnv * baseOrbit * (.62 + .38 * ph.strength) * speedScale + accentBoost),
          -.42, .42
        );
      }

      const targetSlope = clamp(targetRate / s.speed, -.0054, .0054);
      const maxSlopeStep = STEP * .00032;
      const nextSlope = ribbonSlope + clamp((targetSlope - ribbonSlope) * damp(.082, STEP), -maxSlopeStep, maxSlopeStep);
      edge += .5 * STEP * (ribbonSlope + nextSlope);
      ribbonSlope = nextSlope;

      if (fixedWidth === undefined) {
        // Keep fast-speed dynamic width crisp and narrow (.108, matching Fly Test v 1).
        width = mix(width, mix(1 / 3, .108, ease((s.speed - 34) / 59)), damp(.07, STEP));
      }

      knots.set([x, y, z, tx, ty, tz, roll, radius, s.energy, edge, width], k);
    }

    // 4. ALL-SPEED AUDIOSURF MICRO-RAMPS + BIG ACCENT CRESTS:
    //    - Crisp, unmistakable cos^2 mini-ramps on EVERY rhythmic "pum-pum" / background "tum-tum" / bass / synth / vocal pulse!
    //    - STRONG & CLEAR on LOW and MEDIUM speeds (never crushed by speed^2!), and gently moderated on TOP speed (1 - 0.28*pace)!
    //    - Zero phase lag, zero mouse jitter, safe non-folding geometry!
    const bumpEvents = n.bumpEvents ?? [];
    const microList = [];
    for (const ev of bumpEvents) {
      if (ev.time < .12 || ev.time > duration - .12) continue;
      const f = clamp(ev.time * fps, 0, count - 1);
      const dist = route.distanceAt(ev.time);
      const sp = frameValue(speeds, f);
      const pc = frameValue(n.pace, f);
      microList.push({ dist, time: ev.time, gapTime: ev.gap, speed: sp, pace: pc, strength: ev.strength, isKick: ev.isKick });
    }
    // Keep crisp spacing (>= 6.4m so rapid low-speed "pum-pum-pum" stays distinct and non-folding!).
    const cleanBumps = [];
    for (const b of microList) {
      const prev = cleanBumps[cleanBumps.length - 1];
      if (prev && b.dist - prev.dist < 6.4) {
        if (b.strength > prev.strength) cleanBumps[cleanBumps.length - 1] = b;
      } else {
        cleanBumps.push(b);
      }
    }

    const rises = new Float32Array(knotCount);
    const squeeze = new Float32Array(knotCount);
    for (let h = 0; h < cleanBumps.length; h++) {
      const b = cleanBumps[h];
      const prevGap = h > 0 ? b.dist - cleanBumps[h - 1].dist : Infinity;
      const nextGap = h + 1 < cleanBumps.length ? cleanBumps[h + 1].dist - b.dist : Infinity;
      const gapDist = Math.min(prevGap, nextGap);
      // Crisp Audiosurf / Fly Test v 1 ramp width: 7.6..13.0m -> 6-8 distinct ripples visible ahead on low speed!
      const halfTime = clamp(Math.min(.23, b.gapTime * .44), .15, .23);
      const halfW = Math.min(clamp(halfTime * b.speed, 7.6, 13.0), gapDist * .48);
      if (halfW < 5.0) continue;
      // Stronger on low & medium speed (where musical impact matters most!), moderated on high speed!
      const speedAtten = 1 - .32 * ease((b.speed - 52) / 46);
      const rawAmp = (.38 + .50 * b.strength) * speedAtten;
      // (1-u^2)^3 has zero slope AND zero curvature at edges -> silky join, crisp crest, curvature*R <= 0.40!
      const safeAmp = Math.min(rawAmp, halfW * halfW * .0064);
      const radPulse = (b.isKick ? .58 : .36) * clamp(b.strength, .25, 1.1) * (.72 + .28 * speedAtten);

      const i0 = Math.max(1, Math.floor((b.dist - halfW - FIRST) / STEP));
      const i1 = Math.min(knotCount - 2, Math.ceil((b.dist + halfW - FIRST) / STEP));
      for (let i = i0; i <= i1; i++) {
        const u = (FIRST + i * STEP - b.dist) / halfW;
        if (Math.abs(u) >= 1) continue;
        const shape = (1 - u * u) ** 3;
        rises[i] += safeAmp * shape;
        squeeze[i] = Math.max(squeeze[i], radPulse * shape);
      }
    }

    // Add gentle, wide sculptural lift on BIG MUSICAL ACCENTS (additive -> zero V-corner intersection!).
    for (const acc of bigAccents) {
      if (acc.time < .2 || acc.time > duration - .2) continue;
      const dist = route.distanceAt(acc.time);
      const f = clamp(acc.time * fps, 0, count - 1);
      const sp = frameValue(speeds, f);
      const halfW = clamp(sp * .32, 14.0, 24.0);
      const amp = Math.min(.42 + .38 * acc.strength, halfW * halfW * .0020);
      const i0 = Math.max(1, Math.floor((dist - halfW - FIRST) / STEP));
      const i1 = Math.min(knotCount - 2, Math.ceil((dist + halfW - FIRST) / STEP));
      for (let i = i0; i <= i1; i++) {
        const u = (FIRST + i * STEP - dist) / halfW;
        if (Math.abs(u) >= 1) continue;
        const shape = (1 - u * u) ** 3;
        rises[i] += amp * shape;
      }
    }

    for (let i = 1; i < knotCount - 1; i++) {
      const k = i * FIELDS;
      if (rises[i] !== 0 || rises[i - 1] !== 0 || rises[i + 1] !== 0) {
        knots[k + 1] += rises[i];
        knots[k + 4] += (rises[i + 1] - rises[i - 1]) / (2 * STEP);
      }
      if (squeeze[i] > 0) {
        knots[k + 7] = Math.max(8.0, knots[k + 7] - squeeze[i]);
      }
    }

    const startIdx = -FIRST / STEP * FIELDS;
    route.ribbonOrigin = knots[startIdx + 9] + .5 * knots[startIdx + 10];

    // 5. Musical tunnel openings anchored to Director lifts/releases & phrase drops.
    const snap = t => Math.round(route.distanceAt(t) / STEP) * STEP;
    let lastOpen = -12;
    const openingTimes = [];
    if (director) {
      for (const ev of director.events) {
        if (ev.time < 5 || ev.time > duration - 4) continue;
        if (ev.time - lastOpen < 12) continue;
        openingTimes.push({ time: ev.time, hold: ev.type === 'lift' ? 2.4 : 2.0, coverage: ev.type === 'lift' ? .24 : .34 });
        lastOpen = ev.time;
      }
    }
    for (let i = fps * 5; i < count - fps * 4; i += 5) {
      const t = i / fps;
      if (openingTimes.some(o => Math.abs(o.time - t) < 13)) continue;
      if (n.phrase[i] < -.18 && n.phrase[i] < n.phrase[i - 5] && n.energy[i] > .12) {
        openingTimes.push({ time: t, hold: 2.1, coverage: .30 });
      }
    }
    openingTimes.sort((a, b) => a.time - b.time);
    for (const o of openingTimes) {
      route.openings.push({
        start: snap(o.time - .7),
        fullStart: snap(o.time + .15),
        fullEnd: snap(o.time + .15 + o.hold),
        end: snap(o.time + .15 + o.hold + 1.0),
        coverage: o.coverage
      });
    }

    return route;
  }

  return { create };
})();
