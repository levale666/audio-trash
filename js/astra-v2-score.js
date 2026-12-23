// Musical events for Fly Astra v2. Read the cached 50 Hz analysis without mutating it.
const OrbitAstraV2Score = (() => {
  'use strict';

  const { clamp } = OrbitCore;
  const unit = x => clamp(x, 0, 1);
  const ease = x => { const t = unit(x); return t * t * (3 - 2 * t); };

  // All smoothing is centred in audio time, including the lead-in to a reversal.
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

  // Resolve collisions strongest first. A dense fill can keep its smaller light
  // events while leaving room for the kick to actually bend the tunnel.
  function separate(candidates, count, spacing) {
    const taken = new Uint8Array(count);
    const result = [];
    candidates.sort((a, b) => b.weight - a.weight || a.frame - b.frame);
    for (const event of candidates) {
      if (taken[event.frame]) continue;
      result.push(event);
      taken.fill(1, Math.max(0, event.frame - spacing + 1), event.frame + spacing);
    }
    return result.sort((a, b) => a.frame - b.frame);
  }

  function melodyPlan(n, sustain) {
    // Neon already weights pitch by confidence. A second confidence gate would
    // silence notes under drums. Use the local range to keep a quiet solo legible.
    const range = mean(n.melody.map(Math.abs), 80);
    const notes = n.melody.map((v, i) => {
      // Ignore the apparent pitch slide in a solitary decaying drum.
      const support = ease((sustain[i] - .15) / .26);
      return support * Math.tanh(v / Math.max(.19, 1.55 * range[i]));
    });
    const lead = mean(notes, 3);
    const line = mean(mean(lead, 9), 12);
    const delta = lead.map((_, i) => lead[Math.min(lead.length - 1, i + 6)] - lead[Math.max(0, i - 6)]);
    const motion = mean(delta.map(Math.abs), 9);
    const changes = [];
    for (let i = 2; i < lead.length - 2; i++) {
      const change = Math.abs(delta[i]);
      if (n.audible[i] < .12 || change < .32 || change < Math.abs(delta[i - 1]) || change <= Math.abs(delta[i + 1])) continue;
      const strength = unit(.64 * change + .26 * n.harmFlux[i]);
      changes.push({ frame: i, weight: strength, strength, direction: Math.sign(delta[i]) });
    }
    return { lead, line, delta, motion, changes: separate(changes, lead.length, 8) };
  }

  function percussion(features, n) {
    const count = n.energy.length;
    const low = new Float32Array(count), mid = new Float32Array(count), body = new Float32Array(count);
    for (const hit of n.hits) {
      if (hit.band > 1) continue;
      const i = Math.round(hit.time * n.fps);
      (hit.band === 0 ? low : mid)[i] = hit.strength;
    }
    for (const event of n.bumpEvents) {
      const i = Math.round(event.time * n.fps);
      body[i] = event.strength;
      if (event.isKick) low[i] = Math.max(low[i], event.strength * .84);
    }

    const candidates = [];
    const profile = features.sectionTimbre;
    for (let i = 1; i < count - 1; i++) {
      if (!n.audible[i]) continue;
      // The bass envelope has its own gain. Verify that there really is bass
      // in this spectral slice before recovering a masked or quiet kick.
      const edge = features.accents;
      if (profile && features.sub && edge && edge[i] >= edge[i - 1] && edge[i] > edge[i + 1]) {
        const at = Math.floor((i + 1) * profile.fps / n.fps) * profile.bands;
        const share = profile.frames[at] + profile.frames[at + 1];
        const peak = features.sub[i + 1];
        const rise = peak - features.sub[Math.max(0, i - 4)];
        if (share > .11 && rise > .045 && rise > .21 * peak) {
          low[i] = Math.max(low[i], .78 * unit(rise / Math.max(.08, .58 * peak)) * unit(edge[i]));
        }
      }
      const kick = low[i] > .16;
      const strength = unit(Math.max(low[i], .82 * mid[i], .88 * body[i]));
      if (strength < .17) continue;
      const weight = strength + (kick ? .26 : 0) + .10 * n.barPulse[i] + .08 * unit(body[i]);
      candidates.push({ frame: i, strength, weight, kick });
    }
    return separate(candidates, count, 6);
  }

  function transitions(features, n, melody, attacks, sustain) {
    const count = n.energy.length;
    const timbre = features.sectionTimbre;
    const contrast = new Float32Array(count);
    const change = new Float32Array(count);
    // Measure what persists on either side of the cut. A single strong kick
    // in a steady verse shouldn't be mistaken for a new chorus.
    const level = mean(n.energy, 23), drive = mean(n.pace, 24);
    const line = mean(melody.line, 12), activity = mean(melody.motion, 23);
    const diff = (row, i) => {
      const near = row[i + 27] - row[i - 27];
      const far = row[Math.min(count - 1, i + 60)] - row[Math.max(0, i - 60)];
      return near * far > 0 ? Math.sign(near) * Math.min(Math.abs(near), 1.6 * Math.abs(far)) : 0;
    };
    for (let i = 27; i + 27 < count; i++) {
      if (sustain[i] < .21 || Math.max(level[i - 27], level[i + 27]) < .035) continue;
      let color = 0;
      if (timbre) {
        const { frames, fps, bands } = timbre;
        const j = Math.round(i * fps / n.fps);
        if (j >= 4 && (j + 4) * bands <= frames.length) {
          for (let b = 0; b < bands; b++) {
            let difference = 0;
            for (let k = 0; k < 4; k++) difference += frames[(j + k) * bands + b] - frames[(j - 1 - k) * bands + b];
            color += Math.abs(difference) / 4;
          }
        }
      }
      const volume = diff(level, i), pace = diff(drive, i), texture = diff(activity, i);
      change[i] = volume + .65 * pace + .17 * texture;
      contrast[i] = .88 * Math.abs(volume) + .68 * Math.abs(pace) + .24 * color
        + .22 * Math.abs(texture) + .18 * Math.abs(diff(line, i)) + .13 * n.harmFlux[i];
    }

    const curve = mean(contrast, 4);
    const background = mean(curve, 160);
    const candidates = [];
    for (let i = 28; i + 28 < count; i++) {
      if (curve[i] < Math.max(.235, 1.35 * background[i]) || curve[i] < curve[i - 1] || curve[i] <= curve[i + 1]) continue;
      let frame = i, best = .20;
      for (let j = i - 12; j <= i + 12; j++) {
        const score = attacks[j] * (1 - .76 * Math.abs(i - j) / 12);
        if (score > best) { best = score; frame = j; }
      }
      const strength = clamp(.28 + .94 * curve[i], .5, 1);
      const interval = line[i + 27] - line[i - 27];
      const sign = Math.abs(change[i]) > .10 ? Math.sign(change[i]) : Math.sign(interval) || 1;
      // Follow the new note when it is clear, even across a change in volume.
      const slope = Math.abs(interval) > .46 ? Math.sign(interval) : -sign;
      candidates.push({ frame, weight: curve[i], strength, sign, slope, time: frame / n.fps });
    }
    return separate(candidates, count, 120);
  }

  function plan(features, seed) {
    const n = features.neon;
    const count = n.energy.length, fps = n.fps;
    const row = () => new Float32Array(count);
    const sustain = mean(n.audible, 60);
    const melody = melodyPlan(n, sustain);
    const events = percussion(features, n);
    const kick = row(), snare = row(), note = row(), attacks = row(), accents = row(), impulse = row();
    const cues = [];
    for (const event of events) {
      const { frame, kick: bass, strength, weight } = event;
      attacks[frame] = strength;
      pulse(bass ? kick : snare, frame, strength, 4, 5);
      pulse(accents, frame, strength, 2, 10);
      pulse(impulse, frame, strength, 8, 13);
      cues.push({ frame, weight: weight + .36 * n.barPulse[frame] + .20 * n.accentCurve[frame] });
    }
    for (const { frame, strength, direction } of melody.changes) {
      pulse(note, frame, strength, 4, 6);
      pulse(accents, frame, .52 * strength, 2, 9);
      pulse(impulse, frame, .52 * strength, 7, 12);
      cues.push({ frame, weight: .48 + .86 * strength + .24 * n.harmFlux[frame], direction });
    }
    const sections = transitions(features, n, melody, attacks, sustain);
    const surge = row(), drop = row(), gate = row();
    for (const { frame, sign, strength, slope } of sections) {
      cues.push({ frame, weight: 2 + strength, direction: sign });
      pulse(gate, frame, strength, 7, 8);
      pulse(surge, frame, strength, 16, 55);
      pulse(accents, frame, strength, 3, 14);
      // Build tension before the change and cross the crest on the cue.
      for (let i = Math.max(0, frame - 40); i <= Math.min(count - 1, frame + 65); i++) {
        const u = (i - frame) / (i < frame ? 40 : 65);
        drop[i] = slope * strength * Math.sin(Math.PI * u);
      }
    }

    const turns = separate(cues, count, 132);
    const direction = row(), bend = row();
    let side = seed & 1 ? 1 : -1, lastChange = 0;
    const arcs = [{ frame: 0, side }];
    for (const cue of turns) {
      const i = cue.frame;
      if (i < 70 || i >= count - 35) continue;
      const contour = melody.line[i + 24] - melody.line[i - 24];
      const intent = Math.abs(contour) > .32 ? Math.sign(contour) : cue.direction;
      const next = intent && i - lastChange < 265 ? intent : -side;
      if (next !== side) lastChange = i;
      side = next;
      arcs.push({ frame: i, side });
    }
    for (let a = 0; a < arcs.length; a++) {
      const { frame, side } = arcs[a];
      const end = arcs[a + 1]?.frame ?? count;
      direction.fill(side, frame, end);
      for (let i = frame; i < end; i++) {
        bend[i] = side * Math.sin(Math.PI * (i - frame) / (end - frame));
      }
    }

    const rate = mean(attacks, 52);
    // Coast through the spaces between quiet, recurring hits. Let a real rest settle.
    const sound = mean(n.audible, 22).map((v, i) =>
      Math.max(ease(v / .48), .92 * ease(v / .14) * ease(rate[i] * fps / .62)));
    const pace = n.pace.map((v, i) => {
      const density = unit(rate[i] * fps / 2.85);
      const articulation = unit(melody.motion[i] * 1.8);
      return unit(.67 * v + .19 * density + .14 * articulation + .08 * Math.max(density, articulation));
    });
    return {
      lead: mean(melody.lead, 5), line: melody.line, phrase: mean(melody.line, 25), motion: melody.motion, sound, pace,
      kick, snare, note, accents, impulse, sections, surge, gate, drop,
      direction: mean(mean(direction, 10), 9), bend, arcs,
      impacts: separate(events.filter(e => e.strength >= .31 || e.kick), count, 12)
    };
  }

  return { plan };
})();
