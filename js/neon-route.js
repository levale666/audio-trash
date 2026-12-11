const OrbitNeonRoute = (() => {
  'use strict';

  const { clamp, mix, damp, frameValue, randomStream } = OrbitCore;
  const STEP = 2;
  const FIRST = -128;
  const FIELDS = 11;
  const ease = v => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

  function create(legacy, duration, seed, settings) {
    const n = legacy.neon;
    if (!n) throw new Error(OrbitI18n.t('neonError'));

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
      const intensity = clamp(n.pace[i], 0, 1) ** 1.16;
      // Rich mid-speed range (45..82) while fast drops & 120+ BPM tracks still hit full 106..113 top speed!
      let target = clamp(
        23 + 89 * intensity + 3 * n.energy[i] * (1 - intensity) + 6 * Math.max(0, n.phrase[i]) * intensity,
        23, 113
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
    const melodyMacro = n.melodyMacro ?? melodySlow;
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
      out.melodyMacro = frameValue(melodyMacro, frame);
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
    const macroScale = robustScale(melodyMacro, .12);

    // 2. Long, flowing racing phrases anchored to 2..4 bar musical squares (NO short "back-and-forth" chatter!).
    const random = randomStream(seed ^ 0x4E454F4E);
    const bigAccents = n.bigAccents ?? [];
    const anchors = [];
    const hasGrid = n.bars.length >= 2 && n.beatConfidence > .18;

    if (hasGrid) {
      let barIdx = 0;
      while (barIdx < n.bars.length) {
        const bar = n.bars[barIdx];
        const f = clamp(Math.round(bar.time * fps), 0, count - 1);
        const intense = n.pace[f] > .65;
        let step = 1;
        while (barIdx + step < n.bars.length) {
          const nextBar = n.bars[barIdx + step];
          const span = nextBar.time - bar.time;
          if (span >= (intense ? 3.8 : 4.8)) break;
          if (span >= 2.2 && (
            director?.events.some(e => Math.abs(e.time - nextBar.time) < .65) ||
            bigAccents.some(a => Math.abs(a.time - nextBar.time) < .45)
          )) break;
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
        if (t - last < 4.0) continue;
        if (n.audible[i] < .12) continue;
        const cue = .75 * n.harmFlux[i] + .55 * Math.abs(n.melodyMotion[i]) + .45 * Math.abs(n.phrase[i]);
        if (cue > .32 || t - last > 6.8) {
          anchors.push(t);
          last = t;
        }
      }
    }

    const phrases = [];
    const points = [0, ...anchors.filter(t => t > .8 && t < duration - .6), duration];
    let dirSign = random() < .5 ? -1 : 1;
    let streak = 0;
    // Free long-arc 360° continuation (matches Fly Test v 1 flow: up to 5 phrases in one direction, no mean-reversion!).
    const continueChance = [1, .68, .55, .38, .22, 0];

    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      const span = end - start;
      if (span < .4) continue;
      const f0 = clamp(Math.floor(start * fps), 0, count - 1);
      const f1 = clamp(Math.ceil(end * fps), f0 + 1, count);
      let sumPace = 0, sumEnergy = 0, sumPres = 0, sumAud = 0;
      for (let k = f0; k < f1; k++) {
        sumPace += n.pace[k];
        sumEnergy += n.energy[k];
        sumPres += n.melodyPresence[k];
        sumAud += n.audible[k];
      }
      const len = f1 - f0;
      const avgPace = sumPace / len;
      const avgEnergy = sumEnergy / len;
      const avgPres = sumPres / len;
      const avgAud = sumAud / len;

      // Quiet vocal intros & soft rhythmic passages STAY ACTIVE (only true silence or dead flat pads rest!).
      const isRelease = director?.events.some(e => e.type === 'release' && Math.abs(e.time - start) < 1.2);
      const isCalm = avgAud < .08 || (avgPace < .06 && avgPres < .12 && avgEnergy < .08) || (isRelease && avgPace < .14 && avgPres < .18);

      const hasBigAccent = bigAccents.some(a => a.time >= start - .25 && a.time <= end + .15);
      let nextDir = dirSign;
      if (streak && random() >= continueChance[Math.min(streak, 5)]) {
        nextDir = -dirSign;
      }
      if (nextDir !== dirSign) streak = 1;
      else streak++;
      if (streak > 5) { nextDir = -dirSign; streak = 1; }
      dirSign = nextDir;

      const tailPause = isCalm ? 1 : hasBigAccent ? .04 : avgPace > .65 ? .05 : avgPace > .30 ? .09 : .14;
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

    // Precompute BAR-COUNT ROLLERCOASTER SCULPTURE (3/4 & 4/4 meter):
    // Builds upward tension on the pickup beat before every 2nd/4th strong downbeat,
    // then crests cleanly and PLUNGES downhill right on beat 1 -> pure gliding rollercoaster feel at mid/high speed!
    const barPitch = new Float32Array(count);
    if (hasGrid && n.bars.length >= 2) {
      const stride = n.bpm > 108 ? 4 : 2;
      for (let b = 0; b < n.bars.length; b += stride) {
        const bar = n.bars[b];
        if (bar.time < 1.2 || bar.time > duration - 1.0) continue;
        const barLen = b + 1 < n.bars.length ? clamp(n.bars[b + 1].time - bar.time, 1.0, 3.6) : 2.0;
        const bf = clamp(Math.round(bar.time * fps), 0, count - 1);
        const sp = speeds[bf];
        // Takes over smoothly as speed rises (where micro-bumps fade out into clean flight!).
        const glideWeight = ease((sp - 36) / 34) * clamp(.55 + .45 * bar.strength, .4, 1.0) * ease(n.audible[bf]);
        if (glideWeight < .05) continue;
        const leadDur = clamp(barLen * .44, .48, 1.15);
        const plungeDur = clamp(barLen * .68, .68, 1.65);
        const iStart = Math.max(0, Math.floor((bar.time - leadDur) * fps));
        const iMid = clamp(Math.round(bar.time * fps), 0, count - 1);
        const iEnd = Math.min(count - 1, Math.ceil((bar.time + plungeDur) * fps));
        // Pickup climb before strong downbeat (tension!)
        for (let i = iStart; i < iMid; i++) {
          const u = (i / fps - (bar.time - leadDur)) / leadDur;
          barPitch[i] += .26 * glideWeight * Math.sin(Math.PI * clamp(u, 0, 1));
        }
        // Exhilarating downhill plunge right on beat 1!
        for (let i = iMid; i <= iEnd; i++) {
          const u = (i / fps - bar.time) / plungeDur;
          barPitch[i] -= .30 * glideWeight * Math.sin(Math.PI * clamp(u, 0, 1));
        }
      }
    }

    // Precompute smooth orbital spin surge & tube flare envelopes on BIG MUSICAL ACCENTS!
    const accentSpin = new Float32Array(count);
    const accentFlare = new Float32Array(count);
    for (const acc of bigAccents) {
      const i0 = Math.max(0, Math.floor((acc.time - .18) * fps));
      const i1 = Math.min(count - 1, Math.ceil((acc.time + 1.55) * fps));
      for (let i = i0; i <= i1; i++) {
        const dt = i / fps - acc.time;
        const u = dt < 0 ? (dt + .18) / .18 : 1 - dt / 1.55;
        if (u <= 0) continue;
        const env = (u * u * (3 - 2 * u));
        accentSpin[i] = Math.max(accentSpin[i], acc.strength * env);
        if (dt >= -.16 && dt <= .55) {
          const fu = dt < 0 ? (dt + .16) / .16 : 1 - dt / .55;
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

      // VERTICAL MACRO SLOPE (Multi-scale rollercoaster: wide melodic intervals + bar-count climbs/plunges + speed dive!):
      const melGate = ease((ahead.melodyPresence - .12) / .38);
      const leadFast = clamp(ahead.melodySlow / leadScale, -1, 1);
      const leadWide = clamp(ahead.melodyMacro / macroScale, -1, 1);
      // Higher speeds shift cleanly from short melodic wiggles to GRAND, sweeping sculptural climbs & dives!
      const highGlide = ease((s.speed - 45) / 40);
      const lead = mix(leadFast, leadWide, .38 + .42 * highGlide) * melGate;
      const speedSlope = .30 * (.42 - ahead.pace) * ease(ahead.energy / .16);
      const fAhead = clamp((time + .16) * fps, 0, count - 1);
      const barSculpt = live ? frameValue(barPitch, fAhead) : 0;
      let pitchTarget = aud * (.46 * lead + speedSlope + barSculpt);
      if (dir) pitchTarget += dir.pitch * 1.20;
      pitchTarget = clamp(pitchTarget, -.82, .82);

      const yawBound = STEP * .014;
      const pitchBound = STEP * .016;
      yaw += clamp((yawTarget - yaw) * damp(.040, STEP), -yawBound, yawBound);
      pitch += clamp((pitchTarget - pitch) * damp(.11, STEP), -pitchBound, pitchBound);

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

      // Silky-smooth radius (ZERO per-bump camera jitter!): breathes gently with speed, phrase, Director & big accents!
      const radTarget = clamp(
        10.3 - 1.35 * s.pace + .35 * s.phrase + .60 * flare + (dir ? dir.radius * .75 : 0),
        8.2, 11.7
      );
      radius = mix(radius, radTarget, damp(.085, STEP));

      // FREE, UNINTERRUPTED 360° ORBITAL GLIDE:
      // - Consecutive same-direction phrases flow seamlessly WITHOUT braking to zero between bars!
      // - Vocals glide gracefully even in quiet intros!
      // - BIG MUSICAL ACCENTS launch smooth, thrilling orbital spin surges!
      // - Strictly spatial-jerk-limited -> silky smooth, zero sawtooth teeth!
      let targetRate = 0;
      if (aud > .02 && !ph.calm) {
        const samePrev = phraseIdx > 0 && phrases[phraseIdx - 1].direction === ph.direction && !phrases[phraseIdx - 1].calm;
        const sameNext = phraseIdx + 1 < phrases.length && phrases[phraseIdx + 1].direction === ph.direction && !phrases[phraseIdx + 1].calm;
        const activeSpan = sameNext ? 1 : (1 - ph.tailPause);
        const attack = samePrev ? 1 : ease(pProg / .18);
        const release = sameNext ? 1 : ease((activeSpan - pProg) / Math.max(.10, activeSpan * .22));
        const phraseEnv = attack * release;
        const vocalLift = .075 * s.melodyPresence * (.45 + .55 * Math.abs(s.melodyMotion));
        const baseOrbit = .105 + .22 * s.pace + .040 * s.energy + vocalLift;
        const accentBoost = .19 * spinSurge;
        const speedScale = clamp(.62 + .38 * (s.speed - 23) / 52, .62, 1.0);
        targetRate = clamp(
          aud * ph.direction * (phraseEnv * baseOrbit * (.62 + .38 * ph.strength) * speedScale + accentBoost),
          -.44, .44
        );
      }

      const targetSlope = clamp(targetRate / s.speed, -.0045, .0045);
      const maxSlopeStep = STEP * .00030;
      const nextSlope = ribbonSlope + clamp((targetSlope - ribbonSlope) * damp(.078, STEP), -maxSlopeStep, maxSlopeStep);
      edge += .5 * STEP * (ribbonSlope + nextSlope);
      ribbonSlope = nextSlope;

      if (fixedWidth === undefined) {
        // Keep fast-speed dynamic width crisp and narrow (.108, matching Fly Test v 1).
        width = mix(width, mix(1 / 3, .108, ease((s.speed - 34) / 59)), damp(.07, STEP));
      }

      knots.set([x, y, z, tx, ty, tz, roll, radius, s.energy, edge, width], k);
    }

    // 4. SPEED-SCALED INTERVAL RELIEF (ZERO motion-sickness buzz! ZERO camera radius shake!):
    //    - LOW speed (< 48): crisp, unmistakable micro-ramps on real rhythmic "pum-pum" & soft intro "tum-tum" (>= 0.24s spacing).
    //    - MEDIUM speed (48..72): spacing & ramp width smoothly expand into elastic rolling waves on strong beats only.
    //    - HIGH speed (>= 74): micro-ramps fade cleanly to ZERO -> pure silky jet-glide, while big bar-count climbs/dives
    //      and sculptural BIG ACCENT crests carry the impact without shaking your head!
    const bumpEvents = n.bumpEvents ?? [];
    const cleanBumps = [];
    for (const ev of bumpEvents) {
      if (ev.time < .12 || ev.time > duration - .12) continue;
      const f = clamp(ev.time * fps, 0, count - 1);
      const sp = frameValue(speeds, f);
      // Micro-bumps dissolve smoothly above speed 58..84 so fast flight (84..113) is 100% silky glide!
      const microFade = 1 - ease((sp - 58) / 26);
      if (microFade < .04) continue;
      // On medium speed, filter out tiny secondary chatter so only primary rhythmic pulses form rolling waves.
      const minStr = mix(.24, .46, ease((sp - 44) / 26));
      if (!ev.isKick && ev.strength < minStr) continue;
      const dist = route.distanceAt(ev.time);
      // Speed-scaled minimum time interval: 0.24s on slow "pum-pum" -> 0.56s rolling waves on medium!
      const minTimeGap = mix(.24, .56, ease((sp - 38) / 34));
      const minDist = Math.max(7.2, minTimeGap * sp);
      const prev = cleanBumps[cleanBumps.length - 1];
      const item = { dist, time: ev.time, gapTime: ev.gap, speed: sp, strength: ev.strength, isKick: ev.isKick, microFade };
      if (prev && (ev.time - prev.time < minTimeGap || dist - prev.dist < minDist)) {
        if (ev.strength > prev.strength) cleanBumps[cleanBumps.length - 1] = item;
      } else {
        cleanBumps.push(item);
      }
    }

    const rises = new Float32Array(knotCount);
    for (let h = 0; h < cleanBumps.length; h++) {
      const b = cleanBumps[h];
      const prevGap = h > 0 ? b.dist - cleanBumps[h - 1].dist : Infinity;
      const nextGap = h + 1 < cleanBumps.length ? cleanBumps[h + 1].dist - b.dist : Infinity;
      const gapDist = Math.min(prevGap, nextGap);
      // Width scales smoothly with speed: crisp 8..10m micro-ramps on slow -> wide 12..17m rolling swells on medium!
      const halfTime = mix(clamp(Math.min(.24, b.gapTime * .45), .16, .24), .30, ease((b.speed - 42) / 26));
      const halfW = Math.min(clamp(halfTime * b.speed, 8.0, 17.0), gapDist * .48);
      if (halfW < 5.5) continue;
      const rawAmp = (.40 + .50 * b.strength) * b.microFade;
      const safeAmp = Math.min(rawAmp, halfW * halfW * .0062);

      const i0 = Math.max(1, Math.floor((b.dist - halfW - FIRST) / STEP));
      const i1 = Math.min(knotCount - 2, Math.ceil((b.dist + halfW - FIRST) / STEP));
      for (let i = i0; i <= i1; i++) {
        const u = (FIRST + i * STEP - b.dist) / halfW;
        if (Math.abs(u) >= 1) continue;
        const shape = (1 - u * u) ** 3;
        rises[i] += safeAmp * shape;
      }
    }

    // Add grand, silky sculptural crests on BIG MUSICAL ACCENTS (chorus hits & drops across ALL speeds!).
    for (const acc of bigAccents) {
      if (acc.time < .2 || acc.time > duration - .2) continue;
      const dist = route.distanceAt(acc.time);
      const f = clamp(acc.time * fps, 0, count - 1);
      const sp = frameValue(speeds, f);
      const halfW = clamp(sp * .36, 16.0, 30.0);
      const amp = Math.min(.65 + .55 * acc.strength, halfW * halfW * .0024);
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
    }
    route.microBumpCount = cleanBumps.length;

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
