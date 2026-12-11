const OrbitNeonAnalysis = (() => {
  'use strict';

  // Self-contained: serialized into the audio worker without touching legacy or Astra analysis.
  function analyze(samples, progress = () => {}) {
    const RATE = 12000;
    const HOP = 240;
    const SIZE = 1024;
    const FPS = RATE / HOP;
    const BINS = SIZE / 2;
    const NOTES = 72; // 6 octaves: MIDI 36 (C2, ~65.4 Hz) .. MIDI 107 (B7, ~3951 Hz)
    const BASE_MIDI = 36;
    const count = Math.max(2, Math.ceil(samples.length / HOP) + 1);
    const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
    const smooth = v => { const x = clamp(v); return x * x * (3 - 2 * x); };
    const zeros = () => new Float32Array(count);

    function mean(values, seconds) {
      const radius = Math.max(1, Math.round(seconds * FPS));
      const sums = new Float64Array(count + 1);
      for (let i = 0; i < count; i++) sums[i + 1] = sums[i] + values[i];
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - radius);
        const b = Math.min(count, i + radius + 1);
        out[i] = (sums[b] - sums[a]) / (b - a);
      }
      return out;
    }

    function quantile(values, q) {
      const sorted = Float32Array.from(values).sort();
      return sorted[Math.floor((sorted.length - 1) * q)] || 0;
    }

    function medianOf(arr, len) {
      // Insertion sort is optimal for small HPSS windows (9 or 11 elements).
      for (let i = 1; i < len; i++) {
        const v = arr[i];
        let j = i - 1;
        while (j >= 0 && arr[j] > v) { arr[j + 1] = arr[j]; j--; }
        arr[j + 1] = v;
      }
      return arr[len >> 1];
    }

    // 1. Precompute FFT tables and semitone-bin mapping (MIDI 36..107).
    const re = new Float64Array(SIZE);
    const im = new Float64Array(SIZE);
    const hann = new Float64Array(SIZE);
    const reverse = new Uint16Array(SIZE);
    const cos = new Float64Array(BINS);
    const sin = new Float64Array(BINS);
    for (let i = 0; i < SIZE; i++) {
      hann[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (SIZE - 1));
      if (i) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * BINS);
      if (i < BINS) {
        cos[i] = Math.cos(2 * Math.PI * i / SIZE);
        sin[i] = -Math.sin(2 * Math.PI * i / SIZE);
      }
    }

    const noteLo = new Uint16Array(NOTES);
    const noteHi = new Uint16Array(NOTES);
    const noteCenter = new Float32Array(NOTES);
    for (let n = 0; n < NOTES; n++) {
      const midi = BASE_MIDI + n;
      const fLo = 440 * 2 ** ((midi - .5 - 69) / 12);
      const fHi = 440 * 2 ** ((midi + .5 - 69) / 12);
      const fMid = 440 * 2 ** ((midi - 69) / 12);
      noteLo[n] = Math.max(1, Math.min(BINS - 1, Math.floor(fLo * SIZE / RATE)));
      noteHi[n] = Math.max(noteLo[n], Math.min(BINS - 1, Math.ceil(fHi * SIZE / RATE)));
      noteCenter[n] = fMid * SIZE / RATE;
    }

    // 2. STFT pass -> RMS, semitone log-magnitude matrix, high-band air energy, spectral breadth.
    const rms = zeros();
    const lowLevel = zeros();
    const midLevel = zeros();
    const highLevel = zeros();
    const highFlux = zeros();
    const breadth = zeros();
    const spec = new Float32Array(count * NOTES);
    const mag = new Float32Array(BINS);
    const prevHigh = new Float32Array(BINS);
    const octEdges = [4, 8, 16, 32, 64, 128, BINS];
    const octPow = new Float64Array(octEdges.length);

    for (let frame = 0; frame < count; frame++) {
      const start = frame * HOP - SIZE / 2;
      let power = 0;
      for (let i = 0; i < SIZE; i++) {
        const v = samples[start + i] || 0;
        re[reverse[i]] = v * hann[i];
        im[i] = 0;
        power += v * v;
      }
      rms[frame] = Math.sqrt(power / SIZE);

      for (let size = 2; size <= SIZE; size *= 2) {
        const half = size / 2;
        const stride = SIZE / size;
        for (let offset = 0; offset < SIZE; offset += size) {
          for (let j = 0; j < half; j++) {
            const a = offset + j;
            const b = a + half;
            const c = cos[j * stride];
            const s = sin[j * stride];
            const r = re[b] * c - im[b] * s;
            const m = re[b] * s + im[b] * c;
            re[b] = re[a] - r;
            im[b] = im[a] - m;
            re[a] += r;
            im[a] += m;
          }
        }
      }

      octPow.fill(0);
      let band = 0;
      let loPow = 0;
      let midPow = 0;
      let hiPow = 0;
      let hiFlx = 0;
      for (let bin = 1; bin < BINS; bin++) {
        const p = re[bin] * re[bin] + im[bin] * im[bin];
        if (bin === octEdges[band]) band++;
        octPow[band] += p;
        const m = Math.sqrt(p) / (SIZE * .25);
        mag[bin] = m;
        if (bin < 15) loPow += m * m;
        else if (bin < 170) midPow += m * m;
        else if (bin < BINS - 1) { // >= ~2000 Hz
          hiPow += m * m;
          const lm = Math.log1p(m * 110);
          const earlier = Math.max(prevHigh[bin - 1], prevHigh[bin], prevHigh[bin + 1]);
          hiFlx += Math.max(0, lm - earlier);
          prevHigh[bin] = lm;
        }
      }
      lowLevel[frame] = Math.sqrt(loPow);
      midLevel[frame] = Math.sqrt(midPow);
      highLevel[frame] = Math.sqrt(hiPow);
      highFlux[frame] = hiFlx;

      let octAmp = 0;
      let octSumPow = 0;
      for (let b = 0; b < octPow.length; b++) {
        octSumPow += octPow[b];
        octAmp += Math.sqrt(octPow[b]);
      }
      breadth[frame] = clamp((octAmp * octAmp / Math.max(1e-10, octSumPow) - 1) / (octPow.length - 1));

      const base = frame * NOTES;
      for (let n = 0; n < NOTES; n++) {
        const lo = noteLo[n];
        const hi = noteHi[n];
        let peak = 0;
        let sum = 0;
        for (let bin = lo; bin <= hi; bin++) {
          const v = mag[bin];
          if (v > peak) peak = v;
          sum += v;
        }
        // Blend bin peak and local average so sharp harmonics and wide upper semitones stay balanced.
        const val = hi === lo ? peak : .62 * peak + .38 * (sum / (hi - lo + 1));
        spec[base + n] = Math.log1p(val * 140);
      }

      if (frame % 400 === 0) progress(.45 * frame / count);
    }

    // 3. Harmonic-Percussive Source Separation (HPSS) on the 72-note log-magnitude spectrogram.
    //    Time-median (11 frames = 220 ms) extracts sustained melody/vocals/arpeggios;
    //    Freq-median (9 semitones) extracts broadband percussive transients (kick/snare).
    const H = new Float32Array(count * NOTES);
    const P = new Float32Array(count * NOTES);
    const win = new Float32Array(13);
    const T_RAD = 5;
    const F_RAD = 4;

    for (let frame = 0; frame < count; frame++) {
      const base = frame * NOTES;
      const t0 = Math.max(0, frame - T_RAD);
      const t1 = Math.min(count - 1, frame + T_RAD);
      const tLen = t1 - t0 + 1;
      for (let n = 0; n < NOTES; n++) {
        const s = spec[base + n];
        if (s <= 1e-6) continue;
        let k = 0;
        for (let t = t0; t <= t1; t++) win[k++] = spec[t * NOTES + n];
        const medH = medianOf(win, tLen);

        const f0 = Math.max(0, n - F_RAD);
        const f1 = Math.min(NOTES - 1, n + F_RAD);
        let m = 0;
        for (let f = f0; f <= f1; f++) win[m++] = spec[base + f];
        const medP = medianOf(win, f1 - f0 + 1);

        const h2 = medH * medH;
        const p2 = medP * medP;
        const denom = h2 + p2 + 1e-9;
        H[base + n] = s * (h2 / denom);
        P[base + n] = s * (p2 / denom);
      }
      if (frame % 400 === 0) progress(.45 + .22 * frame / count);
    }

    // 4. Audibility & energy contrast (sensitive enough for quiet vocal/timpani intros!).
    const refRms = Math.max(1e-5, quantile(rms, .90));
    const audible = zeros();
    const rawEnergy = zeros();
    const db = zeros();
    for (let i = 0; i < count; i++) {
      const a = smooth((rms[i] / refRms - .006) / .038) * smooth(rms[i] / .00022);
      audible[i] = a;
      rawEnergy[i] = a * clamp((rms[i] / refRms) ** .68);
      db[i] = 10 * Math.log10(Math.max(1e-10, rms[i] * rms[i]));
    }
    const energy = mean(rawEnergy, .10);
    const dbSmooth = mean(db, .42);
    const dbLow = quantile(dbSmooth, .12);
    const dbHigh = quantile(dbSmooth, .88);
    const dbSpan = Math.max(9, dbHigh - dbLow);
    const dbFloor = Math.max(-72, quantile(dbSmooth, .92) - 34);
    const breadthSmooth = mean(breadth, .55);
    const bLow = quantile(breadthSmooth, .12);
    const bSpan = Math.max(.20, quantile(breadthSmooth, .88) - bLow);
    const powerRaw = zeros();
    for (let i = 0; i < count; i++) {
      const lv = clamp(.5 + (dbSmooth[i] - .5 * (dbLow + dbHigh)) / dbSpan);
      const dn = clamp((breadthSmooth[i] - bLow) / bSpan);
      const aud = clamp((dbSmooth[i] - dbFloor) / 16);
      powerRaw[i] = aud * (.58 * lv + .42 * dn);
    }
    const power = mean(powerRaw, .26);

    // 5. Extract clean percussive fluxes, full-spectrum rhythmic flux (for micro-bumps on EVERY "pum-pum"),
    //    tonal/orchestral flux (for continuous crescendo speed), plus harmonic lead & chroma.
    const kickFlux = zeros();
    const snareFlux = zeros();
    const fullFlux = zeros();
    const tonalFlux = zeros();
    const kickLevel = zeros();
    const snareLevel = zeros();
    const harmonicEnergy = zeros();
    const percussiveEnergy = zeros();
    const pitchSemi = new Float32Array(count).fill(64);
    const melodyPresence = zeros();
    const harmonicChange = zeros();
    const chroma = new Float32Array(count * 12);

    const prevP = new Float32Array(NOTES);
    const prevS = new Float32Array(NOTES);
    const prevH = new Float32Array(NOTES);
    const leadScores = new Float32Array(44); // MIDI 48 (C3, 130.8 Hz) .. MIDI 91 (G6, 1568 Hz)
    const LEAD_BASE = 12; // offset inside NOTES (36 + 12 = 48)
    let heldNote = 64;
    let hasHeldNote = false;

    for (let frame = 0; frame < count; frame++) {
      const base = frame * NOTES;
      let kFlx = 0, sFlx = 0, fFlx = 0, tFlx = 0, kLvl = 0, sLvl = 0, hTot = 0, pTot = 0;

      for (let n = 0; n < NOTES; n++) {
        const sVal = spec[base + n];
        const h = H[base + n];
        const p = P[base + n];
        hTot += h;
        pTot += p;
        // SuperFlux-like max over +/-1 semitone in previous frame suppresses pitch-bend false onsets.
        const prevMax = Math.max(
          n > 0 ? prevP[n - 1] : 0,
          prevP[n],
          n + 1 < NOTES ? prevP[n + 1] : 0
        );
        const rise = Math.max(0, p - prevMax);
        const prevSMax = Math.max(
          n > 0 ? prevS[n - 1] : 0,
          prevS[n],
          n + 1 < NOTES ? prevS[n + 1] : 0
        );
        const sRise = Math.max(0, sVal - prevSMax);
        const prevHMax = Math.max(
          n > 0 ? prevH[n - 1] : 0,
          prevH[n],
          n + 1 < NOTES ? prevH[n + 1] : 0
        );
        const hRise = Math.max(0, h - prevHMax);
        if (n < 16) { kFlx += rise; kLvl += p; }
        else if (n < 54) { sFlx += rise; sLvl += p; }
        if (n < 60) fFlx += sRise;
        if (n < 54) tFlx += hRise;
        prevP[n] = p;
        prevS[n] = sVal;
        prevH[n] = h;
        if (n >= 6 && n < 66) chroma[frame * 12 + (n % 12)] += h;
      }

      kickFlux[frame] = kFlx;
      snareFlux[frame] = sFlx;
      fullFlux[frame] = fFlx;
      tonalFlux[frame] = tFlx;
      kickLevel[frame] = kLvl;
      snareLevel[frame] = sLvl;
      harmonicEnergy[frame] = hTot;
      percussiveEnergy[frame] = pTot;

      // Normalize 12-tone chroma vector.
      let cNorm = 0;
      const cBase = frame * 12;
      for (let c = 0; c < 12; c++) cNorm += chroma[cBase + c] * chroma[cBase + c];
      if (cNorm > 1e-8) {
        const inv = 1 / Math.sqrt(cNorm);
        for (let c = 0; c < 12; c++) chroma[cBase + c] *= inv;
      }

      // Clean harmonic lead pitch tracking on H (drums already removed by HPSS!; low floor catches quiet vocal intros!).
      const harmRatio = hTot / Math.max(1e-6, hTot + pTot);
      if (audible[frame] > .05 && hTot > .10) {
        let bestIdx = 0;
        let bestVal = 0;
        let sumScore = 0;
        let maxRaw = 0;
        // Compute local harmonic bed to separate lead melody from flat chord pads.
        let meanH = 0;
        for (let n = LEAD_BASE; n < NOTES; n++) meanH += H[base + n];
        meanH /= (NOTES - LEAD_BASE);

        for (let idx = 0; idx < leadScores.length; idx++) {
          const n0 = LEAD_BASE + idx;
          // Harmonic summation at fundamental, octave (+12), 12th (+19), 2nd octave (+24)
          const v0 = Math.max(0, H[base + n0] - .55 * meanH);
          const v1 = n0 + 12 < NOTES ? Math.max(0, H[base + n0 + 12] - .45 * meanH) : 0;
          const v2 = n0 + 19 < NOTES ? Math.max(0, H[base + n0 + 19] - .45 * meanH) : 0;
          const v3 = n0 + 24 < NOTES ? Math.max(0, H[base + n0 + 24] - .45 * meanH) : 0;
          // Penalize sub-harmonics so we don't lock onto an octave below the real lead.
          const sub = n0 - 12 >= 0 ? H[base + n0 - 12] : 0;
          let sc = v0 + .52 * v1 + .30 * v2 + .18 * v3;
          if (sub > v0 * 1.15 && v0 < meanH * 1.2) sc *= .65;
          leadScores[idx] = sc;
          sumScore += sc;
          if (sc > maxRaw) maxRaw = sc;
          const dist = hasHeldNote ? Math.abs(BASE_MIDI + n0 - heldNote) : 0;
          // Gentle continuity bonus keeps smooth phrasing without blocking fast arpeggio leaps!
          const cont = hasHeldNote ? .82 + .18 * Math.exp(-(dist * dist) / 36) : 1;
          if (sc * cont > bestVal) { bestVal = sc * cont; bestIdx = idx; }
        }

        const avgScore = sumScore / leadScores.length;
        // Honest salience: requires genuine tonal prominence AND harmonic dominance over drums.
        const peakSharpness = smooth((maxRaw / Math.max(1e-6, avgScore) - 2.2) / 3.4);
        const harmDom = smooth((harmRatio - .28) / .38);
        const presence = audible[frame] * peakSharpness * harmDom;
        melodyPresence[frame] = presence;

        const targetNote = BASE_MIDI + LEAD_BASE + bestIdx;
        if (presence > .18) {
          if (!hasHeldNote) { heldNote = targetNote; hasHeldNote = true; }
          else heldNote += clamp(targetNote - heldNote, -7, 7) * (.42 + .40 * presence);
        }
        pitchSemi[frame] = heldNote;
      } else {
        pitchSemi[frame] = heldNote;
        melodyPresence[frame] = 0;
      }
    }

    // Harmonic / chord change via cosine distance between preceding and following chroma windows.
    const cWin = Math.round(.48 * FPS);
    const cBefore = new Float32Array(12);
    const cAfter = new Float32Array(12);
    for (let i = cWin; i < count - cWin; i++) {
      cBefore.fill(0);
      cAfter.fill(0);
      for (let k = i - cWin; k < i; k++) {
        const b = k * 12;
        for (let c = 0; c < 12; c++) cBefore[c] += chroma[b + c];
      }
      for (let k = i; k < i + cWin; k++) {
        const b = k * 12;
        for (let c = 0; c < 12; c++) cAfter[c] += chroma[b + c];
      }
      let dot = 0, nb = 0, na = 0;
      for (let c = 0; c < 12; c++) {
        dot += cBefore[c] * cAfter[c];
        nb += cBefore[c] * cBefore[c];
        na += cAfter[c] * cAfter[c];
      }
      const cosSim = nb > 1e-8 && na > 1e-8 ? dot / Math.sqrt(nb * na) : 1;
      harmonicChange[i] = audible[i] * smooth((1 - cosSim - .08) / .42);
    }
    const harmFlux = mean(harmonicChange, .09);

    // Clean melody contour (pure pitch relative to phrase center — ZERO hi-hat brightness mixing!)
    const pitchBed = mean(pitchSemi, 2.2);
    const presenceSmooth = mean(melodyPresence, .14);
    const melodyRaw = zeros();
    for (let i = 0; i < count; i++) {
      melodyRaw[i] = presenceSmooth[i] * clamp((pitchSemi[i] - pitchBed[i]) / 5.5, -1, 1);
    }
    const melody = mean(melodyRaw, .07);
    const melodyMotionRaw = zeros();
    const mStep = 4; // 80 ms delta catches both vocals and fast arpeggio runs!
    for (let i = mStep; i < count - mStep; i++) {
      melodyMotionRaw[i] = presenceSmooth[i] * clamp((melody[i + mStep] - melody[i - mStep]) * 2.2, -1, 1);
    }
    const melodyMotion = mean(melodyMotionRaw, .08);

    // 6. Peak-picking for clean percussive hits (kick, snare, air) using LOCAL dynamics
    //    so soft timpani / "tum-tum" hits in quiet intros (e.g. orchestral crescendos) are caught too!
    const rmsSmooth = mean(rms, .50);
    const rmsLocal = mean(rms, 2.2);
    function pickPeaks(fluxRow, linLevel, minGap, minRise, shareFloor, isAir = false) {
      const localFlux = mean(fluxRow, .52);
      const levelBed = mean(linLevel, 1.35);
      const refFlux = Math.max(.25, quantile(fluxRow, .94));
      const refLin = Math.max(1e-5, quantile(linLevel, .90));
      const peaks = zeros();
      let last = -100;
      for (let i = 3; i < count - 2; i++) {
        if (!audible[i]) continue;
        // Adaptive floor tracks local quiet passages instead of letting a loud finale mute the intro.
        const localFloor = Math.max(.08 * refFlux, .86 * localFlux[i]);
        const excess = fluxRow[i] - localFloor;
        if (fluxRow[i] < fluxRow[i - 1] || fluxRow[i] <= fluxRow[i + 1] || excess <= .04 * refFlux) continue;
        // True linear energy rise rejects steady harmonic pads and smooth vibrato.
        const beforeLvl = Math.min(linLevel[i - 2], linLevel[i - 3]);
        const rise = (linLevel[i] - beforeLvl) / Math.max(1e-6, linLevel[i]);
        if (rise < minRise) continue;
        const share = linLevel[i] / Math.max(1e-6, rms[i]);
        const shareGate = smooth((share - shareFloor) / (shareFloor * 2.0));
        if (shareGate < .05) continue;
        if (!isAir) {
          const pShare = percussiveEnergy[i] / Math.max(1e-5, harmonicEnergy[i] + percussiveEnergy[i]);
          const crest = rms[i] / Math.max(1e-6, rmsSmooth[i]);
          if (pShare < .14 && crest < 1.10) continue;
        }
        const contrast = excess / Math.max(.08 * refFlux, localFlux[i]);
        const prom = linLevel[i] / Math.max(1e-6, levelBed[i]);
        // Blend local prominence (catches soft intro hits!) with global loudness (keeps loud drops bigger).
        const localLvl = smooth((linLevel[i] / Math.max(1e-6, levelBed[i]) - .92) / .75);
        const globalLvl = smooth((linLevel[i] / refLin - .05) / .40);
        const lvlGate = Math.max(globalLvl, .72 * localLvl * smooth((rms[i] / Math.max(1e-6, rmsLocal[i]) - .70) / .50));
        const riseGate = smooth((rise - minRise) / .20);
        const strength = audible[i] * shareGate * lvlGate * riseGate * clamp((contrast - .16) / 1.7) * clamp(prom / 1.10);
        if (strength < .10) continue;
        if (i - last < minGap) {
          if (strength <= peaks[last]) continue;
          peaks[last] = 0;
        }
        peaks[i] = clamp(strength, 0, 1.15);
        last = i;
      }
      return peaks;
    }

    const kickPeaks = pickPeaks(kickFlux, lowLevel, 7, .09, .16, false);
    const snarePeaks = pickPeaks(snareFlux, midLevel, 5, .11, .11, false);
    const airPeaks = pickPeaks(highFlux, highLevel, 4, .16, .04, true);

    const hits = [];
    function buildPulse(peaks, bandIdx, rise, decay) {
      const out = zeros();
      for (let i = 0; i < count; i++) {
        if (peaks[i] <= 0) continue;
        hits.push({ time: i / FPS, band: bandIdx, strength: peaks[i] });
        const lo = -Math.ceil(rise * FPS * 2);
        const hi = Math.ceil(decay * FPS * 3);
        for (let k = lo; k <= hi; k++) {
          const j = i + k;
          if (j < 0 || j >= count) continue;
          const w = k < 0 ? rise : decay;
          out[j] = Math.max(out[j], peaks[i] * Math.exp(-.5 * (k / FPS / w) ** 2));
        }
      }
      return out;
    }

    const kick = buildPulse(kickPeaks, 0, .06, .16);
    const snare = buildPulse(snarePeaks, 1, .035, .10);
    const air = buildPulse(airPeaks, 2, .02, .07);
    hits.sort((a, b) => a.time - b.time || a.band - b.band);

    progress(.78);

    // 7. Dynamic-Programming Beat & Bar Grid Tracker (Ellis algorithm).
    const onset = zeros();
    const body = zeros();
    let totalBody = 0;
    for (let i = 0; i < count; i++) {
      // Merge kick + snare within 40 ms so a broadband kick counts as one arrival.
      const kPrev = Math.max(kickPeaks[i - 1] || 0, kickPeaks[i - 2] || 0);
      const kOwn = kickPeaks[i] > kPrev ? kickPeaks[i] : 0;
      const kNear = Math.max(kickPeaks[i - 2] || 0, kickPeaks[i - 1] || 0, kickPeaks[i], kickPeaks[i + 1] || 0, kickPeaks[i + 2] || 0);
      // Compare raw linear mid energy vs high energy to reject thin cymbal/hi-hat ticks.
      const midVsHigh = midLevel[i] / Math.max(1e-6, highLevel[i]);
      const notHat = smooth((midVsHigh - .82) / 1.15);
      // Also require real broadband RMS crest so tiny background hats don't inflate beat density.
      const crest = smooth((rms[i] / Math.max(1e-6, rmsSmooth[i]) - 1.04) / .55);
      const sClean = snarePeaks[i] * (1 - .85 * kNear) * notHat * (.28 + .72 * crest);
      body[i] = Math.max(kOwn, sClean * .68);
      totalBody += body[i];
    }
    // Short sharp onset envelope (no DC bias!) for accurate tempo & beat tracking.
    for (let i = 0; i < count; i++) {
      const b = .58 * body[i] + .21 * ((body[i - 1] || 0) + (body[i + 1] || 0));
      const h = totalBody < 4 ? .40 * harmFlux[i] : .12 * harmFlux[i];
      onset[i] = b + h;
    }

    // Global tempo estimation (66 .. 180 BPM => lag 17 .. 45 frames at 50 fps).
    let bestLag = 25;
    let bestTempoScore = 0;
    const lagScores = new Float32Array(48);
    let onsetEnergy = 0;
    for (let i = 0; i < count; i++) onsetEnergy += onset[i] * onset[i];
    if (onsetEnergy > 1.2) {
      for (let lag = 17; lag <= 45; lag++) {
        let cross = 0, pa = 0, pb = 0;
        for (let i = lag; i < count; i++) {
          const x = onset[i];
          const y = .5 * onset[i - lag] + .25 * ((onset[i - lag - 1] || 0) + (onset[i - lag + 1] || 0));
          cross += x * y;
          pa += x * x;
          pb += y * y;
        }
        const corr = cross / Math.max(1e-8, Math.sqrt(pa * pb));
        const bpm = 60 * FPS / lag;
        const prior = .90 + .10 * Math.exp(-(((bpm - 118) / 42) ** 2));
        lagScores[lag] = corr;
        if (corr * prior > bestTempoScore) { bestTempoScore = corr * prior; bestLag = lag; }
      }
    }

    // Parabolic refinement of beat period.
    const lA = lagScores[bestLag - 1] || 0;
    const lB = lagScores[bestLag] || 0;
    const lC = lagScores[bestLag + 1] || 0;
    const denomLag = lA - 2 * lB + lC;
    const refine = denomLag < -1e-6 ? clamp(.5 * (lA - lC) / denomLag, -.5, .5) : 0;
    const period = bestLag + refine; // frames per beat
    const bpm = 60 * FPS / period;
    const beatConfidence = onsetEnergy > 1.2 ? smooth((lB - .18) / .38) : 0;

    const beats = [];
    const bars = [];
    const beatPulse = zeros();
    const barPulse = zeros();
    let detectedMeter = 4;

    if (beatConfidence > .18 && count > period * 3) {
      // DP Beat Tracking: find beat sequence maximally aligned with real onsets at ~period spacing.
      const dp = new Float32Array(count);
      const back = new Int32Array(count).fill(-1);
      const minStep = Math.max(8, Math.round(period * .55));
      const maxStep = Math.min(count - 1, Math.round(period * 1.65));
      const tightness = 3.2;

      for (let i = 0; i < count; i++) {
        let bestPrev = -1;
        let bestPrevScore = -1e9;
        const lo = Math.max(0, i - maxStep);
        const hi = i - minStep;
        for (let j = lo; j <= hi; j++) {
          const ratio = Math.log((i - j) / period);
          const sc = dp[j] - tightness * ratio * ratio;
          if (sc > bestPrevScore) { bestPrevScore = sc; bestPrev = j; }
        }
        dp[i] = onset[i] + (bestPrev >= 0 ? bestPrevScore : 0);
        back[i] = bestPrev;
      }

      // Backtrack from best ending beat inside final 1.5*period window.
      let cur = count - 1;
      let endBest = -1e9;
      for (let i = Math.max(0, count - Math.round(period * 1.5)); i < count; i++) {
        if (dp[i] > endBest) { endBest = dp[i]; cur = i; }
      }
      const beatFrames = [];
      while (cur >= 0) {
        if (audible[cur] > .05) beatFrames.push(cur);
        cur = back[cur];
      }
      beatFrames.reverse();

      // Determine meter (4/4 vs 3/4) and downbeat phase using kick + harmonic change + energy accent.
      const phase4 = [0, 0, 0, 0];
      const phase3 = [0, 0, 0];
      for (let idx = 0; idx < beatFrames.length; idx++) {
        const f = beatFrames[idx];
        const w = 1.0 * kick[f] + .95 * harmFlux[f] + .45 * energy[f];
        phase4[idx % 4] += w;
        phase3[idx % 3] += w;
      }
      let p4 = 0, p3 = 0;
      for (let p = 1; p < 4; p++) if (phase4[p] > phase4[p4]) p4 = p;
      for (let p = 1; p < 3; p++) if (phase3[p] > phase3[p3]) p3 = p;
      const sum4 = phase4[0] + phase4[1] + phase4[2] + phase4[3];
      const sum3 = phase3[0] + phase3[1] + phase3[2];
      const contrast4 = sum4 > 1e-5 ? (phase4[p4] - (sum4 - phase4[p4]) / 3) / (sum4 / 4) : 0;
      const contrast3 = sum3 > 1e-5 ? (phase3[p3] - (sum3 - phase3[p3]) / 2) / (sum3 / 3) : 0;
      const meter = (beatFrames.length >= 12 && contrast3 > contrast4 * 1.25 && contrast3 > .14) ? 3 : 4;
      const downPhase = meter === 3 ? p3 : p4;
      let barNum = 0;

      for (let idx = 0; idx < beatFrames.length; idx++) {
        const f = beatFrames[idx];
        const beatInBar = ((idx - downPhase) % meter + meter) % meter;
        const isBar = beatInBar === 0;
        const strength = clamp(.35 + .65 * Math.max(kick[f], snare[f], harmFlux[f], energy[f] * .6));
        const time = f / FPS;
        beats.push({ time, strength, isBar, beatInBar, meter, index: idx });
        if (isBar) bars.push({ time, strength, beatIndex: idx, barIndex: barNum++, meter });

        // Paint visual beat & bar pulse envelopes (exact sound-timed rings!).
        const rise = isBar ? .045 : .03;
        const decay = isBar ? .18 : .11;
        for (let k = -Math.ceil(rise * FPS * 2); k <= Math.ceil(decay * FPS * 3); k++) {
          const j = f + k;
          if (j < 0 || j >= count) continue;
          const w = k < 0 ? rise : decay;
          const v = strength * Math.exp(-.5 * (k / FPS / w) ** 2);
          beatPulse[j] = Math.max(beatPulse[j], v);
          if (isBar) barPulse[j] = Math.max(barPulse[j], v);
        }
      }
      detectedMeter = meter;
    }

    // 8. Full-spectrum local-adaptive micro-bump detector:
    //    Catches EVERY rhythmic "pum-pum", quiet background "tum-tum", synth/bass pulse, AND vocal syllable accent
    //    even in quiet intros (-24 dB below chorus!), while staying completely silent on flat pads!
    const localFull = mean(fullFlux, .72);
    const localLow = mean(lowLevel, 1.1);
    const localRms = mean(rms, 1.1);
    const refFull = Math.max(.25, quantile(fullFlux, .90));
    const localArrival = (arr, idx, localArr) => {
      const before = (arr[idx - 4] + arr[idx - 3] + arr[idx - 2]) / 3;
      let peak = 0;
      for (let k = idx; k < Math.min(arr.length, idx + 4); k++) peak = Math.max(peak, arr[k]);
      return (peak - before) / Math.max(1e-6, before, localArr[idx] * .20);
    };
    const rawMicro = [];
    for (let i = 4; i < count - 2; i++) {
      if (audible[i] < .05) continue;
      // Reject pure high-frequency hi-hat ticks (no low/mid body) so hats alone don't flood bumps.
      const bodyEnergy = lowLevel[i] + midLevel[i];
      if (bodyEnergy < highLevel[i] * .62 && kickPeaks[i] <= 0) continue;
      const floor = Math.max(.025 * refFull, 1.08 * localFull[i]);
      const exc = fullFlux[i] - floor;
      const emph = exc / Math.max(.28, 1.85 * localFull[i] + .18);
      const isPeak = fullFlux[i] >= fullFlux[i - 1] && fullFlux[i] > fullFlux[i + 1] && emph > .26;
      const isPerc = kickPeaks[i] > .16 || snarePeaks[i] > .24;
      if (!isPeak && !isPerc) continue;
      const bodyArr = localArrival(rms, i, localRms);
      const bassArr = localArrival(lowLevel, i, localLow);
      // Require genuine local energy arrival (rejects steady flat sine pads & smooth vibrato).
      if (!isPerc && bodyArr < .14 && (bassArr < .30 || bodyArr < .05)) continue;
      const strength = clamp(
        Math.max(
          kickPeaks[i] * 1.05,
          snarePeaks[i] * .75,
          audible[i] * (.28 + .58 * clamp(emph / 1.35) + .22 * clamp(Math.max(bodyArr, bassArr * .5) / .9))
        ),
        .18, 1.15
      );
      const prev = rawMicro[rawMicro.length - 1];
      if (!prev || i - prev.frame >= 8) {
        rawMicro.push({ frame: i, strength, isKick: kickPeaks[i] > .16 });
      } else if (strength > prev.strength) {
        rawMicro[rawMicro.length - 1] = { frame: i, strength, isKick: prev.isKick || kickPeaks[i] > .16 };
      }
    }
    const bumpEvents = [];
    for (let idx = 0; idx < rawMicro.length; idx++) {
      const ev = rawMicro[idx];
      const prevGap = idx > 0 ? (ev.frame - rawMicro[idx - 1].frame) / FPS : 1.0;
      const nextGap = idx + 1 < rawMicro.length ? (rawMicro[idx + 1].frame - ev.frame) / FPS : 1.0;
      const gap = Math.min(prevGap, nextGap);
      // Keep every repeated rhythmic pulse (gap <= 1.25s) AND every strong isolated hit!
      if (gap <= 1.25 || ev.isKick || ev.strength >= .50) {
        bumpEvents.push({ time: ev.frame / FPS, gap, strength: ev.strength, isKick: ev.isKick });
      }
    }

    // 9. Continuous, threshold-free hybrid speed drive (NO binary step cliff on crescendos like Myth!):
    //    Blends continuous un-thresholded spectral/orchestral motion + continuous loudness/fullness + rhythmic rate.
    const bodyDensity = mean(body, 1.55);
    const pulse = zeros();
    const harmMotion = mean(melodyMotion.map(Math.abs), 1.25);
    const activity = mean(harmFlux, 1.25);
    const sectionEnergy = mean(energy, 1.1);
    const surroundEnergy = mean(energy, 4.0);
    const phrase = zeros();

    // Un-thresholded low/mid musical flux (drums + strings + bass + vocal syllables — immune to hi-hats above 3.3 kHz!).
    const contRaw = zeros();
    for (let i = 0; i < count; i++) {
      const midVsHigh = (lowLevel[i] + midLevel[i]) / Math.max(1e-6, highLevel[i]);
      const bodyMask = smooth((midVsHigh - .55) / 1.1);
      contRaw[i] = audible[i] * bodyMask * (kickFlux[i] + .82 * snareFlux[i] + .58 * tonalFlux[i]);
    }
    const contSmooth = mean(contRaw, 1.15);
    // Use 86th percentile so fast 120+ BPM tracks (like Hypnotic Arpeggio) & full choruses cleanly hit full top speed,
    // while keeping quiet-mastered tracks balanced and flat static pads (contSmooth ~ 0.03) calm!
    const contRef = Math.max(.85, quantile(contSmooth, .86));
    const contRefBlev = Math.max(.85, quantile(contSmooth, .92) * 1.05);
    const hybridDrive = zeros();
    const hybridDriveBlev = zeros();

    for (let i = 0; i < count; i++) {
      const rate = bodyDensity[i] * FPS;
      const beatRate = clamp((rate - .18) / 2.65, 0, 1) ** .86;
      const beatRateBlev = clamp((rate - .18) / 3.15, 0, 1) ** .88;
      pulse[i] = audible[i] * beatRate;

      // Smooth continuous flux drive (no hard peak-picking threshold -> smooth ramp from 0 to 1!).
      const fluxDrive = clamp(contSmooth[i] / contRef, 0, 1) ** .74;
      const fluxDriveBlev = clamp(contSmooth[i] / contRefBlev, 0, 1) ** .78;

      // Continuous liveliness factor: high sensitivity near zero so quiet orchestral builds accelerate immediately,
      // while a completely flat static chord pad (fluxDrive ~ 0, harmMotion ~ 0, activity ~ 0) stays calm!
      const moveAmt = clamp(1.15 * fluxDrive + .75 * beatRate + .70 * activity[i] + .70 * harmMotion[i], 0, 1);
      const orchDrive = power[i] * (.10 + .90 * (moveAmt ** .62));
      const moveAmtBlev = clamp(1.15 * fluxDriveBlev + .75 * beatRateBlev + .70 * activity[i] + .70 * harmMotion[i], 0, 1);
      const orchDriveBlev = power[i] * (.10 + .90 * (moveAmtBlev ** .62));

      // Continuous speed drive: smooth through middle AND reaches full top speed (105..113) on fast drops & choruses!
      const speedMix = .38 * fluxDrive + .34 * orchDrive + .28 * beatRate + .08 * Math.max(fluxDrive, beatRate);
      const speedMixBlev = .36 * fluxDriveBlev + .34 * orchDriveBlev + .30 * beatRateBlev;
      hybridDrive[i] = audible[i] * clamp(speedMix, 0, 1);
      hybridDriveBlev[i] = audible[i] * clamp(speedMixBlev, 0, 1);
      phrase[i] = audible[i] * clamp((sectionEnergy[i] - surroundEnergy[i]) * 2.5, -1, 1);
    }
    const pace = mean(hybridDrive, .28);
    const paceBlev = mean(hybridDriveBlev, .28);

    // 9b. Fly Neon D — ABSOLUTE + RELATIVE continuous speed curve (`paceD`):
    //     - A song's speed ceiling reflects its REAL musical tempo & attack density (slow ballads stay calm, 120-175 BPM flies!).
    //     - Master-volume invariant (scales by refRms, NEVER self-normalizes a quiet ballad's chorus to 1.0!).
    //     - Zero binary peak-threshold cliff (continuous low/mid attack motion follows orchestral crescendos smoothly!).
    const bandMotionRaw = zeros();
    for (let i = 1; i < count; i++) {
      const midVsHigh = (lowLevel[i] + midLevel[i]) / Math.max(1e-6, highLevel[i]);
      const bodyMask = smooth((midVsHigh - .55) / 1.1);
      const dLow = Math.max(0, lowLevel[i] - lowLevel[i - 1]);
      const dMid = Math.max(0, midLevel[i] - midLevel[i - 1]);
      bandMotionRaw[i] = audible[i] * bodyMask * (1.15 * dLow + .90 * dMid) / refRms;
    }
    const bandMotion = mean(bandMotionRaw, 1.10);
    const hybridDriveD = zeros();
    for (let i = 0; i < count; i++) {
      const rate = bodyDensity[i] * FPS;
      // Absolute rhythmic tempo (70 BPM ~ 0.40, 100 BPM ~ 0.62, 120 BPM ~ 0.80, 160-175 BPM ~ 0.98..1.00).
      const beatAbs = clamp((rate - .15) / 2.75, 0, 1) ** .86;
      // Absolute continuous low/mid attack flux (master-volume invariant via refRms, NOT self-normalized to song max!).
      const motionAbs = clamp(bandMotion[i] / .30, 0, 1) ** .82;
      // Continuous liveliness & spectral fullness (flat static pads stay calm; dense orchestral swells & choruses lift!).
      const liveMove = clamp(1.10 * motionAbs + .85 * beatAbs + .65 * activity[i] + .65 * harmMotion[i], 0, 1);
      const fullAbs = clamp((breadth[i] - .18) / .60, 0, 1) * (liveMove ** .70);
      // True physical song velocity: rewards genuine fast beat OR dense continuous motion, without inflating slow ballads!
      const peakDriver = Math.max(beatAbs, motionAbs);
      const absBase = clamp(.38 * beatAbs + .24 * motionAbs + .14 * fullAbs + .26 * peakDriver, 0, .98);
      // Symmetric within-song dynamic contrast: verses drop cleanly, choruses lift,
      // slow ballads stay calm (~40-52), 70-96 BPM sits in rich middle (50-98), 120-175 BPM unlocks 104-113!
      const relContour = (power[i] - .48) * .28 * (.25 + .75 * absBase);
      hybridDriveD[i] = audible[i] * clamp(absBase + relContour, 0, 1);
    }
    const paceD = mean(hybridDriveD, .24);

    // 10. Big musical accents detector (truly major chorus impacts, big drops, dramatic hits -> 360° spin & visual flare!).
    const rmsPre = zeros();
    const preWin = Math.round(.65 * FPS);
    let preSum = 0;
    for (let i = 0; i < count; i++) {
      rmsPre[i] = i > 0 ? preSum / Math.min(i, preWin) : rms[0];
      preSum += rms[i];
      if (i >= preWin) preSum -= rms[i - preWin];
    }
    const accentCurve = zeros();
    const bigAccents = [];
    let lastBig = -250;
    for (let i = preWin; i < count - 4; i++) {
      if (audible[i] < .15) continue;
      const rmsJump = clamp((rms[i] / Math.max(1e-5, rmsPre[i]) - 1.22) / .85, 0, 1);
      const hitPunch = clamp(.55 * kick[i] + .45 * snare[i] + .55 * harmFlux[i] + .35 * barPulse[i], 0, 1);
      const phraseLift = clamp(phrase[i], 0, 1);
      const score = audible[i] * (.48 * rmsJump + .38 * hitPunch + .28 * phraseLift + .12 * energy[i]);
      accentCurve[i] = clamp(score, 0, 1);
    }
    const accentSmooth = mean(accentCurve, .08);
    // Keep big accents genuinely special (~10-22 dramatic moments per full song, >= 3.8s apart).
    const accentThreshold = Math.max(.52, quantile(accentSmooth, .96) * .90);
    for (let i = preWin; i < count - 4; i++) {
      const v = accentSmooth[i];
      if (v < accentThreshold || v < accentSmooth[i - 1] || v <= accentSmooth[i + 1]) continue;
      if (i - lastBig < Math.round(3.8 * FPS)) {
        if (bigAccents.length && v > bigAccents[bigAccents.length - 1].strength) {
          bigAccents[bigAccents.length - 1] = { time: i / FPS, strength: clamp(v, .5, 1) };
          lastBig = i;
        }
        continue;
      }
      bigAccents.push({ time: i / FPS, strength: clamp(v, .5, 1) });
      lastBig = i;
    }

    // Zero-lag centered melodic contours at TWO scales (+ frozen V0.19c melodySlowBlev for Neon Blev):
    const melodySlow = mean(melody, .32);
    const melodySlowBlev = mean(melody, .26);
    const melodyMacro = mean(melody, 1.05);

    // Smooth palette color driven by harmonic/percussive balance and phrase warmth.
    const colorRaw = zeros();
    for (let i = 0; i < count; i++) {
      const hRatio = harmonicEnergy[i] / Math.max(1e-6, harmonicEnergy[i] + percussiveEnergy[i]);
      colorRaw[i] = clamp(.55 * hRatio + .30 * presenceSmooth[i] + .15 * energy[i]);
    }
    const color = mean(colorRaw, .60);

    progress(1);
    return {
      version: 6,
      fps: FPS, bpm, meter: detectedMeter, beatConfidence,
      energy, power, pulse, pace, paceBlev, paceD, phrase,
      kick, snare, air,
      melody, melodySlow, melodySlowBlev, melodyMacro, melodyMotion, melodyPresence: presenceSmooth, harmFlux,
      beatPulse, barPulse, color, audible, accentCurve: accentSmooth,
      hits, beats, bars, bumpEvents, bigAccents
    };
  }

  return { analyze };
})();
