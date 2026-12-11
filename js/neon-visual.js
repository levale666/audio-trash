const OrbitNeonVisual = (() => {
  'use strict';

  function material() {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: {
        pulse: { value: 0 }, playhead: { value: 0 }, motion: { value: 1 },
        patternScale: { value: 1 }, brightness: { value: 1 },
        ...OrbitPalette.uniforms()
      },
      vertexShader: `
        attribute vec3 ribbon;
        attribute vec4 neonSound;
        attribute vec4 neonBeat;
        attribute float roadVisibility;
        varying float trackVisibility;
        varying vec2 panel;
        varying vec3 track;
        varying vec4 sound;
        varying vec4 beat;
        varying float depth;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          panel = uv;
          track = ribbon;
          sound = neonSound;
          beat = neonBeat;
          trackVisibility = roadVisibility;
          depth = -view.z;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform float pulse;
        uniform float playhead;
        uniform float motion;
        uniform float patternScale;
        uniform float brightness;
        ${OrbitPalette.shader}
        varying vec2 panel;
        varying vec3 track;
        varying vec4 sound;
        varying vec4 beat;
        varying float depth;

        float line(float x, float width) {
          float pixel = max(.0001, fwidth(x));
          float d = abs(fract(x + .5) - .5);
          return (1.0 - smoothstep(width, width + pixel, d)) * (1.0 - smoothstep(.22, .6, pixel));
        }

        void main() {
          float angle = abs(fract(panel.x - track.x + .5) - .5);
          float aa = clamp(fwidth(panel.x - track.x), .001, .024);
          float cut = angle - track.z;
          float wall = mix(1.0 - smoothstep(-aa, aa, cut), 1.0, step(.4999, track.z));
          if (wall < .005) discard;

          float nearSound = exp(-abs(beat.x - playhead) * 4.2) * motion;
          float bay = panel.y / (16.0 * patternScale);
          float column = panel.x * 20.0 / patternScale;

          // Smooth, crisp racing architecture (never jagged or kinked at low speeds).
          float ring = line(bay, .024);
          float collar = line(bay - .055, .009);
          float rail = line(column, .024);
          float spine = line(panel.x * 4.0, .014);
          // Gentle, pure-distance harmonic ribbon wave (zero high-frequency vertex jitter!).
          float silkWave = line(panel.x * 8.0 + .16 * sin(panel.y * .045), .015);

          // Electric Neon palette: cyan rhythm -> electric violet melody -> warm amber downbeat/snare.
          vec3 cyan = vec3(.08, .86, .95);
          vec3 magenta = vec3(.78, .26, .98);
          vec3 amber = vec3(1.0, .62, .22);
          float harmonicTint = smoothstep(.22, .78, beat.w);
          vec3 accent = mix(cyan, magenta, harmonicTint);
          // Melody smoothly shifts the upper/lower wall glow without distorting the rails.
          float melLift = clamp(.5 + .5 * sound.w, 0.0, 1.0);
          vec3 melGlow = mix(cyan, magenta, melLift);

          float face = .5 + .5 * cos(column * 6.2831853);
          vec3 color = vec3(.006, .011, .026) + accent * (.018 + .026 * face);
          color += accent * (rail * .30 + spine * .52);
          color += melGlow * silkWave * (.20 + .34 * abs(sound.w));
          color += mix(accent, vec3(.80, .96, 1.0), .42) * (ring * .64 + collar * .24);

          // Real beat rings (1-2-3-4) and strong downbeat bar rings painted directly at musical time!
          float beatRing = pow(clamp(beat.y, 0.0, 1.0), 2.2);
          float barRing = pow(clamp(beat.z, 0.0, 1.0), 2.0);
          color += cyan * beatRing * (.16 + .34 * nearSound) * (.35 + .65 * face);
          color += mix(magenta, amber, .55) * barRing * (.34 + .52 * nearSound) * (.5 + .5 * ring);

          // Kick, snare, and high-frequency sparkle localized to actual sound events (highlights Audiosurf bumps!).
          float kick = pow(clamp(sound.x, 0.0, 1.0), 1.7);
          float snare = pow(clamp(sound.y, 0.0, 1.0), 1.8);
          color += cyan * kick * (.24 + .52 * nearSound) * (.45 + .55 * max(ring, spine));
          color += amber * snare * (.16 + .38 * nearSound) * (.35 + .65 * line(column + bay * .5, .072));
          color += vec3(.65, .86, 1.0) * sound.z * silkWave * (.16 + .38 * nearSound);

          color = tintArchitecture(color);

          // Crisp, tight scoring ribbon (no bloated visual bleed on Easy, sharp on Dynamic).
          float road = mix(1.0, trackVisibility, jumpTrack);
          float laneEdge = angle - track.y;
          float lane = (1.0 - smoothstep(-aa, aa * .55, laneEdge)) * road;
          float border = (1.0 - smoothstep(.001, .0030 + aa, abs(laneEdge))) * road;
          float halo = exp(-abs(laneEdge) * 145.0) * road;
          float center = 1.0 - smoothstep(.001, .0028 + aa, angle);
          float tread = line(panel.y / 6.5, .030);
          vec3 wash = mix(vec3(.11, .022, .058), pathColor * .13, pathCycle);
          color = mix(color, color * .28 + wash, lane * .85);
          color += pathColor * (border * .82 + halo * .13 + lane * tread * .13);
          color += mix(vec3(1.0, .78, .74), pathColor * .55 + vec3(.42), pathCycle)
            * center * lane * (.26 + .20 * beatRing) * smoothstep(.28, .55, fract(bay));

          float rim = (1.0 - smoothstep(.002, .007 + aa, abs(cut))) * (1.0 - step(.49, track.z));
          color += vec3(.32, .94, 1.0) * rim;
          float fade = 1.0 - smoothstep(175.0, 330.0, depth);
          float opacity = clamp((.80 + .16 * max(max(ring, rail), border)) * fade * wall, 0.0, 1.0);
          gl_FragColor = vec4(color * brightness, opacity);
        }`
    });
  }

  function decorate(geometry, route, start, rings, step, sides) {
    const sound = [];
    const beat = [];
    const out = {};
    for (let j = 0; j <= rings; j++) {
      const time = route.timeAt(start + j * step);
      const n = route.neonAt(time, out);
      for (let i = 0; i <= sides; i++) {
        sound.push(Math.max(n.kick, (n.accent || 0) * .72), n.snare, n.air, n.melody);
        beat.push(time, n.beatPulse, Math.max(n.barPulse, (n.accent || 0) * 1.12), n.color);
      }
    }
    geometry.setAttribute('neonSound', new THREE.Float32BufferAttribute(sound, 4));
    geometry.setAttribute('neonBeat', new THREE.Float32BufferAttribute(beat, 4));
  }

  return { material, decorate };
})();
