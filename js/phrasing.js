const OrbitPhrasing = (() => {
  'use strict';

  const { clamp, frameValue, mix, randomStream } = OrbitCore;

  function signalAt(features, values, time) {
    return values ? frameValue(values, clamp(time * features.fps, 0, values.length - 1)) : 0;
  }

  function cueAt(features, time) {
    const { melody, drive, accents } = features;
    const before = signalAt(features, melody, time - .26);
    const note = signalAt(features, melody, time);
    const after = signalAt(features, melody, time + .30);
    const attack = signalAt(features, melody, time + .09) - signalAt(features, melody, time - .09);
    return {
      time,
      contour: clamp(.38 * Math.abs(after - before) + .49 * Math.abs(attack) + .21 * Math.abs(after + before - 2 * note), 0, 1),
      accent: clamp(signalAt(features, accents, time), 0, 1),
      change: signalAt(features, drive, time + .76) - signalAt(features, drive, time - .48)
    };
  }

  function findCue(features, first, preferred, last, weight) {
    const target = clamp(preferred, first, last);
    const radius = Math.max(.08, target - first, last - target);
    let best = cueAt(features, target);
    let highest = weight(best);
    for (let time = first; time <= last; time += .08) {
      const cue = cueAt(features, time);
      const score = weight(cue) - .17 * Math.abs(time - target) / radius;
      if (score > highest) {
        best = cue;
        highest = score;
      }
    }
    return best;
  }

  const turnCue = cue => .56 * cue.accent + .78 * cue.contour + .82 * Math.abs(cue.change);
  const revealCue = cue => .44 * cue.accent + .85 * cue.contour + 1.45 * Math.abs(cue.change);
  const closeCue = cue => .23 * cue.accent + .57 * cue.contour + 1.18 * Math.max(0, -cue.change);

  function planTurns(features, duration, seed, tuning = null) {
    const random = randomStream(seed ^ 0x705AAFA1);
    const turns = [];
    const weight = tuning ? cue => .56 * tuning.cueAccents * cue.accent + .78 * tuning.cueMelody * cue.contour
      + .82 * tuning.cuePhrases * Math.abs(cue.change) : turnCue;
    let cue = findCue(features, .16, mix(.31, .79, random()), 1.10, weight);
    let direction = random() < .5 ? -1 : 1;
    let streak = 0;
    const chance = tuning?.continueChance ?? .55;
    const continueChance = tuning ? [chance, chance, .40 * (chance / .55), .23 * (chance / .55), 0] : [.55, .55, .40, .23, 0];
    while (cue.time < duration) {
      const energy = clamp(.60 * signalAt(features, features.drive, cue.time)
        + .40 * signalAt(features, features.drive, cue.time + 1.12), 0, 1);
      const variance = mix(.54, 1.68, random());
      const preferred = cue.time + mix(tuning?.turnSlow ?? 5.5, tuning?.turnFast ?? 2.32, energy)
        * (tuning && tuning.turnSpread !== 1 ? Math.max(.2, 1 + (variance - 1) * tuning.turnSpread) : variance);
      const latitude = mix(1.67, .60, energy);
      const next = findCue(features, Math.max(cue.time + (tuning ? Math.min(1.23, tuning.turnFast) : 1.23), preferred - latitude), preferred, preferred + latitude, weight);
      const available = next.time - cue.time;
      const pause = random() < .56
        ? Math.min(.40 * available, mix(.44, 2.12, random()) * (1 - .52 * energy))
        : mix(.05, .24, random());
      const end = Math.min(duration, next.time - pause * (tuning?.pauseScale ?? 1));
      const span = end - cue.time;
      if (span >= .18) {
        // A phrase can carry on around the same side. Cap long runs of the same turn.
        if (streak && random() >= continueChance[streak]) {
          direction = -direction;
          streak = 0;
        }
        streak++;
        if (tuning?.direction === 'alternate') direction = turns.length % 2 ? -1 : 1;
        if (tuning?.direction === 'random') direction = random() < .5 ? -1 : 1;
        turns.push({
          start: cue.time,
          end,
          direction,
          attack: Math.min(.37 * span, mix(.61, .21, energy) * mix(.73, 1.26, random()) * (tuning?.attackScale ?? 1)),
          release: Math.min(.42 * span, mix(.73, .25, energy) * mix(.71, 1.39, random()) * (tuning?.releaseScale ?? 1)),
          gain: mix(.71, 1.18, random()) * (.91 + .15 * cue.accent + .11 * cue.contour)
        });
      }
      cue = next;
    }
    return turns;
  }

  function planOpenings(route, random, ring, tuning = null) {
    const { features, duration, speeds } = route;
    const openings = [];
    if (duration < 7.5) return openings;
    const snap = time => Math.round(route.distanceAt(time) / ring) * ring;
    const speedAt = time => signalAt(features, speeds, time);
    const paceAt = speed => {
      const x = clamp((speed - 41) / 49, 0, 1);
      return x * x * (3 - 2 * x);
    };
    let first = Math.min(duration * .51, mix(7.6, 11.3, random()));
    while (first < duration - 1.42) {
      const last = Math.min(duration - 1.42, first + mix(5.5, 9.4, random()));
      const cue = findCue(features, first, mix(first, last, mix(.33, .72, random())), last, revealCue);
      const full = cue.time;
      const pace = paceAt(.23 * speedAt(full + .18) + .46 * speedAt(full + .94) + .31 * speedAt(full + 1.50));
      const sustain = paceAt(speedAt(full + 1.79));
      const lead = mix(.23, .37, pace) * (tuning?.openingFade ?? 1);
      const tail = mix(.25, .44, pace) * (tuning?.openingFade ?? 1);
      const hold = (.36 + 1.28 * pace + .46 * pace * sustain + .18 * cue.contour) * (tuning?.openingLength ?? 1);
      const limit = duration - tail - .24;
      if (tuning && limit <= full + .27) break;
      const close = Math.min(limit, full + hold);
      const shift = mix(.13, .29, pace);
      const closing = findCue(features, Math.max(full + .27, close - shift), close, Math.min(limit, close + shift), closeCue).time;
      openings.push({
        start: snap(full - lead), fullStart: snap(full), fullEnd: snap(closing), end: snap(closing + tail),
        coverage: tuning ? mix(tuning.coverageSlow, tuning.coverageFast, pace) / 100 : mix(.45, .21, pace)
      });
      first = closing + tail + mix(8.5, 13.5, random()) / (tuning?.openingFrequency ?? 1);
    }
    return openings;
  }

  return { planTurns, planOpenings };
})();
