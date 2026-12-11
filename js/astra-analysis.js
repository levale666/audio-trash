const OrbitAstraAnalysis = (() => {
  'use strict';

  // Self-contained: runs in the existing worker, without changing its legacy analysis.
  function analyze(samples, progress = () => {}) {
    const RATE = 12000, HOP = 240, SIZE = 1024, FPS = RATE / HOP, BINS = SIZE / 2;
    const count = Math.max(2, Math.ceil(samples.length / HOP) + 1);
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
    const smooth = v => { const x = clamp(v); return x * x * (3 - 2 * x); };
    const zeros = () => new Float32Array(count);
    function mean(values, seconds) {
      const radius = Math.max(1, Math.round(seconds * FPS));
      const sums = new Float64Array(count + 1);
      for (let i = 0; i < count; i++) sums[i + 1] = sums[i] + values[i];
      return values.map((_, i) => {
        const a = Math.max(0, i - radius), b = Math.min(count, i + radius + 1);
        return (sums[b] - sums[a]) / (b - a);
      });
    }
    function quantile(values, q) {
      const a = Float64Array.from(values).sort();
      return a[Math.floor((a.length - 1) * q)] || 0;
    }
    const rms = zeros(), brightness = zeros(), pitch = zeros(), confidence = zeros(), noiseBody = zeros();
    const levels = [zeros(), zeros(), zeros()], flux = [zeros(), zeros(), zeros()];
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
    const hann = new Float64Array(SIZE), reverse = new Uint16Array(SIZE);
    const cos = new Float64Array(BINS), sin = new Float64Array(BINS);
    const magnitude = new Float64Array(BINS), logs = new Float64Array(BINS);
    const history = [new Float64Array(BINS), new Float64Array(BINS)];
    const pitchScores = new Float64Array(45);
    for (let i = 0; i < SIZE; i++) {
      hann[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (SIZE - 1));
      if (i) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * BINS);
      if (i < BINS) { cos[i] = Math.cos(2 * Math.PI * i / SIZE); sin[i] = -Math.sin(2 * Math.PI * i / SIZE); }
    }
    let lastPitch = 60;
    for (let frame = 0; frame < count; frame++) {
      const start = frame * HOP - SIZE / 2;
      let power = 0;
      for (let i = 0; i < SIZE; i++) {
        const v = samples[start + i] || 0;
        re[reverse[i]] = v * hann[i]; im[i] = 0; power += v * v;
      }
      rms[frame] = Math.sqrt(power / SIZE);
      for (let size = 2; size <= SIZE; size *= 2) {
        const half = size / 2, stride = SIZE / size;
        for (let offset = 0; offset < SIZE; offset += size) for (let j = 0; j < half; j++) {
          const a = offset + j, b = a + half, c = cos[j * stride], s = sin[j * stride];
          const r = re[b] * c - im[b] * s, m = re[b] * s + im[b] * c;
          re[b] = re[a] - r; im[b] = im[a] - m; re[a] += r; im[a] += m;
        }
      }
      for (let bin = 1; bin < BINS; bin++) {
        magnitude[bin] = Math.hypot(re[bin], im[bin]) / (SIZE * .25);
        logs[bin] = Math.log1p(magnitude[bin] * 120);
      }
      let total = 0, centroid = 0, noiseLog = 0, noiseSum = 0, noiseBins = 0;
      const previous = history[frame % 2];
      for (let bin = 2; bin < BINS - 1; bin++) {
        const hz = bin * RATE / SIZE, band = hz < 180 ? 0 : hz < 2000 ? 1 : 2;
        const p = magnitude[bin] ** 2;
        levels[band][frame] += p;
        if (hz >= 300 && hz < 2000) { noiseLog += Math.log(Math.max(1e-12, p)); noiseSum += p; noiseBins++; }
        // Frequency-neighbour maximum suppresses vibrato's false onsets (SuperFlux principle).
        const earlier = Math.max(previous[bin - 1], previous[bin], previous[bin + 1]);
        flux[band][frame] += Math.max(0, logs[bin] - earlier);
        if (hz > 180) { total += magnitude[bin]; centroid += magnitude[bin] * Math.log2(hz / 180); }
      }
      previous.set(logs);
      noiseBody[frame] = Math.exp(noiseLog / noiseBins) / Math.max(1e-12, noiseSum / noiseBins);
      for (let b = 0; b < 3; b++) levels[b][frame] = Math.sqrt(levels[b][frame]);
      brightness[frame] = total > 1e-8 ? clamp(centroid / total / 4.8) : 0;
      // Harmonic summation is a lead estimate, not vocal/stem separation. Keep confidence.
      if (frame % 2 === 0 && rms[frame] > 1e-5) {
        let best = 0, bestScore = 0, sum = 0;
        for (let note = 0; note < pitchScores.length; note++) {
          const frequency = 440 * 2 ** ((note + 43 - 69) / 12);
          let score = 0;
          for (let h = 1; h <= 5; h++) {
            const bin = frequency * h * SIZE / RATE, k = Math.round(bin);
            if (k < 2 || k >= BINS - 5) continue;
            const peak = Math.max(magnitude[k], .8 * magnitude[k - 1], .8 * magnitude[k + 1]);
            const bed = (magnitude[k - 2] + magnitude[k + 2] + magnitude[k - 3] + magnitude[k + 3]) * .25;
            score += Math.max(0, peak - .72 * bed) / h;
          }
          pitchScores[note] = score; sum += score;
          const continuity = .86 + .14 * Math.exp(-(((note + 43 - lastPitch) / 5) ** 2));
          if (score * continuity > bestScore) { bestScore = score * continuity; best = note; }
        }
        const reliability = smooth((bestScore / Math.max(1e-9, sum / pitchScores.length) - 1.65) / 2.4);
        if (reliability > .15) lastPitch += clamp(best + 43 - lastPitch, -5, 5) * .5;
        pitch[frame] = lastPitch; confidence[frame] = reliability;
      } else if (frame) { pitch[frame] = pitch[frame - 1]; confidence[frame] = confidence[frame - 1]; }
      if (frame % 400 === 0) progress(.72 * frame / count);
    }
    const reference = Math.max(1e-5, quantile(rms, .9));
    const audible = rms.map(v => smooth((v / reference - .012) / .065) * smooth(v / .0003));
    const localRms = mean(rms, .55);
    const energy = mean(rms.map((v, i) => audible[i] * clamp((v / reference) ** .65)), .10);
    const events = [];
    const attacks = flux.map((row, band) => {
      const local = mean(row, .55), levelBed = mean(levels[band], .65);
      const referenceFlux = Math.max(.002, quantile(row, .94));
      const peaks = zeros();
      let last = -100;
      for (let i = 2; i < count - 2; i++) {
        const excess = row[i] - .85 * local[i];
        if (row[i] < row[i - 1] || row[i] <= row[i + 1] || excess <= .12 * referenceFlux || !audible[i]) continue;
        const contrast = excess / Math.max(.14 * referenceFlux, local[i]);
        const prominence = levels[band][i] / Math.max(1e-8, levelBed[i]);
        const before = levels[band][Math.max(0, i - 3)];
        const rise = (levels[band][i] - before) / Math.max(1e-8, levels[band][i]);
        const share = levels[band][i] / Math.max(1e-8, rms[i]);
        const meaningful = smooth((share - (band === 0 ? .16 : .035)) / (band === 0 ? .34 : .16));
        const weight = audible[i] * clamp((contrast - .22) / 2) * clamp(prominence / 1.2)
          * meaningful * smooth((rise - .025) / .19);
        if (weight < .10) continue;
        if (i - last < (band === 0 ? 8 : 5)) {
          if (weight <= peaks[last]) continue;
          peaks[last] = 0;
        }
        peaks[i] = weight; last = i;
      }
      return peaks;
    });
    // Short, sound-timed envelopes. No fabricated beat grid and no minimum run of hits.
    const pulses = attacks.map((row, band) => {
      const out = zeros(), rise = band === 0 ? .065 : .035, decay = band === 0 ? .17 : .105;
      for (let i = 0; i < count; i++) if (row[i] > 0) {
        events.push({ time: i / FPS, band, strength: row[i] });
        for (let k = -Math.ceil(rise * FPS * 2); k <= Math.ceil(decay * FPS * 3); k++) {
          const j = i + k;
          if (j < 0 || j >= count) continue;
          const width = k < 0 ? rise : decay;
          out[j] = Math.max(out[j], row[i] * Math.exp(-.5 * (k / FPS / width) ** 2));
        }
      }
      return out;
    });
    events.sort((a, b) => a.time - b.time || a.band - b.band);
    // Percussive body, not cymbal subdivisions or sustained loudness, carries travel speed.
    const body = zeros(), sparkle = zeros();
    for (let i = 0; i < count; i++) {
      let low = attacks[0][i], mid = attacks[1][i], high = attacks[2][i];
      // Merge arrivals within 40 ms so a broadband kick is one arrival, not three.
      if (Math.max(attacks[0][i - 1] || 0, attacks[0][i - 2] || 0) >= low && low > 0) low = 0;
      const lowNear = Math.max(attacks[0][i - 2] || 0, attacks[0][i - 1] || 0, attacks[0][i], attacks[0][i + 1] || 0, attacks[0][i + 2] || 0);
      const crest = smooth((rms[i] / Math.max(1e-8, localRms[i]) - 1.03) / .65);
      const percussive = smooth((noiseBody[i] - .08) / .30);
      const middleBody = smooth((levels[1][i] / Math.max(1e-8, levels[2][i]) - .70) / 1.5);
      body[i] = Math.max(low, mid * (1 - lowNear) * middleBody * (.22 * crest + .78 * percussive));
      sparkle[i] = high;
    }
    const density = mean(body, 1.8).map(v => v * FPS);
    const airDensity = mean(sparkle, 1.8).map(v => v * FPS);
    const tempo = zeros(), certainty = zeros();
    let heldTempo = 80;
    for (let anchor = 0; anchor < count; anchor += FPS) {
      const first = Math.max(0, anchor - 4 * FPS), last = Math.min(count, anchor + 4 * FPS);
      let best = 0, bestLag = 0;
      for (let lag = 17; lag <= 75; lag++) {
        let cross = 0, a = 0, b = 0;
        for (let i = first + lag; i < last; i++) {
          const x = body[i], y = .5 * body[i - lag] + .25 * ((body[i - lag - 1] || 0) + (body[i - lag + 1] || 0));
          cross += x * y; a += x * x; b += y * y;
        }
        const bpm = 60 * FPS / lag;
        const score = cross / Math.max(1e-8, Math.sqrt(a * b)) * (.9 + .1 * Math.exp(-(((bpm - heldTempo) / 35) ** 2)));
        if (score > best) { best = score; bestLag = lag; }
      }
      const trust = smooth((best - .18) / .45);
      if (trust > .12) heldTempo = 60 * FPS / bestLag;
      for (let i = anchor; i < Math.min(count, anchor + FPS); i++) { tempo[i] = heldTempo; certainty[i] = trust; }
    }
    const pace = mean(density.map((rate, i) => {
      const pulse = smooth((rate - .5) / 2.65);
      const detail = .10 * smooth((airDensity[i] - 1) / 4) * smooth((rate - .65) / 1.1);
      const rhythm = clamp(pulse + detail);
      return audible[i] * rhythm * (.82 + .18 * energy[i]);
    }), .28);
    const leadLevel = mean(levels[1], .07), leadBed = mean(levels[1], .8);
    const articulation = mean(leadLevel.map((v, i) => audible[i] * clamp((v - leadBed[i]) / Math.max(reference * .04, leadBed[i] * .65), -1, 1)), .045);
    const pitchBed = mean(pitch, 1.8), tone = mean(brightness, .14), toneBed = mean(tone, 1.8);
    const melody = mean(pitch.map((v, i) => audible[i] * clamp(.62 * confidence[i] * (v - pitchBed[i]) / 6
      + 2.2 * (tone[i] - toneBed[i]) + .22 * articulation[i], -1, 1)), .10);
    const colorLow = quantile(tone, .12), colorSpan = Math.max(.14, quantile(tone, .88) - colorLow);
    const color = mean(tone.map(v => smooth((v - colorLow) / colorSpan)), .65);
    const section = mean(energy, .9), surrounding = mean(energy, 3.5);
    const phrase = mean(section.map((v, i) => audible[i] * clamp((v - surrounding[i]) * 2.6, -1, 1)), .22);
    progress(1);
    return { fps: FPS, energy, kick: pulses[0], snare: pulses[1], air: pulses[2],
      articulation, melody, brightness: tone, color, phrase, pace, tempo: mean(tempo, .65), certainty,
      events, density, audible };
  }

  return { analyze };
})();
