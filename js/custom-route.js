const OrbitCustomRoute = (() => {
  'use strict';
  const { clamp, damp, frameValue, mix, TAU } = OrbitCore;
  const STEP = 2;
  const FIRST = -128;
  const FIELDS = 11;
  const ease = value => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };

  function shapeFeatures(input, c) {
    const gain = (values, scale, min = 0, max = 1.25) => scale === 1 ? values : values?.map(value => clamp(value * scale, min, max));
    const output = { ...input,
      energy: gain(input.energy, c.energyGain), sub: gain(input.sub, c.bassGain),
      accents: gain(input.accents, c.accentGain), drive: gain(input.drive, c.driveGain, 0, 1),
      melody: gain(input.melody, c.melodyGain, -1, 1), momentum: gain(input.momentum, c.momentumGain, 0, 1)
    };
    if (input.sectionTimbre) output.sectionTimbre = { ...input.sectionTimbre,
      frames: c.colorGain === 1 ? input.sectionTimbre.frames : input.sectionTimbre.frames.map(value => value * c.colorGain) };
    if (input.astra) {
      const a = input.astra;
      output.astra = { ...a,
        energy: gain(a.energy, c.energyGain), kick: gain(a.kick, c.bassGain),
        snare: gain(a.snare, c.snareGain), air: gain(a.air, c.airGain),
        pace: gain(a.pace, c.momentumGain * c.driveGain, 0, 1), melody: gain(a.melody, c.melodyGain, -1, 1),
        articulation: gain(a.articulation, c.voiceGain, -1, 1), phrase: gain(a.phrase, c.phraseGain, -1, 1),
        color: gain(a.color, c.colorGain, 0, 1), brightness: gain(a.brightness, c.colorGain, 0, 1)
      };
    }
    if (c.speedSource === 'fast-slow' && output.momentum) {
      output.drive = output.drive.map((value, i) => value * mix(c.momentumFloor, 1, output.momentum[i]));
    }
    return output;
  }

  function director(features, duration, seed, c) {
    if (c.eventSource === 'off') return null;
    if (c.eventSource === 'director') return OrbitDirector.plan(features, duration, seed, c);
    const a = features.astra;
    if (!a) return null;
    const events = [];
    const spacing = c.eventSpacing || clamp(duration * .08, 8.5, 15);
    const limit = c.eventLimit || clamp(Math.round(duration / 22), 1, 9);
    let last = -spacing;
    for (let i = a.fps * 2; i < a.phrase.length - a.fps * 2; i++) {
      const time = i / a.fps;
      if (time - last < spacing || Math.abs(a.phrase[i]) < .15 / c.eventSensitivity) continue;
      const type = a.phrase[i] > 0 ? 'lift' : 'release';
      events.push({ time, type, strength: Math.min(1, Math.abs(a.phrase[i]) * 3) });
      last = time;
      if (events.length >= limit) break;
    }
    return {
      events,
      sample(time, out) {
        const event = events.find(event => Math.abs(time - event.time) < 2.1 * c.eventWidth);
        if (!event) return null;
        const reaction = c[event.type + 'Reaction'];
        if (reaction === 'off') return null;
        const phase = (time - event.time) / (2.1 * c.eventWidth);
        const weight = (1 - phase * phase) ** 2 * event.strength;
        const sign = event.type === 'lift' ? 1 : -1;
        out.pitch = reaction === 'sweep' ? 0 : .36 * weight * c.eventCurve
          * (reaction === 'climb' ? 1 : reaction === 'dive' ? -1 : sign);
        out.yaw = .24 * weight * c.eventCurve;
        out.roll = .3 * weight * c.eventCurve;
        out.radius = -.8 * sign * weight * c.eventCurve;
        out.speed = 13 * sign * weight * c.eventSpeed;
        out.camera = .65 * sign * weight * c.eventCamera;
        return out;
      }
    };
  }

  function speedPlan(features, c) {
    const { fps, drive, energy, momentum } = features;
    const speeds = new Float32Array(energy.length);
    const frame = {};
    let speed = c.speedSource === 'astra' ? c.minSpeed + 2 : c.speedSource === 'constant' ? c.minSpeed
      : c.speedSource === 'fast-slow' && momentum ? mix(c.slowFloor, c.minSpeed + 5, momentum[0]) : Math.min(c.maxSpeed, c.minSpeed + 5);
    let acceleration = 0;
    for (let i = 0; i < speeds.length; i++) {
      let target;
      if (c.speedSource === 'constant') target = c.minSpeed;
      else if (c.speedSource === 'astra' && features.astra) {
        const a = features.astra;
        const intensity = clamp(a.pace[i] / .96, 0, 1) ** c.speedPower;
        target = clamp(c.minSpeed + (c.maxSpeed - c.minSpeed) * intensity + 3 * a.energy[i] * (1 - intensity)
          + 4 * Math.max(0, a.phrase[i]) * intensity, c.minSpeed, c.maxSpeed);
      } else {
        const intensity = clamp((drive[i] - c.speedThreshold) / c.speedRange, 0, 1) ** c.speedPower;
        const floor = c.speedSource === 'fast-slow' && momentum ? mix(c.slowFloor, c.minSpeed, momentum[i]) : c.minSpeed;
        target = floor + (c.maxSpeed - floor) * ease(intensity);
      }
      if (c.speedSource === 'astra') {
        const response = target > speed ? 1.8 * (c.acceleration / 2.7) : 2.6 * (c.deceleration / 1.85);
        const desired = clamp((target - speed) * response, -c.astraBrakeLimit, c.astraAccelLimit);
        acceleration = mix(acceleration, desired, damp(c.astraJerk, 1 / fps));
        speed = clamp(speed + acceleration / fps, c.minSpeed, c.maxSpeed);
      } else speed = mix(speed, target, damp(target > speed ? c.acceleration : c.deceleration, 1 / fps));
      const impulse = c.director?.sample(i / fps, frame)?.speed ?? 0;
      speeds[i] = impulse ? clamp(speed + impulse, Math.min(c.minSpeed, 25), c.boostLimit) : speed;
    }
    return speeds;
  }

  function ribbonWidth(c, difficulty, speed, previous, step, astra = false) {
    const fixed = c.ribbonMode === 'difficulty' ? OrbitSettings.fixedWidths[difficulty] : undefined;
    if (fixed !== undefined) return fixed;
    const pace = c.ribbonMode === 'fixed' ? 0 : ease((speed - c.widthStart) / (c.widthEnd - c.widthStart));
    const target = mix(c.wideRibbon / 360, c.narrowRibbon / 360, pace);
    return mix(previous, target, astra ? damp(3 * (14 / c.widthResponse), step / speed) : damp(1 / c.widthResponse, step));
  }

  function repeatedHills(features, speeds, c) {
    const events = features.bumpEvents;
    if (c.hillHeight === 1 && c.hillWidth === 1) return c.hillSource === 'smooth' && events?.length
      ? OrbitHills.smoothLowSpeed(features.bumps, events, speeds, features.fps) : features.bumps;
    if (!events?.length) return features.bumps?.map(value => value * c.hillHeight);
    const heights = new Float32Array(features.energy.length);
    for (let i = 0; i < events.length; i += 4) {
      const center = events[i];
      const half = Math.max(1, Math.min(events[i + 1] * .47, events[i + 2] * c.hillWidth));
      const height = events[i + 3] * c.hillHeight;
      for (let offset = -Math.floor(half); offset <= half; offset++) {
        const index = center + offset;
        if (index >= 0 && index < heights.length) heights[index] += height * Math.cos(Math.PI * offset / (2 * half)) ** 2;
      }
    }
    return c.hillSource === 'smooth' ? OrbitHills.smoothLowSpeed(heights, events, speeds, features.fps) : heights;
  }

  function create(input, duration, seed, settings) {
    const c = OrbitBuilder.normalize(settings.custom);
    const preset = OrbitBuilder.preset(c.base);
    if (OrbitBuilder.fields.every(field => ['visuals','openings'].includes(field.group) || field.key === 'pattern'
      || c[field.key] === preset[field.key])) {
      const original = new OrbitRoute.Route(input, duration, seed, false, { ...settings, mode: c.base === 'fly-jump' ? 'fly-test-v1' : c.base });
      original.settings = settings;
      original.custom = c;
      const changedOpenings = OrbitBuilder.fields.some(field => field.group === 'openings' && field.key !== 'openCoverage' && c[field.key] !== preset[field.key]);
      if (changedOpenings) {
        if (['off','always'].includes(c.openingSource)) original.openings = [];
        else if (c.openingSource === 'astra') {
          const reference = OrbitAstraRoute.create(input, duration, seed, settings, { ...c, speeds: original.speeds });
          original.openings = reference.openings.map(section => {
            const fullEnd = section.fullStart + (section.fullEnd - section.fullStart) * c.openingLength;
            return { ...section, start: section.fullStart - (section.fullStart - section.start) * c.openingFade,
              fullEnd, end: fullEnd + (section.end - section.fullEnd) * c.openingFade, coverage: (c.coverageSlow + c.coverageFast) / 200 };
          });
        } else {
          const random = OrbitCore.randomStream(seed);
          for (let i = 0; i < 9; i++) random();
          original.openings = OrbitPhrasing.planOpenings(original, random, STEP, c);
        }
      }
      original.openRide = settings.openRide || c.openingSource === 'always';
      configureVisuals(original, input, c);
      if (c.jumpRule === 'on') OrbitJump.attach(original, seed, c);
      return original;
    }
    const features = shapeFeatures(input, c);
    c.director = director(features, duration, seed, c);
    c.speeds = speedPlan(features, c);
    const mode = c.turnSource === 'fast-turn' ? 'fast-turn' : 'main';
    const route = new OrbitRoute.Route(features, duration, seed, false, { ...settings, mode }, c);
    const needsAstra = c.geometrySource !== 'main' || c.turnSource === 'astra' || c.hillSource === 'astra'
      || c.hillSource === 'both' || c.openingSource === 'astra' || c.pattern === 'astra';
    const astra = needsAstra && features.astra ? OrbitAstraRoute.create(features, duration, seed, settings, c) : null;
    route.settings = settings;
    route.custom = c;
    const knots = route.knots;
    if (astra) {
      for (let k = 0; k < knots.length; k += FIELDS) {
        if (c.geometrySource === 'astra') {
          for (let field = 0; field <= 8; field++) knots[k + field] = astra.knots[k + field];
          if (c.base === 'fly-astra') knots[k + 10] = astra.knots[k + 10];
        } else if (c.geometrySource !== 'main') {
          const share = c.geometrySource === 'astra' ? 1 : c.geometryBlend;
          for (const field of [3,4,5,6,7]) knots[k + field] = mix(knots[k + field], astra.knots[k + field], share);
        }
        if (c.turnSource === 'astra') knots[k + 9] = astra.knots[k + 9];
      }
    }
    // Reintegrate the combined tangents so blended curves keep one continuous centreline.
    if (c.geometrySource === 'blend' && astra) {
      for (let k = 0; k < knots.length; k += FIELDS) {
        const norm = Math.hypot(knots[k + 3], knots[k + 4], knots[k + 5]);
        for (let axis = 0; axis < 3; axis++) {
          knots[k + 3 + axis] /= norm;
          knots[k + axis] = k === 0 ? (axis === 2 ? -FIRST : 0)
            : knots[k - FIELDS + axis] + STEP * .5 * (knots[k - FIELDS + axis + 3] + knots[k + axis + 3]);
        }
      }
    }
    const repeated = ['repeated','smooth','both'].includes(c.hillSource) ? repeatedHills(features, c.speeds, c) : null;
    if (repeated) {
      let frame = 0;
      const rises = new Float32Array(knots.length / FIELDS);
      for (let i = 0; i < rises.length; i++) {
        const distance = FIRST + i * STEP;
        while (frame < route.distances.length - 2 && route.distances[frame + 1] < distance) frame++;
        if (distance < 0 || distance > route.distances.at(-1)) continue;
        const alpha = clamp((distance - route.distances[frame]) / (route.distances[frame + 1] - route.distances[frame]), 0, 1);
        const speed = mix(c.speeds[frame], c.speeds[frame + 1], alpha);
        rises[i] = mix(repeated[frame], repeated[frame + 1], alpha) * (1 - .20 * ease((speed - 34) / 59));
      }
      for (let i = 1; i < rises.length - 1; i++) {
        knots[i * FIELDS + 1] += rises[i];
        knots[i * FIELDS + 4] += (rises[i + 1] - rises[i - 1]) / (2 * STEP);
      }
    }
    if (astra && ['astra','both'].includes(c.hillSource) && c.geometrySource === 'main') {
      // Put Astra's sound-timed crests on the chosen Main curve.
      for (const event of features.astra.events) {
        if (event.band > 1) continue;
        const distance = route.distanceAt(event.time);
        const width = Math.max(c.minHillWidth, frameValue(c.speeds, event.time * features.fps) * (event.band === 0 ? .14 : .11)) * c.impactWidth;
        const amount = event.band === 0 ? c.kickHill : -c.snareHill * (1 - .9 * frameValue(features.astra.kick, event.time * features.fps));
        const height = event.strength * amount * width * .30;
        const first = Math.max(1, Math.floor((distance - 3 * width - FIRST) / STEP));
        const last = Math.min(knots.length / FIELDS - 2, Math.ceil((distance + 3 * width - FIRST) / STEP));
        for (let i = first; i <= last; i++) {
          const u = (FIRST + i * STEP - distance) / width;
          const rise = height * Math.exp(-.5 * u * u);
          knots[i * FIELDS + 1] += rise;
          knots[i * FIELDS + 4] -= rise * u / width;
        }
      }
    }
    const origin = -FIRST / STEP * FIELDS;
    route.ribbonOrigin = knots[origin + 9] + .5 * knots[origin + 10];
    if (c.openingSource === 'off') route.openings = [];
    else if (c.openingSource === 'astra' && astra) route.openings = astra.openings.map(section => {
      const coverage = mix(c.coverageSlow, c.coverageFast, .5) / 100;
      const fullEnd = section.fullStart + (section.fullEnd - section.fullStart) * c.openingLength;
      return { ...section, start: section.fullStart - (section.fullStart - section.start) * c.openingFade,
        fullEnd, end: fullEnd + (section.end - section.fullEnd) * c.openingFade, coverage };
    });
    // Main openings were already planned with the route's original PRNG phase.
    route.openRide = settings.openRide || c.openingSource === 'always';
    if (astra && c.geometrySource === 'astra' && c.turnSource === 'astra' && c.speedSource === 'astra') route.features = astra.features;
    configureVisuals(route, features, c);
    if (c.jumpRule === 'on') OrbitJump.attach(route,seed,c);
    return route;
  }

  function configureVisuals(route, features, c) {
    route.flyS = ['fractal','spiral','mandala'].includes(c.pattern);
    if (c.pattern !== 'astra' || !features.astra) { route.astra = null; return; }
    route.astra = features.astra;
    route.timeAt = distance => {
      if (distance <= 0) return distance / route.speeds[0];
      let first = 0, last = route.distances.length - 1;
      if (distance >= route.distances[last]) return last / features.fps + (distance - route.distances[last]) / route.speeds[last];
      while (last - first > 1) {
        const middle = Math.floor((first + last) / 2);
        if (route.distances[middle] <= distance) first = middle;
        else last = middle;
      }
      return (first + (distance - route.distances[first]) / (route.distances[last] - route.distances[first])) / features.fps;
    };
    route.astraAt = (time, out = {}) => {
      const a = features.astra;
      const frame = clamp(time * a.fps, 0, a.energy.length - 1);
      for (const key of ['energy','kick','snare','air','articulation','melody','brightness','color','phrase','pace']) out[key] = frameValue(a[key], frame);
      out.speed = frameValue(route.speeds, frame);
      return out;
    };
  }

  return { create, ribbonWidth };
})();
