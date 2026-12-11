// Fly Neon D — next-generation musical flight route:
// 1. Absolute + relative speed (`paceD`): slow ballads stay calm, intense 120-175 BPM flies up to 113.
// 2. Expressive 3D tunnel curves (yaw ~ 22-27 deg/s, ~95-105 deg span) so you truly soar in 3D space.
// 3. Harmonious 3-zone vertical relief with ZERO camera radius-jitter:
//    - Slow (<48): crisp Audiosurf micro-ramps on every rhythmic "pum-pum" & soft intro "tum-tum"
//    - Medium (48..78): rolling sculptural hills + melodic waves
//    - High (>=78): silky gliding flight + subtle rhythmic pulse + 2/4-bar pickup-climb & downbeat-plunge dives
// 4. Contrastive 360° orbital rotation (calm verses -> dramatic chorus & big-accent full-loop spins).
const OrbitNeonDRoute = (() => {
  'use strict';

  const { clamp, mix, damp, frameValue, randomStream } = OrbitCore;
  const STEP = 2;
  const FIRST = -128;
  const FIELDS = 11;
  const ease = v => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

  function create(legacy, duration, seed, settings) {
    const rawNeon = legacy.neon;
    if (!rawNeon) throw new Error(OrbitI18n.t('neonError'));
    const paceRow = rawNeon.paceD ?? rawNeon.pace;
    const n = { ...rawNeon, pace: paceRow };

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
      energy: n.energy, sub: n.kick, drive: paceRow,
      melody: n.melody, tempo: tempoRow, accents
    };

    // 1. Snappy, honest Absolute + Relative speed curve (no sluggish accel cap, no fake 113 on slow ballads!).
    const speeds = route.speeds = new Float32Array(count);
    const distances = route.distances = new Float64Array(count);
    const dirFrame = {};
    let speed = 28;
    for (let i = 0; i < count; i++) {
      const time = i / fps;
      const intensity = clamp(paceRow[i], 0, 1);
      let target = clamp(
        23 + 88 * intensity + 3 * n.energy[i] * (1 - intensity) + 5 * Math.max(0, n.phrase[i]) * intensity,
        23, 111
      );
      const dir = director?.sample(time, dirFrame);
      if (dir) target = clamp(target + dir.speed * .60 * (.45 + .55 * intensity), 23, 113);
      speed = clamp(mix(speed, target, damp(target > speed ? 2.55 : 2.05, 1 / fps)), 23, 113);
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
      out.pace = frameValue(paceRow, frame);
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

    // 2. Flowing musical phrases anchored to 2..4 bar squares, chord shifts & major accents.
    const random = randomStream(seed ^ 0x4E454F44);
    const bigAccents = n.bigAccents ?? [];
    const anchors = [];
    const hasGrid = n.bars.length >= 2 && n.beatConfidence > .18;

    if (hasGrid) {
      let barIdx = 0;
      while (barIdx < n.bars.length) {
        const bar = n.bars[barIdx];
        const f = clamp(Math.round(bar.time * fps), 0, count - 1);
        const intense = paceRow[f] > .62;
        let step = 1;
        while (barIdx + step < n.bars.length) {
          const nextBar = n.bars[barIdx + step];
          const span = nextBar.time - bar.time;
          if (span >= (intense ? 3.2 : 4.2)) break;
          if (span >= 2.0 && (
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
        if (t - last < 3.6) continue;
        if (n.audible[i] < .10) continue;
        const cue = .75 * n.harmFlux[i] + .55 * Math.abs(n.melodyMotion[i]) + .45 * Math.abs(n.phrase[i]);
        if (cue > .28 || t - last > 6.2) {
          anchors.push(t);
          last = t;
        }
      }
    }

    const phrases = [];
    const points = [0, ...anchors.filter(t => t > .8 && t < duration - .6), duration];
    let dirSign = random() < .5 ? -1 : 1;
    let bendSign = random() < .5 ? -1 : 1;
    let streak = 0;
    // Free 360° continuation up to 5 phrases (real full loops!), plus separate expressive 3D tunnel bend direction!
    const continueChance = [1, .64, .50, .34, .18, 0];

    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      const span = end - start;
      if (span < .4) continue;
      const f0 = clamp(Math.floor(start * fps), 0, count - 1);
      const f1 = clamp(Math.ceil(end * fps), f0 + 1, count);
      let sumPace = 0, sumEnergy = 0, sumPres = 0, sumAud = 0;
      for (let k = f0; k < f1; k++) {
        sumPace += paceRow[k];
        sumEnergy += n.energy[k];
        sumPres += n.melodyPresence[k];
        sumAud += n.audible[k];
      }
      const len = f1 - f0;
      const avgPace = sumPace / len;
      const avgEnergy = sumEnergy / len;
      const avgPres = sumPres / len;
      const avgAud = sumAud / len;

      const isRelease = director?.events.some(e => e.type === 'release' && Math.abs(e.time - start) < 1.2);
      const isCalm = avgAud < .08 || (avgPace < .06 && avgPres < .12 && avgEnergy < .08) || (isRelease && avgPace < .16 && avgPres < .18);
      const hasBigAccent = bigAccents.some(a => a.time >= start - .25 && a.time <= end + .15);

      let nextDir = dirSign;
      if (streak && random() >= continueChance[Math.min(streak, 5)]) {
        nextDir = -dirSign;
      }
      if (nextDir !== dirSign) streak = 1;
      else streak++;
      if (streak > 5) { nextDir = -dirSign; streak = 1; }
      dirSign = nextDir;

      // Expressive 3D tunnel bends alternate cleanly across phrases so the tunnel weaves richly through space!
      if (i > 0 && (hasBigAccent || random() < .72)) bendSign = -bendSign;

      // Real breathing pauses on calm/medium direction reversals (gives hands contrast!).
      const tailPause = isCalm ? 1 : hasBigAccent ? .06 : avgPace > .68 ? .10 : avgPace > .34 ? .18 : .25;
      phrases.push({
        start, end, span, direction: dirSign, bendDir: bendSign,
        calm: isCalm,
        tailPause,
        hasBigAccent,
        strength: clamp(.44 + .46 * avgPace + .24 * avgEnergy + .24 * avgPres + (hasBigAccent ? .14 : 0), .32, 1.05)
      });
    }
    if (!phrases.length) {
      phrases.push({ start: 0, end: Math.max(1, duration), span: Math.max(1, duration), direction: 1, bendDir: 1, calm: true, tailPause: 1, hasBigAccent: false, strength: .3 });
    }
    route.phrases = phrases;

    // Precompute BAR-COUNT ROLLERCOASTER SCULPTURE (3/4 & 4/4 meter):
    // Pickup tension climb on last beat before strong downbeat -> exhilarating downhill plunge right on beat 1!
    const barPitch = new Float32Array(count);
    if (hasGrid && n.bars.length >= 2) {
      const stride = n.bpm > 108 ? 4 : 2;
      for (let b = 0; b < n.bars.length; b += stride) {
        const bar = n.bars[b];
        if (bar.time < 1.2 || bar.time > duration - 1.0) continue;
        const barLen = b + 1 < n.bars.length ? clamp(n.bars[b + 1].time - bar.time, 1.0, 3.6) : 2.0;
        const bf = clamp(Math.round(bar.time * fps), 0, count - 1);
        const sp = speeds[bf];
        const glideWeight = ease((sp - 36) / 34) * clamp(.55 + .45 * bar.strength, .4, 1.0) * ease(n.audible[bf]);
        if (glideWeight < .05) continue;
        const leadDur = clamp(barLen * .44, .48, 1.15);
        const plungeDur = clamp(barLen * .68, .68, 1.65);
        const iStart = Math.max(0, Math.floor((bar.time - leadDur) * fps));
        const iMid = clamp(Math.round(bar.time * fps), 0, count - 1);
        const iEnd = Math.min(count - 1, Math.ceil((bar.time + plungeDur) * fps));
        for (let i = iStart; i < iMid; i++) {
          const u = (i / fps - (bar.time - leadDur)) / leadDur;
          barPitch[i] += .28 * glideWeight * Math.sin(Math.PI * clamp(u, 0, 1));
        }
        for (let i = iMid; i <= iEnd; i++) {
          const u = (i / fps - bar.time) / plungeDur;
          barPitch[i] -= .32 * glideWeight * Math.sin(Math.PI * clamp(u, 0, 1));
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
        const env = u * u * (3 - 2 * u);
        accentSpin[i] = Math.max(accentSpin[i], acc.strength * env);
        if (dt >= -.16 && dt <= .55) {
          const fu = dt < 0 ? (dt + .16) / .16 : 1 - dt / .55;
          accentFlare[i] = Math.max(accentFlare[i], acc.strength * Math.sin(Math.PI * fu * .5));
        }
      }
    }

    // 3. Integrate expressive 3D tunnel centerline:
    //    - Rich horizontal 3D curves (yawSpan ~ 90-108 deg, yawDegPerSec ~ 22-27 deg/s, ZERO straight pipe!)
    //    - Multi-scale vertical coaster (melody + bar-count climbs/plunges + speed dive + Director)
    //    - Silky radius (ZERO per-bump camera jitter!)
    //    - Contrastive 360° orbital ribbon (calm verses -> dramatic full-loop chorus & big-accent spins!)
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
      route.neonAt(time + .14, ahead);
      const live = time >= 0 && time <= duration ? 1 : 0;

      while (phraseIdx + 1 < phrases.length && phrases[phraseIdx + 1].start <= time) phraseIdx++;
      const ph = phrases[phraseIdx];
      const pProg = clamp((time - ph.start) / Math.max(.05, ph.span), 0, 1);

      const aud = live * ease(s.audible);
      const dir = live ? director?.sample(time, dFrame) : null;
      const fTime = clamp(time * fps, 0, count - 1);
      const spinSurge = live ? frameValue(accentSpin, fTime) : 0;
      const flare = live ? frameValue(accentFlare, fTime) : 0;

      // EXPRESSIVE 3D HORIZONTAL CURVES (not a straight pipe!):
      // Broad sweeping phrase arcs + gentle harmonic/melodic carve + Director sweeps (~95-105 deg span, ~22-27 deg/s!).
      const arcEnv = ph.calm ? .20 * Math.sin(Math.PI * pProg) : Math.sin(Math.PI * pProg) * ph.strength;
      const activity = ease(.95 * s.pace + .55 * s.energy + .40 * s.melodyPresence);
      const melCurve = .28 * clamp(s.melodyMacro / macroScale, -1, 1) * ease((s.melodyPresence - .15) / .40);
      const waveCarry = .22 * Math.sin(d * .017 + seed * .001) * (.35 + .65 * activity);
      let yawTarget = aud * clamp(
        .82 * ph.bendDir * arcEnv * (.36 + .64 * activity) + melCurve + waveCarry + .28 * ph.bendDir * spinSurge,
        -.92, .92
      );
      if (dir) yawTarget = clamp(yawTarget + dir.yaw * .95, -1.02, 1.02);

      // VERTICAL MACRO COASTER:
      // Melodic intervals + Audiosurf speed dive + 3/4 & 4/4 bar-count climb/plunge + Director!
      const melGate = ease((ahead.melodyPresence - .12) / .38);
      const leadFast = clamp(ahead.melodySlow / leadScale, -1, 1);
      const leadWide = clamp(ahead.melodyMacro / macroScale, -1, 1);
      const highGlide = ease((s.speed - 48) / 38);
      const lead = mix(leadFast, leadWide, .30 + .42 * highGlide) * melGate;
      const speedSlope = .26 * (.42 - ahead.pace) * ease(ahead.energy / .16);
      const fAhead = clamp((time + .16) * fps, 0, count - 1);
      const barSculpt = live ? frameValue(barPitch, fAhead) : 0;
      let pitchTarget = aud * (.46 * lead + speedSlope + barSculpt);
      if (dir) pitchTarget += dir.pitch * 1.20;
      pitchTarget = clamp(pitchTarget, -.80, .80);

      const yawBound = STEP * .022;
      const pitchBound = STEP * .019;
      yaw += clamp((yawTarget - yaw) * damp(.082, STEP), -yawBound, yawBound);
      pitch += clamp((pitchTarget - pitch) * damp(.13, STEP), -pitchBound, pitchBound);

      const tx = Math.sin(yaw) * Math.cos(pitch);
      const ty = Math.sin(pitch);
      const tz = -Math.cos(yaw) * Math.cos(pitch);
      const k = i * FIELDS;
      if (i) {
        x += STEP * .5 * (knots[k - FIELDS + 3] + tx);
        y += STEP * .5 * (knots[k - FIELDS + 4] + ty);
        z += STEP * .5 * (knots[k - FIELDS + 5] + tz);
      }

      // Calm anti-wobble banking (rock-solid horizon even through sweeping 3D turns!).
      const bankTarget = clamp(yaw * .32 + (dir ? dir.roll * .46 : 0), -.48, .48);
      roll += clamp((bankTarget - roll) * damp(.028, STEP), -STEP * .015, STEP * .015);

      // Silky-smooth radius (ZERO per-bump camera jitter!): breathes with speed, phrase, Director & big accents!
      const radTarget = clamp(
        10.3 - 1.35 * s.pace + .35 * s.phrase + .60 * flare + (dir ? dir.radius * .75 : 0),
        8.2, 11.7
      );
      radius = mix(radius, radTarget, damp(.085, STEP));

      // CONTRASTIVE 360° ORBITAL RIBBON:
      // - Calm verses glide gently (~40-75 deg/s) with real breathing pauses so hands rest!
      // - Choruses & BIG ACCENTS sweep freely up to ~150-162 deg/s across full 360° loops!
      // - Consecutive same-direction phrases flow seamlessly without stopping between bars!
      let targetRate = 0;
      if (aud > .02 && !ph.calm) {
        const samePrev = phraseIdx > 0 && phrases[phraseIdx - 1].direction === ph.direction && !phrases[phraseIdx - 1].calm;
        const sameNext = phraseIdx + 1 < phrases.length && phrases[phraseIdx + 1].direction === ph.direction && !phrases[phraseIdx + 1].calm;
        const activeSpan = sameNext ? 1 : (1 - ph.tailPause);
        const attack = samePrev ? 1 : ease(pProg / .20);
        const release = sameNext ? 1 : ease((activeSpan - pProg) / Math.max(.12, activeSpan * .24));
        const phraseEnv = attack * release;
        const vocalLift = .055 * s.melodyPresence * (.45 + .55 * Math.abs(s.melodyMotion));
        // Strong dynamic contrast (pace^1.35) -> relaxed verses (60-80 deg/s), exhilarating chorus spins (145-162 deg/s)!
        const driveContrast = s.pace ** 1.35;
        const baseOrbit = .065 + .265 * driveContrast + .035 * s.energy + vocalLift;
        const accentBoost = .21 * spinSurge;
        const speedScale = clamp(.56 + .44 * (s.speed - 23) / 56, .56, 1.0);
        targetRate = clamp(
          aud * ph.direction * (phraseEnv * baseOrbit * (.62 + .38 * ph.strength) * speedScale + accentBoost),
          -.44, .44
        );
      }

      const targetSlope = clamp(targetRate / s.speed, -.0046, .0046);
      const maxSlopeStep = STEP * .00030;
      const nextSlope = ribbonSlope + clamp((targetSlope - ribbonSlope) * damp(.080, STEP), -maxSlopeStep, maxSlopeStep);
      edge += .5 * STEP * (ribbonSlope + nextSlope);
      ribbonSlope = nextSlope;

      if (fixedWidth === undefined) {
        width = mix(width, mix(1 / 3, .108, ease((s.speed - 34) / 59)), damp(.07, STEP));
      }

      knots.set([x, y, z, tx, ty, tz, roll, radius, s.energy, edge, width], k);
    }

    // 4. HARMONIOUS THREE-ZONE VERTICAL RELIEF (ZERO radius shake!):
    //    - SLOW (< 48): crisp, unmistakable micro-ramps on EVERY rhythmic "pum-pum" & soft intro "tum-tum" (bumpSlow ~ 18-24)
    //    - MEDIUM (48..78): rolling sculptural hills on primary beats & accents (bumpMed ~ 10-13)
    //    - HIGH (>= 78): gliding flight with subtle wide rhythmic pulse on strong beats (bumpFast ~ 4.5-6.5) + big accents!
    const bumpEvents = n.bumpEvents ?? [];
    const cleanBumps = [];
    for (const ev of bumpEvents) {
      if (ev.time < .12 || ev.time > duration - .12) continue;
      const f = clamp(ev.time * fps, 0, count - 1);
      const sp = frameValue(speeds, f);
      const fastBlend = ease((sp - 46) / 36);
      // On slow speed keep every rhythmic pulse; on medium/high keep only strong primary beats (no buzz!).
      const minStr = mix(.20, .48, fastBlend);
      if (!ev.isKick && ev.strength < minStr) continue;
      if (sp >= 76 && !ev.isKick && ev.strength < .56) continue;
      const dist = route.distanceAt(ev.time);
      // Speed-scaled interval: crisp 0.20s micro-ramps on slow -> 0.42s rolling hills on medium -> 0.56s gliding waves on fast!
      const minTimeGap = mix(.20, .56, fastBlend);
      const minDist = Math.max(6.2, minTimeGap * sp * .85);
      const prev = cleanBumps[cleanBumps.length - 1];
      const item = { dist, time: ev.time, gapTime: ev.gap, speed: sp, strength: ev.strength, isKick: ev.isKick, fastBlend };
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
      // 3-zone width: crisp 6.6..8.8m on slow -> elastic 11..15m hills on medium -> wide 16..22m gliding waves on fast!
      const targetHalf = mix(
        clamp(Math.min(.22, b.gapTime * .44) * b.speed, 6.6, 9.2),
        clamp(b.speed * .21, 14.5, 22.0),
        b.fastBlend
      );
      const halfW = Math.min(targetHalf, gapDist * .48);
      if (halfW < 4.8) continue;
      // Strong & tactile on slow & medium; silky subtle glide wave on high speed (NEVER 0, NEVER buzzy!).
      const zoneGain = mix(1.0, .48, ease((b.speed - 62) / 34));
      const rawAmp = (.44 + .52 * b.strength) * zoneGain;
      // Curvature-safe amplitude cap: crisp ~0.44..0.72 on slow and ~0.52..0.82 hills on medium, zero folding!
      const safeAmp = Math.min(rawAmp, halfW * halfW * .0060);

      const i0 = Math.max(1, Math.floor((b.dist - halfW - FIRST) / STEP));
      const i1 = Math.min(knotCount - 2, Math.ceil((b.dist + halfW - FIRST) / STEP));
      for (let i = i0; i <= i1; i++) {
        const u = (FIRST + i * STEP - b.dist) / halfW;
        if (Math.abs(u) >= 1) continue;
        const shape = (1 - u * u) ** 3;
        rises[i] += safeAmp * shape;
      }
    }

    // Grand sculptural crests on BIG MUSICAL ACCENTS (chorus impacts & drops across all speeds!).
    for (const acc of bigAccents) {
      if (acc.time < .2 || acc.time > duration - .2) continue;
      const dist = route.distanceAt(acc.time);
      const f = clamp(acc.time * fps, 0, count - 1);
      const sp = frameValue(speeds, f);
      const halfW = clamp(sp * .36, 16.0, 30.0);
      const amp = Math.min(.70 + .55 * acc.strength, halfW * halfW * .0024);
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
      const start = snap(o.time);
      const sp = frameValue(speeds, clamp(o.time * fps, 0, count - 1));
      const ramp = Math.round(clamp(sp * 1.15, 28, 74) / STEP) * STEP;
      const hold = Math.round(clamp(sp * o.hold, 52, 160) / STEP) * STEP;
      if (route.openings.length && start < route.openings[route.openings.length - 1].end + 48) continue;
      route.openings.push({
        start, fullStart: start + ramp, fullEnd: start + ramp + hold,
        end: start + 2 * ramp + hold, coverage: o.coverage
      });
    }

    return route;
  }

  return { create };
})();
