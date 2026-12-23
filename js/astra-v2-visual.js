// The shared Neon vertex attributes carry the actual events of this ride.
// x/y of sound are bass and middle attacks, y/z of beat are notes and section cuts.
const OrbitAstraV2Visual = (() => {
  'use strict';

  function material() {
    const shader = OrbitNeonVisual.material();
    shader.uniforms.flow = { value: 0 };
    shader.fragmentShader = `
      uniform float pulse;
      uniform float flow;
      uniform float playhead;
      uniform float motion;
      uniform float brightness;
      ${OrbitPalette.shader}
      varying vec2 panel;
      varying vec3 track;
      varying vec4 sound;
      varying vec4 beat;
      varying float depth;

      float line(float phase, float width) {
        float pixel = max(.0001, fwidth(phase));
        float d = abs(fract(phase + .5) - .5);
        return (1.0 - smoothstep(width, width + pixel, d)) * (1.0 - smoothstep(.19, .52, pixel));
      }

      void main() {
        float offset = panel.x - track.x;
        float angle = abs(fract(offset + .5) - .5);
        float aa = clamp(fwidth(offset), .001, .024);
        float cut = angle - track.z;
        float wall = mix(1.0 - smoothstep(-aa, aa, cut), 1.0, step(.4999, track.z));
        if (wall < .005) discard;

        float dt = beat.x - playhead;
        float near = exp(-abs(dt) * 4.6) * motion;
        float local = pulse * exp(-abs(dt - .115) * 4.1);
        // At a glide, the visible tunnel can contain many seconds of future
        // music. Keep distant drums dim until their own phrase approaches.
        float arrival = 1.0 - .90 * smoothstep(1.0, 3.2, dt);
        float bass = arrival * clamp(sound.x, 0.0, 1.0);
        float drum = arrival * clamp(sound.y, 0.0, 1.0);
        float note = arrival * clamp(beat.y, 0.0, 1.0);
        float change = arrival * clamp(beat.z, 0.0, 1.0);
        float tone = smoothstep(.06, .94, .30 + .40 * beat.w + .43 * sound.w);
        vec3 ice = vec3(.10, .87, 1.0);
        vec3 violet = vec3(.64, .26, 1.0);
        vec3 gold = vec3(1.0, .54, .16);
        vec3 tint = mix(ice, violet, tone);

        // Long rails keep the speed legible between hits. The bright transverse
        // ribs are placed by the music, including in the open-ride strip.
        float column = panel.x * 24.0;
        float bay = panel.y / 25.0;
        float face = .5 + .5 * cos(column * 6.2831853);
        float spine = line(panel.x * 6.0, .009);
        float rail = line(column, .022);
        float tie = line(bay, .011);
        float thread = line(panel.x * 6.0 + .24 * sound.w + .23, .008);
        float runner = line(column + .21, .037) * line(bay * .5 + .5 * column, .115);
        vec3 color = vec3(.004, .009, .027) + tint * (.019 + .025 * face);
        color += tint * (.24 * rail + .58 * spine + (.29 + .71 * flow) * (.28 * tie + .34 * runner));
        color += mix(ice, tint, .65) * .11 * line(panel.x * 6.0 + .041, .003);
        color += mix(violet, ice, tone) * thread * (.41 + .50 * note + .37 * sound.z);
        color += ice * sound.z * runner * .53;
        float facet = .42 + .58 * smoothstep(.29, .52, face);
        // Let the rib fade as it fills the screen, especially in portrait.
        float light = (.32 + .68 * smoothstep(7.0, 19.0, depth)) * (.52 + .48 * motion);
        float rimLight = .45 + .51 * near;
        vec3 ring = ice * bass * bass + gold * drum * drum;
        float hit = max(bass, drum);
        float core = smoothstep(.63, .86, hit);
        color += light * ring * (.16 + facet * rimLight) * (.52 + .48 * hit);
        color += light * (.54 * ring + vec3(.13, .15, .17)) * core * (.54 + .46 * facet);
        color += light * tint * note * note * (.20 + .38 * near) * (.28 + .72 * face);
        color += light * mix(gold, vec3(1.0), .38) * change * change * (.37 + .38 * near);
        color += local * (.22 * spine + .18 * runner) * ice;
        color = tintArchitecture(color);

        float edge = angle - track.y;
        float lane = 1.0 - smoothstep(-aa, aa * .55, edge);
        float border = 1.0 - smoothstep(.001, .003 + aa, abs(edge));
        float halo = exp(-abs(edge) * 115.0);
        float stripe = 1.0 - smoothstep(.001, .003 + aa, angle);
        float guide = line(panel.y / 9.0 + 2.6 * angle, .035);
        vec3 path = pathColor;
        float strike = max(hit, max(.72 * note, change));
        vec3 pavement = path * (.123 + .046 * face + .064 * local);
        color = mix(color, .20 * color + pavement, lane);
        color += path * (.93 * border + .23 * halo + lane * ((.045 + .105 * flow) * guide + .24 * strike * strike));
        color += lane * (.28 * core * ring + .32 * change * change * gold);
        color += mix(path, vec3(1.0, .93, .84), .68) * lane
          * (.31 * stripe * line(bay, .24) + (.18 + .38 * near) * strike * strike * guide + .43 * border * local);
        float rim = (1.0 - smoothstep(.001, .007 + aa, abs(cut))) * (1.0 - step(.49, track.z));
        color += ice * rim * .97;
        float fade = 1.0 - smoothstep(155.0, 325.0, depth);
        gl_FragColor = vec4(color * brightness, (.81 + .15 * max(rail, border)) * wall * fade);
      }`;
    return shader;
  }

  return { material };
})();
