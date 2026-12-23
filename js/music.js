const OrbitMusic = (() => {
  'use strict';

  // The worker source is self-contained so the game can also start from a local file.
  function analysisWorker(measureMomentum, analyzeAstra, analyzeNeon, analyzeV2) {
    'use strict';

    const SAMPLE_RATE = 12000;
    const HOP = 240;
    const FFT_SIZE = 512;
    const FPS = SAMPLE_RATE / HOP;
    const TIMBRE_HOP = 10;
    const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

    function percentile(values, fraction) {
      const stride = Math.max(1, Math.floor(values.length / 14000));
      const sorted = [];
      for (let i = 0; i < values.length; i += stride) sorted.push(values[i]);
      sorted.sort((a, b) => a - b);
      return sorted[Math.floor((sorted.length - 1) * fraction)];
    }

    function spectrum(samples) {
      const count = Math.ceil(samples.length / HOP) + 1;
      const rms = new Float32Array(count);
      const bass = new Float32Array(count);
      const flux = new Float32Array(count);
      const breadth = new Float32Array(count);
      const articulation = new Float32Array(count);
      const brightEdges = new Float32Array(count);
      const bandEdges = [4, 8, 16, 32, 64, 128, FFT_SIZE / 2];
      const bands = new Float64Array(bandEdges.length);
      const timbre = new Float32Array(Math.ceil(count / TIMBRE_HOP) * bands.length);
      const bandHistory = new Float64Array(3 * bands.length);
      const previous = new Float32Array(FFT_SIZE / 2);
      const real = new Float64Array(FFT_SIZE);
      const imag = new Float64Array(FFT_SIZE);
      const hann = new Float64Array(FFT_SIZE);
      const reversed = new Uint16Array(FFT_SIZE);
      const cos = new Float64Array(FFT_SIZE / 2);
      const sin = new Float64Array(FFT_SIZE / 2);

      for (let i = 0; i < FFT_SIZE; i++) {
        hann[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (FFT_SIZE - 1));
        if (i > 0) reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * FFT_SIZE / 2);
        if (i >= FFT_SIZE / 2) continue;
        cos[i] = Math.cos(2 * Math.PI * i / FFT_SIZE);
        sin[i] = -Math.sin(2 * Math.PI * i / FFT_SIZE);
      }

      for (let frame = 0; frame < count; frame++) {
        const start = frame * HOP - FFT_SIZE / 2;
        let power = 0;
        for (let i = 0; i < FFT_SIZE; i++) {
          const input = samples[start + i] || 0;
          real[reversed[i]] = input * hann[i];
          imag[i] = 0;
          power += input * input;
        }
        rms[frame] = Math.sqrt(power / FFT_SIZE);

        for (let size = 2; size <= FFT_SIZE; size *= 2) {
          const half = size / 2;
          const stride = FFT_SIZE / size;
          for (let offset = 0; offset < FFT_SIZE; offset += size) {
            for (let i = 0; i < half; i++) {
              const a = offset + i;
              const b = a + half;
              const c = cos[i * stride];
              const s = sin[i * stride];
              const re = real[b] * c - imag[b] * s;
              const im = real[b] * s + imag[b] * c;
              real[b] = real[a] - re;
              imag[b] = imag[a] - im;
              real[a] += re;
              imag[a] += im;
            }
          }
        }

        let lowPower = 0;
        let change = 0;
        let band = 0;
        bands.fill(0);
        for (let bin = 1; bin < FFT_SIZE / 2; bin++) {
          const power = real[bin] ** 2 + imag[bin] ** 2;
          if (bin === bandEdges[band]) band++;
          bands[band] += power;
          const magnitude = Math.log1p(Math.sqrt(power) * .34);
          const weight = bin <= 8 ? 2.2 : bin <= 36 ? 1 : .6;
          change += Math.max(0, magnitude - previous[bin]) * weight;
          previous[bin] = magnitude;
          if (bin <= 8) lowPower += power;
        }
        bass[frame] = Math.sqrt(lowPower) / (FFT_SIZE * .3);
        flux[frame] = change;
        let bandPower = 0;
        let bandAmplitude = 0;
        let earlierAmplitude = 0;
        let previousAmplitude = 0;
        let rise = 0;
        let brightRise = 0;
        const past = frame % 3 * bands.length;
        const previousHop = (frame + 2) % 3 * bands.length;
        const timbreOffset = Math.floor(frame / TIMBRE_HOP) * bands.length;
        for (let i = 0; i < bands.length; i++) {
          const power = bands[i];
          const amplitude = Math.sqrt(power);
          const earlier = bandHistory[past + i];
          const prior = bandHistory[previousHop + i];
          bandPower += power;
          bandAmplitude += amplitude;
          earlierAmplitude += earlier;
          previousAmplitude += prior;
          rise += Math.max(0, amplitude - earlier);
          if (i >= 5) brightRise += Math.max(0, amplitude - prior);
          bandHistory[past + i] = amplitude;
          timbre[timbreOffset + i] += amplitude;
        }
        // Estimate how many octave bands contribute, independent of overall volume.
        breadth[frame] = clamp((bandAmplitude ** 2 / Math.max(1e-10, bandPower) - 1) / (bands.length - 1), 0, 1);
        // Compare 60 ms apart so a change counts even on a softly mastered track.
        articulation[frame] = (.74 * rise + .26 * Math.max(0, bandAmplitude - earlierAmplitude))
          / Math.max(1e-9, bandAmplitude, earlierAmplitude);
        brightEdges[frame] = brightRise / Math.max(1e-9, bandAmplitude, previousAmplitude);
        if (frame % 400 === 0) self.postMessage({ progress: .48 * frame / count });
      }
      // Keep the balance of frequency bands independent of the section's volume.
      for (let offset = 0; offset < timbre.length; offset += bands.length) {
        let total = 0;
        for (let i = 0; i < bands.length; i++) total += timbre[offset + i];
        if (total > 0) {
          for (let i = 0; i < bands.length; i++) timbre[offset + i] /= total;
        }
      }
      const sectionTimbre = { fps: FPS / TIMBRE_HOP, bands: bands.length, frames: timbre };
      return { rms, bass, flux, breadth, articulation, brightEdges, sectionTimbre };
    }

    function windowMean(values, seconds, fps = FPS) {
      const radius = Math.round(fps * seconds);
      const sums = new Float64Array(values.length + 1);
      for (let i = 0; i < values.length; i++) sums[i + 1] = sums[i] + values[i];
      return values.map((_, i) => {
        const first = Math.max(0, i - radius);
        const last = Math.min(values.length, i + radius + 1);
        return (sums[last] - sums[first]) / (last - first);
      });
    }

    function sectionContrast(values, minimumRange) {
      const quiet = percentile(values, .12);
      const intense = percentile(values, .88);
      const center = (quiet + intense) * .5;
      const range = Math.max(minimumRange, intense - quiet);
      return values.map(value => clamp(.5 + (value - center) / range, 0, 1));
    }

    function sectionDrive(rms, breadth, attacks) {
      const decibels = windowMean(rms.map(value => value * value), .46)
        .map(power => 10 * Math.log10(Math.max(1e-10, power)));
      const level = sectionContrast(decibels, 9);
      const density = sectionContrast(windowMean(breadth, .64), .22);
      const activity = sectionContrast(windowMean(attacks, .72), .22);
      const section = level.map((value, i) => .48 * value + .38 * density[i] + .14 * activity[i]);
      const surrounding = windowMean(section, 3.4);
      const floor = Math.max(-74, percentile(decibels, .92) - 34);
      const drive = section.map((value, i) => {
        const audible = clamp((decibels[i] - floor) / 18, 0, 1);
        return audible * clamp(value + .30 * (value - surrounding[i]), 0, 1);
      });
      return windowMean(drive, .31);
    }

    function repeatedBumps(flux, rms, bass, loud, low) {
      const local = windowMean(flux, .76);
      const emphasis = flux.map((attack, i) => rms[i] > Math.max(.0014, loud * .03)
        ? (attack - 1.2 * local[i]) / Math.max(.72, 2.4 * local[i] + .44) : 0);
      function arrival(values, index, minimum) {
        const before = (values[index - 4] + values[index - 3] + values[index - 2]) / 3;
        let peak = 0;
        for (let i = index; i < Math.min(values.length, index + 4); i++) peak = Math.max(peak, values[i]);
        return (peak - before) / Math.max(minimum, before);
      }
      const attacks = [];
      for (let i = 4; i < emphasis.length - 2; i++) {
        if (emphasis[i] < .46 || emphasis[i] < emphasis[i - 1] || emphasis[i] <= emphasis[i + 1]) continue;
        const body = arrival(rms, i, loud * .06);
        const knock = arrival(bass, i, low * .09);
        if (body < .24 && (knock < .48 || body < .075)) continue;
        const previous = attacks.at(-1);
        if (previous === undefined || i - previous >= 11) attacks.push(i);
        else if (emphasis[i] > emphasis[previous]) attacks[attacks.length - 1] = i;
      }
      const bumps = new Float32Array(rms.length);
      // Rows of [attack frame, nearest gap, half width, height] for alternate hill shapes.
      const events = [];
      let first = 0;
      while (first < attacks.length) {
        let end = first + 1;
        while (end < attacks.length && attacks[end] - attacks[end - 1] <= FPS * 1.02) end++;
        // Isolated hits keep their flash; repeated attacks also shape the track.
        if (end - first >= 3) {
          for (let i = first; i < end; i++) {
            const center = attacks[i];
            const spacing = Math.min(i > first ? center - attacks[i - 1] : Infinity,
              i + 1 < end ? attacks[i + 1] - center : Infinity);
            const half = Math.round(clamp(spacing * .41, 6, 11));
            const height = (.28 + .50 * clamp(emphasis[center], 0, 1)) * clamp(spacing / 18, .42, 1);
            events.push(center, spacing, half, height);
            for (let offset = -half; offset <= half; offset++) {
              const sample = center + offset;
              if (sample >= 0 && sample < bumps.length) bumps[sample] += height * Math.cos(Math.PI * offset / (2 * half)) ** 2;
            }
          }
        }
        first = end;
      }
      return { bumps, bumpEvents: Float64Array.from(events) };
    }

    function melodicContour(samples, rms, loud) {
      const decimation = 3;
      const pitchRate = SAMPLE_RATE / decimation;
      const stride = 2;
      const noteFps = FPS / stride;
      const signal = new Float32Array(Math.floor(samples.length / decimation));
      let bass = 0;
      let floor = 0;
      let band = 0;
      let filtered = 0;
      for (let i = 0; i < signal.length; i++) {
        for (let j = 0; j < decimation; j++) {
          const input = samples[i * decimation + j];
          bass += .066 * (input - bass);
          const raised = input - bass;
          floor += .048 * (raised - floor);
          band += .44 * (raised - floor - band);
          filtered += .52 * (band - filtered);
        }
        signal[i] = filtered;
      }

      const notes = new Float32Array(Math.ceil(rms.length / stride)).fill(NaN);
      const window = 156;
      const shortest = Math.round(pitchRate / 730);
      const longest = Math.round(pitchRate / 84);
      const difference = new Float64Array(longest + 2);
      for (let i = 0; i < notes.length; i++) {
        const frame = i * stride;
        if (rms[frame] < Math.max(.002, loud * .036)) continue;
        const start = Math.round(frame * HOP / decimation - (window + longest) / 2);
        if (start < 0 || start + window + longest + 1 >= signal.length) continue;
        let total = 0;
        // YIN's normalized period difference rejects aperiodic attacks and noise.
        for (let lag = 1; lag <= longest + 1; lag++) {
          let sum = 0;
          for (let j = start; j < start + window; j++) {
            const delta = signal[j] - signal[j + lag];
            sum += delta * delta;
          }
          total += sum;
          difference[lag] = total > 1e-9 ? lag * sum / total : 1;
        }
        let period = 0;
        for (let lag = shortest; lag <= longest; lag++) {
          if (difference[lag] <= .25 && difference[lag] <= difference[lag - 1] && difference[lag] < difference[lag + 1]) {
            period = lag;
            break;
          }
        }
        if (!period) continue;
        const left = difference[period - 1];
        const center = difference[period];
        const right = difference[period + 1];
        const refine = clamp(.5 * (left - right) / Math.max(1e-6, left - 2 * center + right), -.5, .5);
        notes[i] = 12 * Math.log2(pitchRate / ((period + refine) * 220));
      }

      for (let i = 1; i < notes.length - 1; i++) {
        const before = notes[i - 1];
        const after = notes[i + 1];
        if (Math.abs(before - after) > 2.2 || !Number.isFinite(before + after)) continue;
        const middle = (before + after) * .5;
        if (!Number.isFinite(notes[i]) || Math.abs(notes[i] - middle) > 5) notes[i] = middle;
      }

      const contour = new Float32Array(notes.length);
      let first = 0;
      while (first < notes.length) {
        if (!Number.isFinite(notes[first])) { first++; continue; }
        let end = first + 1;
        while (end < notes.length && Number.isFinite(notes[end]) && Math.abs(notes[end] - notes[end - 1]) < 6) end++;
        if (end - first >= Math.ceil(noteFps * .46)) {
          const phrase = windowMean(notes.slice(first, end), .095, noteFps);
          const local = windowMean(phrase, .63, noteFps);
          let low = Infinity;
          let high = -Infinity;
          for (const note of phrase) {
            low = Math.min(low, note);
            high = Math.max(high, note);
          }
          if (high - low >= 1.45) {
            const center = (low + high) * .5;
            for (let i = 0; i < phrase.length; i++) {
              const blend = clamp(Math.min(i, phrase.length - 1 - i) / (.19 * noteFps), 0, 1);
              contour[first + i] = blend * clamp((phrase[i] - .61 * local[i] - .39 * center) / 4.2, -1, 1);
            }
          }
        }
        first = end;
      }
      return rms.map((_, i) => {
        const note = Math.floor(i / stride);
        return contour[note] + (contour[Math.min(note + 1, contour.length - 1)] - contour[note]) * (i % stride) / stride;
      });
    }

    function tempoEstimate(onsets, start, end, fallback) {
      const scores = new Float32Array(57);
      let sum = 0;
      for (let i = start; i < end; i++) sum += onsets[i] ** 2;
      if (end - start < FPS * 3 || sum < .9) return fallback;
      let best = 25;
      let bestWeight = 0;
      for (let lag = 15; lag <= 56; lag++) {
        let correlation = 0;
        let leadingPower = 0;
        let trailingPower = 0;
        for (let i = start + lag; i < end; i++) {
          const leading = onsets[i];
          const trailing = onsets[i - lag];
          correlation += leading * trailing;
          leadingPower += leading * leading;
          trailingPower += trailing * trailing;
        }
        scores[lag] = correlation / Math.max(.001, Math.sqrt(leadingPower * trailingPower));
        if (lag === 15 || lag === 56) continue;
        const bpm = 60 * FPS / lag;
        const weight = scores[lag] * (.86 + .14 * Math.exp(-((bpm - 117) ** 2) / (2 * 32 ** 2)));
        if (weight > bestWeight) {
          best = lag;
          bestWeight = weight;
        }
      }
      if (scores[best] < .24) return fallback;

      function periodAt(lag) {
        const a = scores[lag - 1];
        const b = scores[lag];
        const c = scores[lag + 1];
        return lag + clamp(.5 * (a - c) / Math.min(-.00001, a - 2 * b + c), -.5, .5);
      }

      const period = periodAt(best);
      // A strong bar repeat can overshadow the individual beats it contains.
      for (const beats of [3, 2]) {
        const guess = period / beats;
        const lag = Math.round(guess);
        if (lag < 16 || lag > 55) continue;
        if (scores[lag] < scores[best] * .84 || scores[lag] < scores[lag - 1] || scores[lag] < scores[lag + 1]) continue;
        if (Math.abs(periodAt(lag) - guess) < 1) return 60 * FPS / periodAt(lag);
      }
      return 60 * FPS / period;
    }

    function analyze(samples) {
      const { rms, bass, flux, breadth, articulation, brightEdges, sectionTimbre } = spectrum(samples);
      const count = rms.length;
      const reference = percentile(rms, .92);
      const loud = Math.max(.016, reference);
      const low = Math.max(.022, percentile(bass, .92));
      const transient = Math.max(1.25, percentile(flux, .94));
      const energy = new Float32Array(count);
      const sub = new Float32Array(count);
      const accents = new Float32Array(count);
      const rhythmic = new Float32Array(count);
      const tempo = new Float32Array(count);
      const peaks = [];
      let baseline = 0;
      let level = 0;
      let bottom = 0;

      for (let i = 0; i < count; i++) {
        const target = clamp((rms[i] / loud) ** .72, 0, 1.22);
        const lowTarget = clamp((bass[i] / low) ** .8, 0, 1.2);
        level += (target - level) * (target > level ? .19 : .059);
        bottom += (lowTarget - bottom) * (lowTarget > bottom ? .23 : .08);
        energy[i] = level;
        sub[i] = bottom;
        const attack = flux[i] / transient;
        rhythmic[i] = rms[i] > loud * .025 ? clamp(attack - baseline * 1.08 - .08, 0, 2) : 0;
        baseline += (attack - baseline) * .051;
      }

      const peakFloor = Math.max(.22, percentile(rhythmic, .9) * .95);
      for (let i = 2; i < count - 2; i++) {
        const value = rhythmic[i];
        if (value < peakFloor || value < rhythmic[i - 1] || value <= rhythmic[i + 1]) continue;
        const last = peaks.at(-1);
        if (!last || i - last.frame >= 8) peaks.push({ frame: i, value });
        else if (value > last.value) peaks[peaks.length - 1] = { frame: i, value };
      }

      for (const peak of peaks) {
        peak.value = clamp(peak.value / (peakFloor + .42), .16, 1.25);
        // A soft rise before the transient and a longer decay after it.
        for (let offset = -8; offset <= 18; offset++) {
          const frame = peak.frame + offset;
          if (frame < 0 || frame >= count) continue;
          const width = offset < 0 ? 3.1 : 6.8;
          const amplitude = peak.value * Math.exp(-.5 * (offset / width) ** 2);
          accents[frame] = Math.max(accents[frame], amplitude);
        }
      }

      const envelope = rhythmic.map((value, i) => .54 * value
        + .20 * ((rhythmic[i - 1] || 0) + (rhythmic[i + 1] || 0))
        + .03 * ((rhythmic[i - 2] || 0) + (rhythmic[i + 2] || 0)));
      const bpm = tempoEstimate(envelope, 0, count, 114);
      const stride = FPS * 2;
      const window = FPS * 3.6;
      const local = [];
      for (let i = 0; i < count + stride; i += stride) {
        const position = Math.min(i, count - 1);
        const current = tempoEstimate(envelope, Math.max(0, position - window), Math.min(count, position + window), bpm);
        local.push(clamp(current, 55, 190));
      }
      for (let i = 0; i < count; i++) {
        const section = Math.floor(i / stride);
        const phase = (i % stride) / stride;
        tempo[i] = local[section] + (local[section + 1] - local[section]) * phase;
      }
      const drive = sectionDrive(rms, breadth, rhythmic);
      const { bumps, bumpEvents } = repeatedBumps(flux, rms, bass, loud, low);
      const melody = melodicContour(samples, rms, loud);
      const momentum = measureMomentum({ fps: FPS, rms, articulation, brightEdges, breadth, reference });
      return { fps: FPS, energy, sub, accents, tempo, drive, bumps, bumpEvents, melody, momentum, sectionTimbre };
    }

    self.onmessage = ({ data }) => {
      try {
        const request = data.samples ? data : { samples: data };
        if (request.v2) {
          const result = request.onlyV2 ? {} : analyze(request.samples);
          result.astraV2 = analyzeV2(request.samples, progress => self.postMessage({ progress: .5 + .5 * progress }));
          const data = [...Object.values(result), ...Object.values(result.astraV2), result.sectionTimbre?.frames];
          self.postMessage({ result }, [...new Set(data.filter(ArrayBuffer.isView).map(v => v.buffer))]);
          return;
        }
        const result = request.onlyAstra || request.onlyNeon ? {} : analyze(request.samples);
        if (request.astra !== false && !request.onlyNeon) result.astra = analyzeAstra(request.samples, progress => self.postMessage({ progress: .5 + .5 * progress }));
        if (request.neon === true && analyzeNeon) result.neon = analyzeNeon(request.samples, progress => self.postMessage({ progress: .5 + .5 * progress }));
        const buffers = Object.values(result).filter(value => ArrayBuffer.isView(value)).map(value => value.buffer);
        if (result.sectionTimbre) buffers.push(result.sectionTimbre.frames.buffer);
        if (result.astra) buffers.push(...Object.values(result.astra).filter(value => ArrayBuffer.isView(value)).map(value => value.buffer));
        if (result.neon) buffers.push(...Object.values(result.neon).filter(value => ArrayBuffer.isView(value)).map(value => value.buffer));
        self.postMessage({ result }, [...new Set(buffers)]);
      } catch {
        self.postMessage({ error: true });
      }
    };
  }

  function fingerprint(buffer) {
    const bytes = new Uint8Array(buffer);
    let hash = 2166136261 ^ bytes.length;
    const stride = Math.max(1, Math.floor(bytes.length / 131072));
    for (let i = 0; i < bytes.length; i += stride) hash = Math.imul(hash ^ bytes[i], 16777619);
    return hash >>> 0;
  }

  function analyzeAudio(buffer, onProgress = () => {}, options = {}) {
    const script = `(${analysisWorker})(${OrbitPace.measureMomentum}, ${OrbitAstraAnalysis.analyze}, ${OrbitNeonAnalysis.analyze}, ${options.v2 ? analyzeAstraV2 : null});`;
    const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    return new Promise((resolve, reject) => {
      let worker;
      const fail = () => reject(new Error(OrbitI18n.t('analysisError')));
      try {
        worker = new Worker(url);
      } catch {
        URL.revokeObjectURL(url);
        fail();
        return;
      }
      const cleanup = () => { worker.terminate(); URL.revokeObjectURL(url); };
      worker.onmessage = ({ data }) => {
        if (data.progress !== undefined) {
          onProgress(options.onlyAstra || options.onlyNeon || options.onlyV2 ? Math.max(0, 2 * data.progress - 1)
            : options.astra === false && !options.neon && !options.v2 ? Math.min(1, 2 * data.progress) : data.progress);
          return;
        }
        cleanup();
        if (data.result) resolve(data.result);
        else fail();
      };
      worker.onerror = () => { cleanup(); fail(); };
      worker.postMessage({ samples: buffer, astra: options.astra !== false, onlyAstra: options.onlyAstra === true,
        v2: options.v2 === true, onlyV2: options.onlyV2 === true,
        neon: options.neon === true, onlyNeon: options.onlyNeon === true }, [buffer.buffer]);
    });
  }

  async function analysisInput(buffer) {
    const rate = 12000;
    const channels = Math.min(2, buffer.numberOfChannels);
    const offline = new OfflineAudioContext(channels, Math.max(1, Math.ceil(buffer.duration * rate)), rate);
    const input = offline.createBufferSource();
    input.buffer = buffer;
    input.connect(offline.destination);
    input.start();
    const rendered = await offline.startRendering();
    const left = rendered.getChannelData(0);
    if (channels === 1) return left;
    const right = rendered.getChannelData(1);
    let leftPower = 0;
    let rightPower = 0;
    let mixPower = 0;
    for (let i = 0; i < left.length; i += 13) {
      leftPower += left[i] ** 2;
      rightPower += right[i] ** 2;
      mixPower += ((left[i] + right[i]) * .5) ** 2;
    }
    // A stereo track with opposing phases still needs a usable onset envelope.
    if (mixPower < Math.max(leftPower, rightPower) * .18) return leftPower >= rightPower ? left : right;
    for (let i = 0; i < left.length; i++) left[i] = (left[i] + right[i]) * .5;
    return left;
  }

  function createMonitor(context) {
    const input = context.createAnalyser();
    input.fftSize = 2048;
    input.minDecibels = -86;
    input.maxDecibels = -20;
    input.smoothingTimeConstant = .61;
    input.connect(context.destination);
    const spectrum = new Uint8Array(input.frequencyBinCount);
    const waveform = new Float32Array(input.fftSize);
    const audio = { bands: new Float32Array(3), wave: new Float32Array(48) };
    const edges = [30, 180, 2200, 9600].map(hz => Math.min(spectrum.length, Math.round(hz * input.fftSize / context.sampleRate)));

    function sample() {
      input.getByteFrequencyData(spectrum);
      input.getFloatTimeDomainData(waveform);
      for (let band = 0; band < audio.bands.length; band++) {
        let sum = 0;
        let peak = 0;
        for (let i = edges[band]; i < edges[band + 1]; i++) {
          sum += spectrum[i];
          peak = Math.max(peak, spectrum[i]);
        }
        const mean = sum / Math.max(1, edges[band + 1] - edges[band]);
        audio.bands[band] = (.64 * mean + .36 * peak) / 255;
      }
      const stride = Math.max(1, Math.min(Math.round(context.sampleRate * .017 / audio.wave.length),
        Math.floor((waveform.length - 1) / (audio.wave.length - 1))));
      for (let i = 0; i < audio.wave.length; i++) {
        const index = waveform.length - 1 - (audio.wave.length - 1 - i) * stride;
        audio.wave[i] = Math.tanh(waveform[index] * 3.1);
      }
      return audio;
    }

    return { input, sample };
  }

  return { analyzeAudio, analysisInput, fingerprint, createMonitor };
})();
