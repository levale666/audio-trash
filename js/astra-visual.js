const OrbitAstraVisual = (() => {
  'use strict';

  function material() {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: { pulse: { value: 0 }, playhead: { value: 0 }, motion: { value: 1 }, patternScale: { value: 1 }, brightness: { value: 1 },
        ...OrbitPalette.uniforms() },
      vertexShader: `
        attribute vec3 ribbon;
        attribute vec4 astraSound;
        attribute vec4 astraPhrase;
        attribute float roadVisibility;
        varying float trackVisibility;
        varying vec2 panel;
        varying vec3 track;
        varying vec4 sound;
        varying vec4 phrase;
        varying float depth;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          panel = uv; track = ribbon; sound = astraSound; phrase = astraPhrase;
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
        varying vec4 phrase;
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
          float nearSound = exp(-abs(phrase.x - playhead) * 4.4) * motion;
          float bay = panel.y / (18.0 * patternScale);
          float column = panel.x * 16.0 / patternScale;
          float arch = line(bay, .025);
          float collar = line(bay - .055, .009);
          float rail = line(column, .026);
          float spine = line(panel.x * 4.0, .014);
          // One architectural language: woven filaments -> cut crystal -> broad aurora arcs.
          float morph = smoothstep(.20, .82, phrase.w);
          float contour = sound.w * .42 + phrase.y * .18;
          float weave = line(column + .44 * sin(bay * 2.4 + contour * 4.0), .014);
          float crystal = line(abs(fract(column + .5) - .5) * 2.0 + bay * .9 + contour, .025);
          float aurora = line(panel.x * 8.0 + .65 * sin(bay * .7 + contour * 5.0), .035);
          float engraving = mix(weave, crystal, morph) * .62 + aurora * .30;
          vec3 ice = vec3(.16, .73, .79);
          vec3 violet = vec3(.43, .34, .91);
          vec3 gold = vec3(.94, .58, .23);
          vec3 tint = mix(ice, violet, smoothstep(.18, .82, phrase.w));
          tint = mix(tint, gold, clamp(phrase.y * .6 + phrase.z * .25, 0.0, .48));
          float face = .5 + .5 * cos(column * 6.2831853);
          vec3 color = vec3(.007, .014, .030) + tint * (.025 + .032 * face);
          color += tint * (rail * .36 + spine * .60 + engraving * (.18 + .16 * sound.w));
          color += mix(tint, vec3(.77, .95, 1.0), .40) * (arch * .78 + collar * .36);
          // Embedded sound relief is at its actual route position, ahead of the rider.
          float impact = pow(sound.x, 2.0);
          float percussion = pow(sound.y, 2.0);
          color += tint * impact * (.18 + .48 * nearSound) * (.4 + .6 * face);
          color += gold * percussion * line(column + bay * .55, .09) * (.24 + .40 * nearSound);
          color += vec3(.47, .67, .96) * sound.z * engraving * (.20 + .45 * nearSound);
          color = tintArchitecture(color);
          float road = mix(1.0, trackVisibility, jumpTrack);
          float laneEdge = angle - track.y;
          float lane = (1.0 - smoothstep(-aa * 2.0, aa, laneEdge)) * road;
          float border = (1.0 - smoothstep(.0012, .0037 + aa, abs(laneEdge))) * road;
          float halo = exp(-abs(laneEdge) * 105.0) * road;
          float center = 1.0 - smoothstep(.001, .003 + aa, angle);
          float tread = line(panel.y / 6.0, .035);
          vec3 wash = mix(vec3(.105, .020, .052), pathColor * .13, pathCycle);
          color = mix(color, color * .29 + wash, lane * .88);
          color += pathColor * (border * .83 + halo * .17 + lane * tread * .13);
          color += mix(vec3(1.0, .74, .69),pathColor*.55+vec3(.40),pathCycle)
            * center * lane * (.26 + .22 * impact) * smoothstep(.28, .55, fract(bay));
          float rim = (1.0 - smoothstep(.002, .007 + aa, abs(cut))) * (1.0 - step(.49, track.z));
          color += vec3(.40, .91, .98) * rim;
          float fade = 1.0 - smoothstep(170.0, 326.0, depth);
          float opacity = (.79 + .17 * max(max(arch, rail), border)) * fade * wall;
          gl_FragColor = vec4(color * brightness, opacity);
        }`
    });
  }

  function decorate(geometry, route, start, rings, step, sides) {
    const sound = [], phrase = [], out = {};
    for (let j = 0; j <= rings; j++) {
      const time = route.timeAt(start + j * step);
      const a = route.astraAt(time, out);
      for (let i = 0; i <= sides; i++) {
        sound.push(a.kick, a.snare, a.air, a.melody);
        phrase.push(time, a.phrase, a.pace, a.color);
      }
    }
    geometry.setAttribute('astraSound', new THREE.Float32BufferAttribute(sound, 4));
    geometry.setAttribute('astraPhrase', new THREE.Float32BufferAttribute(phrase, 4));
  }
  return { material, decorate };
})();
