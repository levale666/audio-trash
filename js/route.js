const OrbitRoute = (() => {
  'use strict';

  const { TAU, clamp, mix, damp, wrapTurn, randomStream, frameValue } = OrbitCore;

  const KNOT_FIELDS = 11;
  const RING = 2;
  const KNOT = RING;
  const FIRST_KNOT = -128;
  const WORLD_UP = new THREE.Vector3(0, 1, 0);

  function newPose() {
    return {
      center: new THREE.Vector3(), forward: new THREE.Vector3(),
      right: new THREE.Vector3(), up: new THREE.Vector3(), radius: 0, heat: 0
    };
  }

  function smoothBetween(previous, first, last, next, t) {
    const slopeIn = (last - previous) * .5;
    const slopeOut = (next - first) * .5;
    const rise = last - first;
    return first + t * (slopeIn + t * (3 * rise - 2 * slopeIn - slopeOut + t * (slopeIn + slopeOut - 2 * rise)));
  }

  function eased(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function openingProgress(section, distance) {
    const entry = (distance - section.start) / (section.fullStart - section.start);
    const exit = (section.end - distance) / (section.end - section.fullEnd);
    return eased(Math.min(entry, exit));
  }

  function fastTurnRate(seed, tuning = null) {
    // The direction and timing from Рабочий-1 (0.03).
    const random = randomStream(seed ^ 0x705AAFA1);
    let phase = random() * TAU;
    const drift = random() * TAU;
    return (distance, seconds, strong, punch, turnSpeed, rate) => {
      const phrasing = .88 + .12 * Math.sin(distance * .003 + drift) * (tuning?.turnSpread ?? 1);
      const timing = tuning ? mix(5.5, 2.32, strong) / mix(tuning.turnSlow, tuning.turnFast, strong) : 1;
      phase += TAU * seconds * (.070 + .088 * strong + .054 * punch) * phrasing * timing;
      const shape = 1.05 + 1.8 * strong + 1.4 * punch;
      const swing = Math.tanh(Math.sin(phase) * shape) / Math.tanh(shape);
      return mix(rate, swing * turnSpeed, damp(tuning ? 8.5 * tuning.turnResponse / 9 : 8.5, seconds));
    };
  }

  class Route {
    constructor(features, duration, seed, preview = false, settings = OrbitSettings.defaults, tuning = null) {
      if (!preview && settings.mode === 'fly-jump') return OrbitJump.create(features,duration,seed,settings);
      if (!preview && settings.mode === 'custom' && !tuning) return OrbitCustomRoute.create(features, duration, seed, settings);
      if (!preview && settings.mode === 'fly-astra') return OrbitAstraRoute.create(features, duration, seed, settings);
      if (!preview && settings.mode === 'fly-astra-v2') return OrbitAstraV2Route.create(features, duration, seed, settings);
      if (!preview && settings.mode === 'fly-neon') return OrbitNeonRoute.create(features, duration, seed, settings);
      if (!preview && settings.mode === 'fly-neon-blev') return OrbitNeonBlevRoute.create(features, duration, seed, settings);
      if (!preview && settings.mode === 'fly-neon-d') return OrbitNeonDRoute.create(features, duration, seed, settings);
      this.tuning = tuning;
      const momentum = !preview && settings.mode === 'fast-slow-test' ? features.momentum : null;
      const drive = momentum ? features.drive.map((value, i) => value * mix(.32, 1, momentum[i])) : features.drive;
      this.features = momentum ? { ...features, drive } : features;
      this.duration = duration;
      this.preview = preview;
      this.settings = settings;
      this.openRide = !preview && settings.openRide === true;
      this.flyS = !preview && settings.mode === 'fly-s';
      const testNeon = !preview && settings.mode === 'fly-test-v1-neon';
      this.director = this.flyS || testNeon || (!preview && settings.mode === 'fly-test-v1')
        ? OrbitDirector.plan(features, duration, seed) : null;
      if (tuning) this.director = tuning.director;
      this.distances = new Float64Array(features.energy.length);
      this.speeds = new Float32Array(features.energy.length);
      const random = randomStream(seed);
      const phase = Array.from({ length: 9 }, () => random() * TAU);
      const eventFrame = {};
      let speed = preview ? 24 : momentum ? mix(24, 36, momentum[0]) : 36;
      for (let i = 0; i < this.speeds.length; i++) {
        const intensity = clamp((drive[i] - .10) / .82, 0, 1);
        const floor = momentum ? mix(24, 31, momentum[i]) : 31;
        const target = preview ? 24 : floor + (93 - floor) * intensity * intensity * (3 - 2 * intensity);
        speed = mix(speed, target, damp(target > speed ? 2.7 : 1.85, 1 / features.fps));
        const impulse = this.director?.sample(i / features.fps, eventFrame)?.speed;
        const flightSpeed = tuning ? tuning.speeds[i] : impulse ? clamp(speed + impulse, 25, 113) : speed;
        this.speeds[i] = flightSpeed;
        if (i > 0) this.distances[i] = this.distances[i - 1] + (this.speeds[i - 1] + flightSpeed) / (2 * features.fps);
      }
      const fastRate = settings.mode === 'fast-turn' ? fastTurnRate(seed, tuning) : null;
      const turns = fastRate ? [] : OrbitPhrasing.planTurns(this.features, duration, seed, tuning);
      const bumps = momentum && features.bumpEvents?.length
        ? OrbitHills.smoothLowSpeed(features.bumps, features.bumpEvents, this.speeds, features.fps) : features.bumps;
      this.buildKnots(phase, turns, fastRate, tuning ? null : bumps);
      this.openings = preview
        ? [{ start: 32, fullStart: 40, fullEnd: 62, end: 72, coverage: .27 },
          { start: 118, fullStart: 126, fullEnd: 141, end: 149, coverage: .36 }]
        : tuning && tuning.openingSource !== 'main' ? [] : OrbitPhrasing.planOpenings(this, random, RING, tuning);
      if (testNeon) OrbitNeonRoute.attachVisuals(this, features.neon);
    }

    timeAt(distance) {
      const { distances, speeds, features: { fps } } = this;
      const count = distances.length;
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
    }

    distanceAt(time) {
      const frame = time * this.features.fps;
      const last = this.distances.length - 1;
      if (frame < 0) return time * this.speeds[0];
      if (frame > last) return this.distances[last] + (time - last / this.features.fps) * this.speeds[last];
      return frameValue(this.distances, frame);
    }

    buildKnots(phase, turns, fastRate, bumps) {
      const { fps, energy, sub, accents, drive, melody } = this.features;
      const c = this.tuning;
      const count = Math.ceil((this.distances.at(-1) + 560 - FIRST_KNOT) / KNOT) + 2;
      // Each knot stores position, tangent, roll, radius, light, and the ribbon's first edge and width.
      this.knots = new Float64Array(count * KNOT_FIELDS);
      const rises = new Float32Array(count);
      let frame = 0;
      let x = 0;
      let y = 0;
      let z = -FIRST_KNOT;
      let yaw = 0;
      let pitch = 0;
      let curveEnergy = 0;
      let curveBass = 0;
      let sectionIntensity = drive[0];
      let heave = 0;
      let phrasedPitch = 0;
      let rollPhase = phase[7];
      let nextTurn = 0;
      let ribbonEdge = 0;
      let ribbonRate = 0;
      const fixedWidth = OrbitSettings.fixedWidths[this.settings.difficulty];
      const eventFrame = {};
      let ribbonWidth = fixedWidth ?? 1 / 3;
      for (let i = 0; i < count; i++) {
        const d = FIRST_KNOT + i * KNOT;
        while (frame < this.distances.length - 2 && this.distances[frame + 1] < d) frame++;
        const alpha = clamp((d - this.distances[frame]) / (this.distances[frame + 1] - this.distances[frame]), 0, 1);
        const e = mix(energy[frame], energy[frame + 1], alpha);
        const b = mix(sub[frame], sub[frame + 1], alpha);
        const hit = mix(accents[frame], accents[frame + 1], alpha);
        const intensity = mix(drive[frame], drive[frame + 1], alpha);
        curveEnergy = mix(curveEnergy, e, damp(1 / 24, KNOT));
        curveBass = mix(curveBass, b, damp(1 / 17, KNOT));
        sectionIntensity = mix(sectionIntensity, intensity, damp(1 / 23, KNOT));
        heave = mix(heave, hit, damp(1 / 13, KNOT));
        if (melody) phrasedPitch = mix(phrasedPitch, mix(melody[frame], melody[frame + 1], alpha), damp(1 / 9, KNOT));
        const strong = eased((sectionIntensity - .43) / .45);
        const punch = strong * clamp(.57 * curveBass + .58 * heave, 0, 1);
        const speed = mix(this.speeds[frame], this.speeds[frame + 1], alpha);
        const pace = eased((speed - 34) / 59);
        const seconds = KNOT / speed;
        const time = (frame + alpha) / fps;
        const event = this.director?.sample(time, eventFrame);

        const curveDistance = c ? d * c.curveFrequency : d;
        let targetYaw = .37 * Math.sin(curveDistance * .010 + phase[0]) + .16 * Math.sin(curveDistance * .024 + phase[1])
          + curveEnergy * ((.23 + .095 * strong) * Math.sin(curveDistance * .040 + phase[2]) + .13 * Math.sin(curveDistance * .058 + phase[3]));
        let targetPitch = .17 * Math.sin(curveDistance * .012 + phase[4]) + .12 * Math.sin(curveDistance * .031 + phase[5])
          + curveBass * .16 * Math.sin(curveDistance * .047 + phase[6]) + .075 * heave + .24 * (.46 - sectionIntensity) + .18 * phrasedPitch;
        if (c) {
          targetYaw = clamp(targetYaw * c.yawScale, -1.2, 1.2);
          targetPitch = clamp(targetPitch * c.pitchScale, -1.1, 1.1);
        }
        if (event) {
          targetYaw += event.yaw;
          targetPitch += event.pitch;
        }
        const yawLimit = KNOT * (c ? c.yawLimit * (.022 + .005 * strong) / .027 : .022 + .005 * strong);
        yaw += clamp((targetYaw - yaw) * damp(c?.yawResponse ?? .16, KNOT), -yawLimit, yawLimit);
        const pitchLimit = (c?.pitchLimit ?? .020) * KNOT;
        pitch += clamp((targetPitch - pitch) * damp(c?.pitchResponse ?? .15, KNOT), -pitchLimit, pitchLimit);
        const tx = Math.sin(yaw) * Math.cos(pitch);
        const ty = Math.sin(pitch);
        const tz = -Math.cos(yaw) * Math.cos(pitch);
        const k = i * KNOT_FIELDS;
        if (i > 0) {
          const previous = k - KNOT_FIELDS;
          x += .5 * KNOT * (this.knots[previous + 3] + tx);
          y += .5 * KNOT * (this.knots[previous + 4] + ty);
          z += .5 * KNOT * (this.knots[previous + 5] + tz);
        }
        rollPhase += KNOT * (.010 + .010 * strong) * (c?.rollFrequency ?? 1);
        let roll = (.49 + .67 * sectionIntensity) * Math.sin(rollPhase) + (.25 + .16 * punch) * Math.sin(d * .034 + phase[8]);
        let radius = 10.3 + .82 * Math.sin(d * .018 + phase[1]) + .44 * Math.sin(d * .042 + phase[6]) - 1.55 * curveEnergy;
        if (c) {
          roll *= c.rollScale;
          radius = c.radius + c.radiusVariation * (.82 * Math.sin(d * .018 + phase[1]) + .44 * Math.sin(d * .042 + phase[6])) - c.radiusEnergy * curveEnergy;
        }
        if (event) {
          roll += event.roll;
          radius += event.radius;
        }
        if (c) radius = Math.max(4.5, radius);
        const turnSpeed = (c?.turnBase ?? .082) + (c?.turnEnergy ?? .29) * sectionIntensity ** (c?.turnPower ?? 1.4) + (c?.turnAccent ?? .095) * punch;
        let rate;
        if (fastRate) {
          rate = fastRate(d, seconds, strong, punch, turnSpeed, ribbonRate);
        } else {
          while (nextTurn < turns.length && time >= turns[nextTurn].end) nextTurn++;
          const turn = turns[nextTurn];
          const envelope = turn ? eased((time - turn.start) / turn.attack) * eased((turn.end - time) / turn.release) : 0;
          const targetRate = turn ? turn.direction * envelope * Math.min(c?.turnLimit ?? .45, turnSpeed * turn.gain) : 0;
          rate = mix(ribbonRate, targetRate, damp(c?.turnResponse ?? 9, seconds));
        }
        if (c?.turnSource === 'off') rate = 0;
        if (c?.turnSource === 'steady') rate = Math.min(c.turnLimit, turnSpeed) * (c.direction === 'left' ? -1 : 1);
        if (c && (c.direction === 'left' || c.direction === 'right')) rate = Math.abs(rate) * (c.direction === 'left' ? -1 : 1);
        if (c?.turnSource === 'fast-turn') rate = clamp(rate, -c.turnLimit, c.turnLimit);
        ribbonEdge += .5 * seconds * (ribbonRate + rate);
        ribbonRate = rate;
        if (c) ribbonWidth = OrbitCustomRoute.ribbonWidth(c, this.settings.difficulty, speed, ribbonWidth, KNOT);
        else if (fixedWidth === undefined) ribbonWidth = mix(ribbonWidth, mix(1 / 3, .108, pace), damp(1 / 14, KNOT));
        if (bumps && d >= 0 && d <= this.distances.at(-1)) {
          rises[i] = mix(bumps[frame], bumps[frame + 1], alpha) * (1 - .20 * pace);
        }
        this.knots.set([x, y, z, tx, ty, tz, roll, radius, e, ribbonEdge, ribbonWidth], k);
      }
      // Add the small hills to position and tangent together for a continuous ride.
      for (let i = 1; i < count - 1; i++) {
        const k = i * KNOT_FIELDS;
        this.knots[k + 1] += rises[i];
        this.knots[k + 4] += (rises[i + 1] - rises[i - 1]) / (2 * KNOT);
      }
      const start = -FIRST_KNOT / KNOT * KNOT_FIELDS;
      this.ribbonOrigin = this.knots[start + 9] + .5 * this.knots[start + 10];
    }

    apertureAt(distance) {
      if (this.openRide) return 1;
      const opening = this.openings.find(section => distance > section.start && distance < section.end);
      return opening ? openingProgress(opening, distance) : 0;
    }

    knotAt(distance) {
      return clamp((distance - FIRST_KNOT) / KNOT, 0, this.knots.length / KNOT_FIELDS - 1.0001);
    }

    ribbonAt(distance, out) {
      const knot = this.knotAt(distance);
      const index = Math.floor(knot);
      const a = index * KNOT_FIELDS;
      const b = a + KNOT_FIELDS;
      const phase = knot - index;
      const knots = this.knots;
      out.halfWidth = .5 * mix(knots[a + 10], knots[b + 10], phase);
      out.center = mix(knots[a + 9], knots[b + 9], phase) + out.halfWidth - this.ribbonOrigin;
      return out;
    }

    pose(distance, out) {
      const knot = this.knotAt(distance);
      const index = Math.floor(knot);
      const t = knot - index;
      const t2 = t * t;
      const t3 = t2 * t;
      const a = index * KNOT_FIELDS;
      const b = a + KNOT_FIELDS;
      const p = this.knots;
      for (let axis = 0; axis < 3; axis++) {
        const from = p[a + axis];
        const to = p[b + axis];
        const first = p[a + axis + 3] * KNOT;
        const last = p[b + axis + 3] * KNOT;
        const position = (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * first
          + (-2 * t3 + 3 * t2) * to + (t3 - t2) * last;
        const tangent = (6 * t2 - 6 * t) * (from - to) + (3 * t2 - 4 * t + 1) * first + (3 * t2 - 2 * t) * last;
        out.center.setComponent(axis, position);
        out.forward.setComponent(axis, tangent);
      }
      out.forward.normalize();
      out.right.crossVectors(out.forward, WORLD_UP).normalize();
      out.up.crossVectors(out.right, out.forward);
      const previous = Math.max(0, a - KNOT_FIELDS);
      const next = Math.min(p.length - KNOT_FIELDS, b + KNOT_FIELDS);
      const roll = smoothBetween(p[previous + 6], p[a + 6], p[b + 6], p[next + 6], t);
      out.right.applyAxisAngle(out.forward, -roll);
      out.up.applyAxisAngle(out.forward, -roll);
      out.radius = smoothBetween(p[previous + 7], p[a + 7], p[b + 7], p[next + 7], t);
      out.heat = mix(p[a + 8], p[b + 8], t);
      return out;
    }
  }

  function fractionInRibbon(from, to, firstWidth, lastWidth) {
    // Keep the offsets continuous when they cross the back of the circle.
    to = from + wrapTurn(to - from);
    let enter = 0;
    let leave = 1;
    for (const side of [-1, 1]) {
      const first = firstWidth + side * from;
      const last = lastWidth + side * to;
      if (first < 0 && last < 0) return 0;
      if (first < 0) enter = Math.max(enter, first / (first - last));
      if (last < 0) leave = Math.min(leave, first / (first - last));
    }
    return Math.max(0, leave - enter);
  }

  function secondsInRibbon(route, startTime, endTime, startAngle, endAngle) {
    const elapsed = endTime - startTime;
    if (elapsed <= 0) return 0;
    const intervals = Math.ceil(elapsed * 60);
    const band = route.ribbonAt(route.distanceAt(startTime), {});
    let offset = wrapTurn(startAngle / TAU - band.center);
    let halfWidth = band.halfWidth;
    let inside = 0;
    for (let i = 1; i <= intervals; i++) {
      const phase = i / intervals;
      route.ribbonAt(route.distanceAt(mix(startTime, endTime, phase)), band);
      const nextOffset = wrapTurn(mix(startAngle, endAngle, phase) / TAU - band.center);
      const visible = route.jump?.visibilityAt(route.distanceAt(mix(startTime,endTime,(i-.5)/intervals))) ?? 1;
      inside += fractionInRibbon(offset, nextOffset, halfWidth, band.halfWidth) * visible;
      offset = nextOffset;
      halfWidth = band.halfWidth;
    }
    return elapsed * inside / intervals;
  }

  return { RING, Route, newPose, openingProgress, secondsInRibbon };
})();
