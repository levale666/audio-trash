const OrbitFlyEffects = (() => {
  'use strict';

  const { clamp, mix, randomStream } = OrbitCore;
  const wetGain = { echo: .085, reverb: .11 };

  function envelope(event, time) {
    const phase = clamp(Math.min((time - event.start) / .52, (event.end - time) / .84), 0, 1);
    return phase * phase * (3 - 2 * phase);
  }

  function plan({ fps, accents, tempo }, duration, random = Math.random) {
    if (duration < 6) return null;
    const peaks = [];
    for (let i = 1; i < accents.length - 1; i++) {
      const strength = accents[i];
      if (strength < .33 || strength < accents[i - 1] || strength <= accents[i + 1]) continue;
      peaks.push({ time: i / fps, strength, beatLength: 60 / (tempo[i] || 114) });
    }
    const events = [];
    const count = clamp(Math.round(duration / 34), 1, 10);
    const intro = Math.min(7, duration * .24);
    const slot = (duration - intro - .6) / count;
    const maxLength = Math.min(4.9, slot * .63);
    const types = [];
    for (let i = 0; i < count; i++) {
      const start = Math.max(intro + i * slot, (events.at(-1)?.end ?? 0) + 3.4);
      const end = intro + (i + 1) * slot - maxLength;
      const candidates = peaks.filter(peak => peak.time >= start && peak.time <= end);
      const strong = candidates.filter(peak => peak.strength >= .66);
      const pool = strong.length ? strong : candidates;
      if (!pool.length) continue;

      const peak = pool[Math.floor(random() * pool.length)];
      if (!types.length) types.push(...Object.keys(wetGain));
      const [type] = types.splice(Math.floor(random() * types.length), 1);
      const length = Math.min(maxLength, clamp(peak.beatLength * mix(6.4, 8.0, random()), 2.65, 4.9));
      events.push({ type, start: peak.time, end: peak.time + length, delay: clamp(peak.beatLength * .5, .15, .42) });
    }
    if (!events.length) return null;

    const frame = {};
    return {
      events,
      sample(time) {
        const event = events.find(event => time >= event.start && time < event.end);
        if (!event) return null;
        frame.type = event.type;
        frame.amount = envelope(event, time);
        return frame;
      }
    };
  }

  const impulses = new WeakMap();
  function reverbImpulse(audio) {
    if (impulses.has(audio)) return impulses.get(audio);
    const length = Math.ceil(audio.sampleRate * 1.10);
    const buffer = audio.createBuffer(2, length, audio.sampleRate);
    const random = randomStream(0xFE7A2566);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) samples[i] = (2 * random() - 1) * (1 - i / length) ** 3;
    }
    impulses.set(audio, buffer);
    return buffer;
  }

  function connect(audio, source, output, { events }) {
    source.connect(output);
    const nodes = [];
    const voices = new Map();
    for (const type of new Set(events.map(event => event.type))) {
      const wet = audio.createGain();
      wet.gain.value = 0;
      wet.connect(output);
      let processor;
      if (type === 'echo') {
        processor = audio.createDelay(.55);
        processor.delayTime.value = .27;
        const feedback = audio.createGain();
        feedback.gain.value = .22;
        processor.connect(feedback).connect(processor);
        nodes.push(feedback);
      } else {
        processor = audio.createConvolver();
        processor.buffer = reverbImpulse(audio);
      }
      source.connect(processor).connect(wet);
      nodes.push(wet, processor);
      voices.set(type, { wet, processor });
    }

    return {
      schedule(startAt, position) {
        for (const event of events) {
          const first = Math.max(position, event.start);
          const duration = event.end - first;
          if (duration <= .001) continue;
          const at = startAt + first - position;
          const { wet, processor } = voices.get(event.type);
          const count = Math.ceil(duration * 45) + 1;
          const wetCurve = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            const time = mix(first, event.end, i / (count - 1));
            wetCurve[i] = wetGain[event.type] * envelope(event, time);
          }
          if (event.type === 'echo') processor.delayTime.setValueAtTime(event.delay, at);
          wet.gain.setValueCurveAtTime(wetCurve, at, duration);
        }
      },
      disconnect() { for (const node of nodes) node.disconnect(); }
    };
  }

  return { plan, connect };
})();
