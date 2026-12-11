const OrbitPace = (() => {
  'use strict';

  // Serialized into the audio worker. Keep the inputs in audio time, not track distance.
  function measureMomentum({ fps, rms, articulation, brightEdges, breadth, reference }) {
    const clamp = value => Math.max(0, Math.min(1, value));
    const smooth = value => {
      const t = clamp(value);
      return t * t * (3 - 2 * t);
    };
    function windowMean(values, seconds, scale = 1) {
      const radius = Math.round(fps * seconds);
      const prefix = new Float64Array(values.length + 1);
      for (let i = 0; i < values.length; i++) prefix[i + 1] = prefix[i] + values[i];
      return values.map((_, i) => {
        const first = Math.max(0, i - radius);
        const last = Math.min(values.length, i + radius + 1);
        return scale * (prefix[last] - prefix[first]) / (last - first);
      });
    }

    const nearbyLevel = windowMean(rms, .48);
    const nearbyMotion = windowMean(articulation, .42);
    const nearbyBright = windowMean(brightEdges, .42);
    const novelty = articulation.map((rise, i) => Math.max(rise - .55 * nearbyMotion[i],
      2.55 * (brightEdges[i] - .8 * nearbyBright[i])));
    const audible = Math.max(1e-6, reference * .018);
    const attacks = new Float32Array(rms.length);
    const separation = Math.round(fps * .14);
    let last = -Infinity;
    for (let i = 1; i < attacks.length - 1; i++) {
      const emphasis = novelty[i];
      if (emphasis < .14 || emphasis < novelty[i - 1] || emphasis <= novelty[i + 1]) continue;
      if (rms[i] < Math.max(audible, nearbyLevel[i] * .25)) continue;
      let peak = rms[i];
      let slope = 0;
      let bright = 0;
      for (let j = Math.max(1, i - 2); j <= Math.min(rms.length - 1, i + 1); j++) {
        peak = Math.max(peak, rms[j]);
        slope = Math.max(slope, rms[j] - rms[j - 1]);
        bright = Math.max(bright, brightEdges[j]);
      }
      const crest = peak / Math.max(audible, nearbyLevel[i]);
      const body = smooth((crest - 1.03) / .57) * (.38 + .62 * smooth((slope / peak - .12) / .25));
      const treble = smooth((bright - .025) / .13);
      // Smooth syllables and a drum's tail can move the spectrum without adding another beat.
      const impact = Math.max(body, treble);
      const weight = smooth((emphasis - .11) / .34) * (.15 + .85 * impact);
      if (i - last < separation) {
        if (weight <= attacks[last]) continue;
        attacks[last] = 0;
      }
      attacks[i] = weight;
      last = i;
    }

    // Count arrivals over a phrase. One hit can be strong without making the section fast.
    const density = windowMean(attacks, 1.12, fps);
    const bed = windowMean(breadth.map((width, i) => width * clamp(rms[i] / Math.max(audible, nearbyLevel[i]))), 1.12);
    return windowMean(density.map((rate, i) => {
      const layered = smooth((bed[i] - .21) / .21);
      const full = 3.18 - .69 * layered;
      return smooth((rate - 1.18) / (full - 1.18));
    }), .34);
  }

  return { measureMomentum };
})();
