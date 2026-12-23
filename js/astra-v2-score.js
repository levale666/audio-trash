// Time is measured in frames of the Fly Astra v2 analysis (50 Hz).
// A note moves the line, a transient moves the hull, a pulse carries the flight.
const OrbitAstraV2Score = (() => {
  'use strict';
  const { clamp } = OrbitCore;
  const unit = x => clamp(x, 0, 1);
  const ease = x => { const t = unit(x); return t * t * (3 - 2 * t); };
  const at = (row, i) => row[clamp(i, 0, row.length - 1)];
  function mean(row, radius) {
    const sums = new Float64Array(row.length + 1);
    for (let i = 0; i < row.length; i++) sums[i + 1] = sums[i] + row[i];
    return row.map((_, i) => {
      const a = Math.max(0, i - radius), b = Math.min(row.length, i + radius + 1);
      return (sums[b] - sums[a]) / (b - a);
    });
  }
  function pulse(row, frame, strength, attack, release) {
    for (let i = Math.max(0, frame - attack); i <= Math.min(row.length - 1, frame + release); i++) {
      const u = Math.abs(i - frame) / (i < frame ? attack : release);
      row[i] = Math.max(row[i], strength * ease(1 - u));
    }
  }
  function separate(events, count, spacing) {
    const taken = new Uint8Array(count);
    const result = [];
    events.sort((a, b) => b.weight - a.weight || a.frame - b.frame);
    for (const event of events) {
      if (taken[event.frame]) continue;
      result.push(event);
      taken.fill(1, Math.max(0, event.frame - spacing + 1), event.frame + spacing);
    }
    return result.sort((a, b) => a.frame - b.frame);
  }

  function percussion(audio) {
    const { bass, noise, level } = audio;
    const local = mean(level, 14);
    const events = [];
    // A kick has a steep front AND a release. A bass chord can be loud for
    // seconds without either. Keep local strength separate from propulsive weight.
    function listen(row, kick) {
      for (let i = 0; i < row.length; i++) {
        const top = row[i];
        if (!top || top <= row[i - 1] || top < row[i + 1]) continue;
        // A sharp edit between two pure notes gives a one-sample click,
        // with no noise tail or change in the level of the two notes.
        if (!kick && at(row, i + 2) < top * .07 && at(row, i - 2) < top * .07
          && Math.abs(at(level, i + 2) - at(level, i - 2)) < .035 * level[i]) continue;
        const before = Math.min(row[i - 2] || 0, row[i - 3] || 0, row[i - 4] || 0);
        let after = top;
        for (let j = i + 3; j <= i + 10 && j < row.length; j++) after = Math.min(after, row[j]);
        const rise = unit(1 - before / top), fall = unit(1 - after / top);
        const shape = ease((rise - .19) / .24) * ease((Math.sqrt(rise * fall) - .305) / .275);
        if (shape < .10 || Math.max(rise, fall) < .46) continue;
        const size = Math.sqrt(rise * fall) * top / (kick ? .59 : .138);
        const power = shape * ease((size - .22) / .75);
        const detail = shape * ease((size / Math.max(.035, local[i]) - (kick ? .44 : .83)) / .84);
        const strength = Math.sqrt(Math.max(power, .66 * detail)) * ease(top / (kick ? .024 : .009));
        if (strength < .27) continue;
        // Place the crest at the audible front, not a bass cycle later.
        let frame = i;
        while (frame > 0 && frame > i - 4 && row[frame - 1] > before + .47 * (top - before)) frame--;
        // A simultaneous high attack helps locate the main impact inside
        // a cluster of low peaks. It never adds propulsion of its own.
        const snap = Math.max(at(noise, frame - 1), noise[frame], at(noise, frame + 1));
        const weight = (strength + .20 * power) * (kick ? 1.30 + .24 * unit(snap / .2) : 1);
        events.push({ frame, kick, strength, power, weight });
      }
    }
    listen(bass, true);
    listen(noise, false);
    return separate(events, level.length, 7);
  }

  // Search for repeated time intervals around each attack, allowing rests
  // and syncopation. The grid is evidence only; never generate a missing hit.
  function pulseTrain(events, count, fps) {
    const envelope = new Float32Array(count), strokes = envelope.slice(), active = envelope.slice(), low = envelope.slice();
    for (const e of events) pulse(envelope, e.frame, e.power, 4, 4);
    for (const { frame, power, kick } of events) {
      if (power < .025) continue;
      let regular = 0;
      for (let lag = 16; lag <= 56; lag++) {
        let support = 0;
        for (let n = 1; n <= 3; n++) {
          support += ((envelope[frame - lag * n] || 0) + (envelope[frame + lag * n] || 0)) / n;
        }
        regular = Math.max(regular, support);
      }
      const lock = ease((regular - .32) / 1.75);
      const mass = Math.sqrt(power) * (kick ? 1 : .46) * (.31 + .69 * lock);
      strokes[frame] = mass;
      pulse(active, frame, Math.sqrt(mass), 13, 65);
      if (kick) pulse(low, frame, Math.sqrt(power), 7, 86);
    }
    // Each confirmed stroke contributes distance. Smooth in seconds so sparse
    // beats move less ground per second, and mute the tails at real breaks.
    const density = mean(mean(strokes, 68), 34);
    const presence = mean(active, 12), bass = mean(low, 11);
    return mean(density.map((v, i) => {
      const support = .54 + .46 * ease(bass[i] / .38);
      return unit(v * fps / 2.15) * ease(presence[i] / .42) * support;
    }), 13);
  }

  function melody(audio, level) {
    const { key, clarity, attack } = audio;
    const weight = clarity.map((v, i) => v * ease(audio.level[i] / .13));
    const pitch = key.map((v, i) => v * weight[i]);
    const support = mean(weight, 132);
    const middle = mean(pitch, 132);
    const lead = key.map((v, i) => weight[i] * Math.tanh((v - middle[i] / Math.max(.002, support[i])) / 6));
    const line = mean(mean(lead, 6), 7), phrase = mean(mean(line, 16), 16);
    const note = new Float32Array(key.length);
    const articulation = mean(attack, 19);
    const notes = [];
    for (let i = 1; i < key.length - 1; i++) {
      if (attack[i] <= attack[i - 1] || attack[i] < attack[i + 1]) continue;
      const edge = attack[i] - articulation[i];
      const strength = unit(2.4 * edge / (.07 + level[i])) * ease(attack[i] / .06);
      if (strength > .12) notes.push({ frame: i, weight: strength });
    }
    for (const { frame, weight } of separate(notes, key.length, 6)) pulse(note, frame, weight, 4, 8);
    const movement = line.map((_, i) => Math.abs(at(line, i + 8) - at(line, i - 8)));
    return { lead: mean(lead, 4), line, phrase, note, movement: mean(movement, 24) };
  }

  function transitions(audio, level, groove, line, attacks) {
    const sustain = mean(audio.level.map(v => unit(v / .14)), 62);
    const smooth = [level, groove, mean(audio.bass, 22), mean(audio.noise, 22), line];
    const count = level.length, changes = new Float32Array(count);
    const candidates = [];
    const difference = (row, i) => {
      const near = row[i + 28] - row[i - 28];
      const far = at(row, i + 61) - at(row, i - 61);
      return near * far > 0 ? Math.sign(near) * Math.min(Math.abs(near), 1.2 * Math.abs(far)) : 0;
    };
    for (let i = 28; i + 28 < count; i++) {
      if (sustain[i] < .20) continue;
      const [volume, beat, bass, air, pitch] = smooth.map(row => difference(row, i));
      changes[i] = .70 * Math.abs(volume) + .89 * Math.abs(beat) + .45 * Math.abs(bass)
        + 2 * Math.abs(air) + .24 * Math.abs(pitch);
    }
    const contrast = mean(changes, 3), typical = mean(contrast, 165);
    for (let i = 29; i + 29 < count; i++) {
      const value = contrast[i];
      if (value < Math.max(.24, 1.52 * typical[i]) || value < contrast[i - 1] || value <= contrast[i + 1]) continue;
      let frame = i, best = .15;
      for (let j = i - 15; j <= i + 15; j++) {
        const w = attacks[j] * (1 - .6 * Math.abs(j - i) / 15);
        if (w > best) { frame = j; best = w; }
      }
      const sign = Math.sign(difference(level, i) + difference(groove, i)) || 1;
      const interval = difference(line, i);
      const slope = Math.abs(interval) > .48 ? Math.sign(interval) : -sign;
      candidates.push({ frame, time: frame / audio.fps, weight: value, strength: unit(value * 1.5), sign, slope });
    }
    return separate(candidates, count, 138);
  }

  function plan(audio) {
    const { level: raw, fps, brightness } = audio;
    const count = raw.length, row = () => new Float32Array(count);
    const level = mean(raw, 22);
    const { lead, line, phrase, note, movement } = melody(audio, level);
    const impacts = percussion(audio);
    const groove = pulseTrain(impacts, count, fps);
    const kick = row(), snare = row(), accents = row(), attacks = row(), push = row();
    for (const event of impacts) {
      const { frame, strength } = event;
      attacks[frame] = strength;
      pulse(event.kick ? kick : snare, frame, strength, 5, 6);
      pulse(accents, frame, strength, 2, 10);
      pulse(push, frame, event.power * (event.kick ? 1 : .48), 6, 10);
    }
    for (let i = 0; i < count; i++) {
      accents[i] = Math.max(accents[i], .38 * note[i]);
      attacks[i] = Math.max(attacks[i], .43 * note[i]);
    }
    const sections = transitions(audio, level, groove, line, attacks);
    const surge = row(), gate = row(), drop = row();
    for (const { frame, slope, strength } of sections) {
      pulse(gate, frame, strength, 7, 9);
      pulse(surge, frame, strength, 19, 53);
      pulse(accents, frame, strength, 3, 13);
      for (let i = Math.max(0, frame - 40); i <= Math.min(count - 1, frame + 65); i++) {
        const t = (i - frame) / (i < frame ? 40 : 65);
        drop[i] = slope * strength * Math.sin(Math.PI * t);
      }
    }

    // Set the direction of a rolling phrase from the melodic interval across
    // its strongest change. Between such changes the line itself steers.
    const cues = sections.map(e => ({ frame: e.frame, weight: 2 + e.strength }));
    for (let i = 35; i + 35 < count; i++) {
      const interval = Math.abs(phrase[i + 30] - phrase[i - 30]);
      if (interval > .34 && attacks[i] > .25) cues.push({ frame: i, weight: interval * attacks[i] });
    }
    const arcs = [{ frame: 0, side: 1 }];
    for (const { frame } of separate(cues, count, 145)) {
      const interval = at(phrase, frame + 30) - at(phrase, frame - 30);
      const previous = arcs.at(-1);
      const side = Math.abs(interval) > .31 ? Math.sign(interval) : -previous.side;
      if (side !== previous.side) arcs.push({ frame, side });
    }
    const direction = row();
    for (let i = 0; i < arcs.length; i++) direction.fill(arcs[i].side, arcs[i].frame, arcs[i + 1]?.frame ?? count);
    const sound = mean(raw, 10).map(v => ease(v / .12));
    const light = mean(brightness, 22);
    const energy = level.map((v, i) => unit(.78 * v + 1.06 * light[i]));
    const notes = mean(note, 33);
    const motion = movement.map((v, i) => unit(1.3 * v + .96 * notes[i]));
    const phraseLevel = mean(energy, 15);
    // Non-percussive music has a complete, bounded speed curve of its own.
    // Only a series of confirmed strokes can add a sustained second component.
    const cruise = phraseLevel.map((v, i) => {
      const glide = 15 + 14 * v + (4 + 12 * v) * motion[i] * sound[i];
      const rhythm = 65 * groove[i] * (.30 + .70 * v);
      return glide + rhythm;
    });
    const speed = mean(cruise, 11).map((v, i) => v + 4.5 * push[i]);
    const pace = mean(cruise, 13).map(v => unit((v - 16) / 78));
    const air = mean(brightness, 5).map(v => unit(v * 2.8));
    const color = mean(air, 33);
    return {
      fps, speed, lead, line, phrase, motion, sound, pace, groove, push, energy, kick, snare, note, air, color,
      accents, sections, surge, gate, drop, direction: mean(mean(direction, 12), 9), arcs,
      impacts: separate(impacts.filter(e => e.strength >= .43), count, 12)
    };
  }
  return { plan };
})();
