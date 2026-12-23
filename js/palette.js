const OrbitPalette = (() => {
  'use strict';
  const { mix } = OrbitCore;
  const road = [[.97,.35,.47], [1,.46,.48], [.75,.38,1]];
  const tube = [[.12,.72,.78], [.20,.42,.87], [.20,.79,.66], [.30,.66,.90]];

  const shader = `
    uniform vec3 pathColor;
    uniform vec3 architectureColor;
    uniform float pathCycle;
    uniform float tubeCycle;
    uniform float jumpTrack;
    varying float trackVisibility;
    vec3 tintArchitecture(vec3 color) {
      float light = dot(color, vec3(.2126, .7152, .0722));
      return mix(color, .18 * color + architectureColor * light * 1.55, tubeCycle);
    }
  `;

  function uniforms() {
    return {
      pathColor: { value: new THREE.Vector3(.96,.45,.57) },
      architectureColor: { value: new THREE.Vector3(.12,.72,.78) },
      pathCycle: { value: 0 }, tubeCycle: { value: 0 }, jumpTrack: { value: 0 }
    };
  }

  function cycle(colors, phase, out) {
    const wrapped = (phase % colors.length + colors.length) % colors.length;
    const index = Math.floor(wrapped);
    const t = wrapped - index;
    const weight = t * t * (3 - 2 * t);
    const a = colors[index], b = colors[(index + 1) % colors.length];
    out.set(mix(a[0],b[0],weight),mix(a[1],b[1],weight),mix(a[2],b[2],weight));
  }

  function update(material, route, time, motion) {
    const u = material.uniforms;
    const settings = route.settings;
    u.pathCycle.value = settings.shimmerPath ? 1 : 0;
    u.tubeCycle.value = settings.shimmerTube ? 1 : 0;
    u.jumpTrack.value = route.jump ? 1 : 0;
    if (settings.shimmerPath) cycle(road, time * (.36 + .64 * motion) / 19, u.pathColor.value);
    else if (route.neonAt) u.pathColor.value.set(1, .28, .58);
    else if (route.astra) u.pathColor.value.set(1,.33,.51);
    else u.pathColor.value.set(.96,.45,.57);
    if (settings.shimmerTube) cycle(tube, time * (.36 + .64 * motion) / 24, u.architectureColor.value);
  }

  return { uniforms, shader, update };
})();
