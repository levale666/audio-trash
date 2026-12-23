// Fly Astra v2 only. This function is serialized into the audio worker.
// Preserve linear levels until we know the dynamic range of the entire recording.
function analyzeAstraV2(samples, progress) {
  'use strict';
  const size = 1024, half = size / 2, hop = 240, hz = 12000 / size;
  const count = Math.ceil(samples.length / hop) + 1;
  const row = () => new Float32Array(count);
  const level = row(), bass = row(), noise = row(), attack = row(), brightness = row();
  const real = new Float64Array(size), imag = new Float64Array(size);
  const reversed = new Uint16Array(size), hann = new Float64Array(size);
  const cos = new Float64Array(half), sin = new Float64Array(half);
  const magnitude = new Float64Array(half), previous = new Float64Array(half);
  for (let i = 0; i < size; i++) {
    reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * half);
    hann[i] = .5 - .5 * Math.cos(2 * Math.PI * i / (size - 1));
    if (i < half) {
      cos[i] = Math.cos(2 * Math.PI * i / size);
      sin[i] = -Math.sin(2 * Math.PI * i / size);
    }
  }

  // Follow a coherent sequence of tonal peaks through chords. Keeping several
  // candidates lets a held voice survive a louder ornament or a passing drum.
  const voices = 6;
  const pitch = new Float32Array(voices * count), salience = new Float32Array(voices * count);
  const parent = new Uint8Array(voices * count);
  let cost = new Float64Array(voices), next = cost.slice();
  function trace(frame, tonalPower) {
    const start = frame * voices;
    for (let j = 13; j < 119; j++) {
      const m = magnitude[j], left = magnitude[j - 1], right = magnitude[j + 1];
      if (m < left || m <= right || m <= 1e-6) continue;
      const overtone = k => Math.max(magnitude[k - 1], magnitude[k], magnitude[k + 1]);
      const prominent = Math.max(0, m - .5 * (magnitude[j - 3] + magnitude[j + 3]));
      const value = (.62 * m + .38 * prominent + .42 * Math.min(m, overtone(2 * j))
        + .20 * Math.min(m, overtone(3 * j))) / Math.sqrt(1e-10 + tonalPower);
      let k = start + voices - 1;
      if (value <= salience[k]) continue;
      while (k > start && salience[k - 1] < value) {
        pitch[k] = pitch[k - 1];
        salience[k] = salience[k - 1];
        k--;
      }
      const bin = j + .5 * (right - left) / Math.max(1e-8, 2 * m - left - right);
      pitch[k] = 12 * Math.log2(bin * hz / 110);
      salience[k] = value;
    }
    for (let v = 0; v < voices; v++) {
      const k = start + v;
      let best = -Infinity;
      for (let p = 0; p < voices; p++) {
        const interval = frame ? Math.abs(pitch[k] - pitch[start - voices + p]) : 0;
        const score = cost[p] - Math.min(1.8, .25 * interval);
        if (score > best) { best = score; parent[k] = p; }
      }
      next[v] = best + (salience[k] || (v ? -10 : 0));
    }
    [next, cost] = [cost, next];
  }

  for (let frame = 0; frame < count; frame++) {
    const start = frame * hop - half;
    for (let j = 0; j < size; j++) {
      real[reversed[j]] = (samples[start + j] || 0) * hann[j];
      imag[j] = 0;
    }
    for (let width = 1; width < size; width *= 2) {
      const stride = half / width;
      for (let offset = 0; offset < size; offset += 2 * width) {
        for (let j = 0; j < width; j++) {
          const a = offset + j, b = a + width;
          const c = cos[j * stride], s = sin[j * stride];
          const r = real[b] * c - imag[b] * s, m = real[b] * s + imag[b] * c;
          real[b] = real[a] - r;
          imag[b] = imag[a] - m;
          real[a] += r;
          imag[a] += m;
        }
      }
    }
    let total = 0, low = 0, high = 0, spread = 0, flux = 0, tonal = 0;
    for (let j = 1; j < half; j++) {
      const power = real[j] ** 2 + imag[j] ** 2;
      const value = magnitude[j] = Math.sqrt(power);
      total += power;
      if (j >= 2 && j <= 8) low += power; // 23–94 Hz
      if (j >= 135 && j < 485) { high += power; spread += value; }
      if (j >= 13 && j < 135) {
        tonal += power;
        flux += Math.max(0, value - previous[j]) ** 2;
        previous[j] = value;
      }
    }
    trace(frame, tonal);
    level[frame] = Math.sqrt(total);
    bass[frame] = Math.sqrt(low);
    // Suppress pure high notes even when their peak is as loud as a snare.
    noise[frame] = spread ** 2 / (350 * Math.sqrt(high + 1e-10));
    brightness[frame] = Math.sqrt(high);
    attack[frame] = Math.sqrt(flux);
    if (frame % 512 === 0) progress?.(frame / count);
  }

  const key = row(), clarity = row();
  let voice = cost.indexOf(Math.max(...cost));
  for (let i = count - 1; i >= 0; i--) {
    const k = i * voices + voice;
    key[i] = pitch[k];
    clarity[i] = Math.min(1, salience[k] * 2.4);
    voice = parent[k];
  }
  const sorted = level.slice().sort();
  const reference = Math.max(.001, sorted[Math.floor(.95 * count)], sorted[count - 1] * .28);
  for (const band of [level, bass, noise, attack, brightness]) {
    for (let i = 0; i < count; i++) band[i] /= reference;
  }
  return { version: 1, fps: 50, level, bass, noise, brightness, attack, key, clarity };
}
