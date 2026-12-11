const OrbitVisualizer = (() => {
  'use strict';

  const { clamp, damp, mix, randomStream, TAU } = OrbitCore;
  const vertexShader = `
    varying vec2 field;
    void main() {
      field = uv;
      gl_Position = vec4(position.xy, .9998, 1.0);
    }`;

  function create(renderer) {
    // A low-resolution feedback buffer is warped and fed back into the next image.
    const targets = Array.from({ length: 2 }, () => new THREE.WebGLRenderTarget(2, 2, {
      depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter
    }));
    const screen = new THREE.PlaneGeometry(2, 2);
    const passCamera = new THREE.Camera();
    const passScene = new THREE.Scene();
    const simulation = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader,
      uniforms: {
        history: { value: targets[0].texture }, aspect: { value: 1 }, time: { value: 0 }, stepTime: { value: .033 },
        spectrum: { value: new THREE.Vector3() }, waveform: { value: new Float32Array(48) },
        drive: { value: 0 }, peak: { value: 0 }, reveal: { value: 0 }, motion: { value: 1 },
        flare: { value: new THREE.Vector3(3, 0, 0) }
      },
      fragmentShader: `
        uniform sampler2D history;
        uniform float aspect;
        uniform float time;
        uniform float stepTime;
        uniform vec3 spectrum;
        uniform float waveform[48];
        uniform float drive;
        uniform float peak;
        uniform float reveal;
        uniform float motion;
        uniform vec3 flare;
        varying vec2 field;

        float waveAt(float phase) {
          float index = fract(phase) * 48.0;
          int i = int(floor(index));
          return mix(waveform[i], waveform[i == 47 ? 0 : i + 1], fract(index));
        }

        float glow(float distance, float width) {
          return exp(-abs(distance) / width);
        }

        void main() {
          vec2 scale = vec2(aspect, 1.0);
          vec2 p = (field - .5) * scale;
          float r = length(p);
          float angle = atan(p.y, p.x + .00001);
          float tick = time * motion;
          float turn = stepTime * motion * (.12 * sin(tick * .9 + r * 12.0) + .24 * spectrum.y + .15 * peak);
          mat2 spin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
          vec2 warped = spin * p * (1.0 - stepTime * motion * (.07 + .30 * spectrum.x + .10 * peak));
          warped += vec2(sin(p.y * 13.0 + tick), cos(p.x * 10.0 - tick * .9)) * stepTime * motion * (.023 + .025 * spectrum.y);
          vec2 sampleUV = .5 + warped / scale;
          float inFrame = step(0.0, sampleUV.x) * step(sampleUV.x, 1.0) * step(0.0, sampleUV.y) * step(sampleUV.y, 1.0);
          vec3 memory = texture2D(history, sampleUV).rgb * exp(-stepTime * (3.4 - 1.75 * reveal)) * inFrame;

          // Sound draws a winding rosette and a mirrored oscilloscope trace into the feedback.
          float waveSample = waveAt(angle / 6.2831853 + .5 + tick * .032);
          float petals = sin(angle * 5.0 + tick * .89 + 1.8 * spectrum.y);
          float braid = cos(angle * 9.0 - tick * 1.24 + 1.2 * spectrum.z);
          float crest = .292 + .095 * spectrum.x + .058 * petals + .024 * braid + .057 * waveSample;
          float outer = crest + .092 + .035 * sin(3.0 * angle - tick) - .048 * waveSample;
          vec3 iris = mix(vec3(.27, .56, 1.0), vec3(1.0, .29, .65), .5 + .5 * sin(angle * 2.0 + tick * .7));
          vec3 aurora = mix(vec3(.22, .93, .89), vec3(.64, .32, 1.0), .5 + .5 * braid);
          float core = glow(r - crest, .0028) * .63 + glow(r - crest, .013) * .32;
          float outerLight = glow(r - outer, .0041) * .50 + glow(r - outer, .021) * .23;
          float trace = .205 + .035 * sin(p.x * 15.0 + tick * 1.1) + .12 * waveAt(field.x + .042 * tick);
          float wave = glow(abs(p.y) - trace, .0068) * smoothstep(.11, .35, abs(p.x));
          float breathing = .40 + .39 * drive + .24 * peak;
          vec3 ink = breathing * (core * iris + outerLight * aurora) + wave * vec3(.35, .45, .96) * (.22 + .33 * spectrum.z);

          // A rising accent sends a ring of sparks outwards from the edge of the view.
          vec2 burstCenter = vec2(cos(flare.y) * min(.39, .34 * aspect), sin(flare.y) * .33);
          vec2 f = p - burstCenter;
          float age = clamp(flare.x / 1.24, 0.0, 1.0);
          float ring = .025 + .27 * (1.0 - pow(1.0 - age, 2.0));
          float fangle = atan(f.y, f.x + .00001);
          float spokes = pow(max(0.0, cos(23.0 * fangle + sin(fangle * 7.0) * 1.25)), 10.0);
          float sparks = glow(length(f) - ring * (1.0 + .14 * sin(fangle * 11.0)), .005 + .006 * spectrum.z) * spokes;
          float halo = glow(length(f) - ring, .008) * .21;
          float decay = smoothstep(0.0, .12, age) * pow(1.0 - age, 1.35);
          vec3 burst = mix(vec3(.57, .73, 1.0), vec3(1.0, .53, .27), .48 + .44 * sin(fangle * 2.0 + flare.y));
          ink += (sparks * 1.65 + halo) * decay * flare.z * burst;

          float middle = smoothstep(.115, .25, r);
          float injection = min(1.0, stepTime * 31.0) * (.33 + .60 * reveal) * middle;
          gl_FragColor = vec4(min(vec3(1.0), max(memory, ink * injection) + ink * injection * .16), 1.0);
        }`
    });
    const pass = new THREE.Mesh(screen, simulation);
    pass.frustumCulled = false;
    passScene.add(pass);

    const display = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader,
      uniforms: { glowTexture: { value: targets[0].texture }, aspect: { value: 1 }, intensity: { value: .34 } },
      fragmentShader: `
        uniform sampler2D glowTexture;
        uniform float aspect;
        uniform float intensity;
        varying vec2 field;
        void main() {
          vec3 color = texture2D(glowTexture, field).rgb;
          float strength = max(color.r, max(color.g, color.b));
          float clearPath = smoothstep(.105, .25, length((field - .5) * vec2(aspect, 1.0)));
          float opacity = min(.85, pow(strength, .78) * intensity) * clearPath;
          gl_FragColor = vec4(color / max(strength, .001), opacity);
        }`
    });
    const mesh = new THREE.Mesh(screen, display);
    mesh.frustumCulled = false;
    mesh.renderOrder = -12;
    const { uniforms } = simulation;
    let index;
    let lastTime;
    let lastBeat;
    let open;
    let nextFlare;
    let flareTime;
    let random;

    function reset() {
      const previous = renderer.getRenderTarget();
      for (const target of targets) {
        renderer.setRenderTarget(target);
        renderer.clear(true, false, false);
      }
      renderer.setRenderTarget(previous);
      index = 0;
      display.uniforms.glowTexture.value = targets[0].texture;
      lastTime = -1;
      lastBeat = 0;
      open = 0;
      nextFlare = .15;
      flareTime = -10;
      uniforms.spectrum.value.set(0, 0, 0);
      uniforms.waveform.value.fill(0);
      uniforms.flare.value.set(3, 0, 0);
      random = randomStream(190312);
    }

    function resize(width, height) {
      const scale = Math.min(1, 480 / Math.max(width, height));
      for (const target of targets) target.setSize(Math.max(16, Math.round(width * scale)), Math.max(16, Math.round(height * scale)));
      uniforms.aspect.value = display.uniforms.aspect.value = width / height;
      reset();
    }

    function update(frame, opening, motion, gain = 1) {
      const { time, sound, beat, drive, tempo } = frame;
      if (lastTime >= 0 && time - lastTime < .026) return;
      const elapsed = lastTime < 0 ? .033 : clamp(time - lastTime, .026, .09);
      const previousOpen = open;
      open = mix(open, opening, damp(opening > open ? 8 : 5, elapsed));
      if ((open >= .28 && previousOpen < .28) || (time >= nextFlare && beat > .64 - .14 * drive && beat - lastBeat > .012)) {
        flareTime = time;
        uniforms.flare.value.y = random() * TAU;
        uniforms.flare.value.z = Math.max(beat * .93, open * .91) * motion;
        nextFlare = time + Math.max(.46, 69 / tempo);
      }
      const bass = sound?.bands[0] ?? .20 + beat * .54;
      const mids = sound?.bands[1] ?? .43 + drive * .21;
      const treble = sound?.bands[2] ?? .29 + beat * .20;
      const response = damp(9, elapsed);
      const bands = uniforms.spectrum.value;
      bands.set(mix(bands.x, bass, response), mix(bands.y, mids, response), mix(bands.z, treble, response));
      const wave = uniforms.waveform.value;
      for (let i = 0; i < wave.length; i++) {
        const point = sound?.wave[i] ?? .27 * Math.sin(i * .48 + time * 2.4) * Math.cos(i * .13 - time * .8);
        wave[i] = mix(wave[i], point, damp(15, elapsed));
      }
      uniforms.time.value = time;
      uniforms.stepTime.value = elapsed;
      uniforms.drive.value = drive;
      uniforms.peak.value = Math.min(1, beat) * motion;
      uniforms.reveal.value = open;
      uniforms.motion.value = motion;
      uniforms.flare.value.x = time - flareTime;
      uniforms.history.value = targets[index].texture;
      const previous = renderer.getRenderTarget();
      index = 1 - index;
      renderer.setRenderTarget(targets[index]);
      renderer.render(passScene, passCamera);
      renderer.setRenderTarget(previous);
      display.uniforms.glowTexture.value = targets[index].texture;
      display.uniforms.intensity.value = (.42 + .86 * open) * (.55 + .45 * motion) * gain;
      lastTime = time;
      lastBeat = beat;
    }

    return { mesh, reset, resize, update };
  }

  return { create };
})();
