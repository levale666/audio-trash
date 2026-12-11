const OrbitFractals = (() => {
  'use strict';

  const { TAU, clamp, mix } = OrbitCore;
  const SIZE = 512;
  const AMBER_RAMP = [
    [0, 7, 4, 14], [.13, 19, 11, 40], [.30, 62, 79, 17], [.48, 231, 153, 22],
    [.62, 255, 216, 77], [.74, 189, 77, 13], [.88, 61, 13, 15], [1, 7, 4, 14]
  ];
  const PETAL_BANDS = [
    { inner: .82, tip: 1.02, count: 36, offset: .5, dark: '#081b36', bright: '#25757c', rim: '#629b91' },
    { inner: .65, tip: .90, count: 24, offset: 0, dark: '#0e2450', bright: '#247878', rim: '#bf9860' },
    { inner: .49, tip: .71, count: 24, offset: .5, dark: '#0b2944', bright: '#459b8d', rim: '#9ac6a6' },
    { inner: .33, tip: .56, count: 16, offset: 0, dark: '#10174b', bright: '#3e6bc1', rim: '#89c4ba' },
    { inner: .19, tip: .38, count: 16, offset: .5, dark: '#153148', bright: '#3c8f87', rim: '#ddb578' },
    { inner: .065, tip: .23, count: 12, offset: 0, dark: '#0d295d', bright: '#56b4ad', rim: '#d7d8aa' }
  ];

  function spiralPixels(size, ramp, first = 0, last = size, pixels = new Uint8Array(size * size * 4)) {
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
    const mix = (a, b, weight) => a + (b - a) * weight;
    const iterations = 148;
    const escapeLog = Math.log(8);
    for (let y = first; y < last; y++) {
      const imaginary = .13171 + .0045 * ((y + .5) / size - .5);
      for (let x = 0; x < size; x++) {
        const real = -.74350 + .0045 * ((x + .5) / size - .5);
        let a = 0;
        let b = 0;
        let magnitude = 0;
        let stripes = 0;
        let stripe = 0;
        let step = 0;
        // Smooth orbit stripes on the nested spirals of the Mandelbrot boundary.
        while (step < iterations && magnitude <= 64) {
          const next = a * a - b * b + real;
          b = 2 * a * b + imaginary;
          a = next;
          magnitude = a * a + b * b;
          const sine = b / Math.sqrt(magnitude);
          const sineSquared = sine * sine;
          stripe = .5 + .5 * sine * (5 + sineSquared * (-20 + 16 * sineSquared));
          stripes += stripe;
          step++;
        }
        const index = 4 * (y * size + x);
        pixels[index + 3] = 255;
        if (magnitude <= 64) {
          pixels[index] = 5;
          pixels[index + 1] = 4;
          pixels[index + 2] = 11;
          continue;
        }
        const fraction = clamp(Math.log2(.5 * Math.log(magnitude) / escapeLog), 0, 1);
        const depth = step - fraction;
        const color = .0315 * depth + 1.15 * (stripes - fraction * stripe) / depth + .04;
        const phase = color - Math.floor(color);
        let stop = 0;
        while (ramp[stop + 1][0] < phase) stop++;
        const lower = ramp[stop];
        const upper = ramp[stop + 1];
        const weight = (phase - lower[0]) / (upper[0] - lower[0]);
        for (let channel = 0; channel < 3; channel++) {
          pixels[index + channel] = Math.round(mix(lower[channel + 1], upper[channel + 1], weight));
        }
      }
    }
    return pixels;
  }

  let pixelData, spiral, mandala, preparing;
  async function yieldingPixels() {
    const pixels = new Uint8Array(SIZE * SIZE * 4);
    for (let row = 0; row < SIZE; row += 2) {
      spiralPixels(SIZE, AMBER_RAMP, row, Math.min(SIZE, row + 2), pixels);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    pixelData = pixels;
  }

  function prepare() {
    if (pixelData) return Promise.resolve();
    if (preparing) return preparing;
    preparing = new Promise((resolve, reject) => {
      let worker, url;
      const cleanup = () => { worker?.terminate(); if (url) URL.revokeObjectURL(url); };
      const fallback = () => { cleanup(); yieldingPixels().then(resolve, reject); };
      try {
        const script = `self.onmessage=()=>{const pixels=(${spiralPixels})(${SIZE},${JSON.stringify(AMBER_RAMP)});self.postMessage(pixels,[pixels.buffer]);};`;
        url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
        worker = new Worker(url);
        worker.onmessage = ({ data }) => { cleanup(); pixelData = data; resolve(); };
        worker.onerror = fallback;
        worker.postMessage(null);
      } catch { fallback(); }
    }).catch(error => { preparing = null; throw error; });
    return preparing;
  }

  function spiralTexture() {
    if (spiral) return spiral;
    pixelData ??= spiralPixels(SIZE, AMBER_RAMP);
    const texture = new THREE.DataTexture(pixelData, SIZE, SIZE, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
    return spiral = filterTexture(texture);
  }

  function strokeRing(ink, radius, width, color) {
    ink.beginPath();
    ink.arc(0, 0, radius, 0, TAU);
    ink.lineWidth = width;
    ink.strokeStyle = color;
    ink.stroke();
  }

  function dot(ink, x, radius, color) {
    ink.beginPath();
    ink.arc(x, 0, radius, 0, TAU);
    ink.fillStyle = color;
    ink.fill();
  }

  function petal(ink, inner, tip, width) {
    const span = tip - inner;
    ink.beginPath();
    ink.moveTo(inner, 0);
    ink.bezierCurveTo(inner + .31 * span, -1.32 * width, tip - .22 * span, -.78 * width, tip, 0);
    ink.bezierCurveTo(tip - .22 * span, .78 * width, inner + .31 * span, 1.32 * width, inner, 0);
    ink.closePath();
  }

  function petalBand(ink, { inner, tip, count, offset, dark, bright, rim }) {
    const span = tip - inner;
    const step = TAU / count;
    const width = (inner + tip) * .44 * Math.sin(step * .5);
    ink.save();
    ink.rotate(offset * step);
    for (let i = 0; i < count; i++) {
      const glaze = ink.createLinearGradient(inner, 0, tip, 0);
      glaze.addColorStop(0, dark);
      glaze.addColorStop(.60, bright);
      glaze.addColorStop(1, '#112842');
      petal(ink, inner, tip, width);
      ink.fillStyle = glaze;
      ink.fill();
      ink.strokeStyle = rim;
      ink.lineWidth = .007;
      ink.stroke();
      petal(ink, inner + .14 * span, tip - .095 * span, width * .63);
      ink.fillStyle = dark;
      ink.fill();
      ink.strokeStyle = '#4c979d';
      ink.lineWidth = .0038;
      ink.stroke();

      petal(ink, inner + .34 * span, tip - .19 * span, width * .31);
      ink.fillStyle = bright;
      ink.fill();
      dot(ink, inner + .67 * span, Math.min(.009, width * .27), '#ebc58a');
      ink.rotate(step);
    }
    ink.restore();
  }

  function mandalaTexture() {
    if (mandala) return mandala;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ink = canvas.getContext('2d');
    ink.translate(SIZE / 2, SIZE / 2);
    ink.scale(SIZE / 2, SIZE / 2);
    ink.fillStyle = '#08172b';
    ink.fillRect(-1, -1, 2, 2);
    for (const band of PETAL_BANDS) petalBand(ink, band);
    for (const radius of [.078, .203, .351, .512, .661, .825, .969]) {
      strokeRing(ink, radius, .019, '#0b253c');
      strokeRing(ink, radius + .008, .004, '#548b91');
      strokeRing(ink, radius - .006, .005, '#bb965f');
      ink.save();
      const count = Math.round(104 * radius) + 12;
      for (let i = 0; i < count; i++) {
        dot(ink, radius, .0047, '#80b9ab');
        ink.rotate(TAU / count);
      }
      ink.restore();
    }
    dot(ink, 0, .059, '#204b76');
    strokeRing(ink, .044, .006, '#8ec7bc');
    dot(ink, 0, .030, '#d2b075');
    dot(ink, 0, .015, '#b9e8d6');
    return mandala = filterTexture(new THREE.CanvasTexture(canvas));
  }

  function filterTexture(texture) {
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  }

  function sequence(route) {
    if (route.custom?.pattern === 'spiral') return () => 0;
    if (route.custom?.pattern === 'mandala') return () => 1;
    const interval = route.custom?.patternInterval ?? 15;
    const times = [];
    let previous = 0;
    for (const { time } of route.director?.events ?? []) {
      if (time > route.duration - 3) break;
      while (time - previous > interval * 1.6) times.push(previous += interval);
      if (time - previous >= 8) times.push(previous = time);
    }
    while (route.duration - previous > interval * 1.6) times.push(previous += interval);
    if (!times.length && route.duration >= 4.8) times.push(Math.min(13, .52 * route.duration));

    const fade = Math.min(1.55, .15 * route.duration);
    const sections = times.map(time => ({ start: route.distanceAt(time - fade), end: route.distanceAt(time + fade) }));
    return distance => {
      let index = 0;
      while (index < sections.length && distance >= sections[index].end) index++;
      const section = sections[index];
      const t = section ? clamp((distance - section.start) / (section.end - section.start), 0, 1) : 0;
      const blend = t * t * (3 - 2 * t);
      return index % 2 ? 1 - blend : blend;
    };
  }

  return { prepare, spiralTexture, mandalaTexture, sequence };
})();
