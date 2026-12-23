const OrbitTunnel = (() => {
  'use strict';

  const { TAU, mix, surfaceGeometry } = OrbitCore;

  const { RING, newPose, openingProgress } = OrbitRoute;

  const SIDES = 64;
  const RINGS_PER_CHUNK = 44;
  const CHUNK = RING * RINGS_PER_CHUNK;
  const OPEN_RIDE_COVERAGE = .21;

  const tubeMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false,
    uniforms: { pulse: { value: 0 }, patternScale: { value: 1 }, brightness: { value: 1 }, ...OrbitPalette.uniforms() },
    vertexShader: `
      attribute float heat;
      attribute vec3 ribbon;
      attribute float roadVisibility;
      varying float trackVisibility;
      varying vec2 panel;
      varying vec3 track;
      varying float intensity;
      varying float distanceToEye;
      #ifdef FLY_S
        attribute float mandala;
        varying float ornament;
      #endif
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        panel = uv;
        trackVisibility = roadVisibility;
        track = ribbon;
        intensity = heat;
        distanceToEye = -view.z;
        #ifdef FLY_S
          ornament = mandala;
        #endif
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform float pulse;
      uniform float patternScale;
      uniform float brightness;
      ${OrbitPalette.shader}
      varying vec2 panel;
      varying vec3 track;
      varying float intensity;
      varying float distanceToEye;
      float stripe(float x, float width) {
        float d = abs(fract(x + .5) - .5);
        float pixel = fwidth(x);
        return (1.0 - smoothstep(width, width + pixel, d)) * (1.0 - smoothstep(.20, .53, pixel));
      }
      #ifdef FLY_S
        uniform sampler2D spiralTexture;
        uniform sampler2D mandalaTexture;
        uniform vec3 wallTint;
        varying float ornament;

        vec3 wallPattern() {
          vec2 tile = vec2(panel.x * 2.0 + panel.y * .0016, panel.y / 39.0) / patternScale;
          vec3 spiral = texture2D(spiralTexture, tile).rgb;
          float spoke = panel.x * 6.2831853 + panel.y * .0028;
          float layer = .5 - .5 * cos(panel.y * .14960 / patternScale);
          float radius = mix(.065, .972, layer);
          vec2 radial = .5 + .49 * radius * vec2(cos(spoke), sin(spoke));
          vec3 mandala = texture2D(mandalaTexture, radial).rgb;
          return mix(spiral, mandala, ornament);
        }
      #endif
      void main() {
        float offset = panel.x - track.x;
        float angle = abs(fract(offset + .5) - .5);
        float aa = clamp(fwidth(offset), .0014, .025);
        float cut = angle - track.z;
        float wallAlpha = mix(1.0 - smoothstep(-aa * .5, aa * .65, cut), 1.0, step(.4999, track.z));
        float bay = panel.y / (15.0 * patternScale);
        float column = panel.x * 32.0 / patternScale;
        float sideLight = .50 + .5 * cos(panel.x * 12.566 - .7);
        float rib = stripe(bay, .048);
        float lip = stripe(bay - .064, .012);
        float rail = stripe(column, .055);
        float mainRail = stripe(panel.x * 8.0, .032);
        float fascia = stripe(bay - .12, .023) * step(.62, fract(column));
        float panelFace = smoothstep(.1, .85, fract(bay + .08)) * (.7 + .3 * sideLight);
        float recess = stripe(bay, .135);
        vec3 color = mix(vec3(.012, .033, .050), vec3(.024, .115, .132), panelFace);
        color += vec3(.025, .093, .102) * recess;
        color += vec3(.050, .25, .28) * rail * (.44 + sideLight * .5);
        color += vec3(.068, .43, .43) * mainRail * (.4 + intensity * .25 + pulse * .17);
        color += vec3(.075, .37, .39) * rib * (.77 + intensity * .22 + pulse * .3);
        color += vec3(.18, .61, .60) * lip * (.56 + pulse * .22);
        color += mix(vec3(.14, .55, .58), vec3(.88, .35, .16), step(.93, fract(panel.x * 4.0 + .06))) * fascia;

        #ifdef FLY_S
          float glow = .60 + .12 * intensity + .073 * pulse;
          color = .17 * color + vec3(.010, .014, .023) + wallPattern() * wallTint * glow;
        #endif

        color = tintArchitecture(color);
        float road = mix(1.0, trackVisibility, jumpTrack);
        float laneEdge = angle - track.y;
        float lane = (1.0 - smoothstep(-max(aa, .010), aa * .65, laneEdge)) * road;
        float halo = exp(-abs(laneEdge + .002) * 70.0) * road;
        float lining = (1.0 - smoothstep(.001, .004 + aa, abs(laneEdge + .002))) * road;
        float guide = (1.0 - smoothstep(.0015, .006 + aa, angle)) * smoothstep(.48, .61, fract(bay));
        vec3 rose = pathColor;
        vec3 wash = vec3(.15, .064, .106) * (.63 + panelFace * .25 + pulse * .14);
        wash = mix(wash, pathColor * (.15 + panelFace * .05 + pulse * .025), pathCycle);
        #ifdef FLY_S
          color *= 1.0 - .56 * lane;
          wash += vec3(.085, .023, .048) * (.80 + .20 * pulse);
        #endif
        vec3 laneTint = mix(vec3(.88, .56, .74), vec3(.30) + pathColor * .58, pathCycle);
        color = mix(color, color * laneTint + wash, lane * .78);
        color += rose * (halo * .19 + lining * .43 + guide * lane * .30 + lip * lane * .15);

        float cutRim = (1.0 - smoothstep(.004, .011 + aa, abs(cut))) * (1.0 - smoothstep(.45, .499, track.z));
        color += vec3(.23, .65, .69) * cutRim;
        float fade = 1.0 - smoothstep(150.0, 310.0, distanceToEye);
        float opacity = clamp(.66 + recess * .12 + rail * .06 + rib * .13 + lane * .07 + cutRim * .20, 0.0, 1.0) * fade * wallAlpha;
        if (wallAlpha <= .005) discard;
        gl_FragColor = vec4(color * brightness, opacity);
      }`
  });

  function makeFractalMaterial() {
    const material = tubeMaterial.clone();
    material.defines = { ...material.defines, FLY_S: 1 };
    material.uniforms.spiralTexture = { value: OrbitFractals.spiralTexture() };
    material.uniforms.mandalaTexture = { value: OrbitFractals.mandalaTexture() };
    material.uniforms.wallTint = { value: new THREE.Vector3(1, 1, 1) };
    return material;
  }

  const meshPose = newPose();
  const meshRibbon = { center: 0, halfWidth: 0 };

  function putOnRing(positions, pose, angle, radius) {
    const x = Math.sin(angle) * radius;
    const y = -Math.cos(angle) * radius;
    positions.push(
      pose.center.x + pose.right.x * x + pose.up.x * y,
      pose.center.y + pose.right.y * x + pose.up.y * y,
      pose.center.z + pose.right.z * x + pose.up.z * y
    );
  }

  function wallHalfWidth(distance, openings, bandHalfWidth, openRide, coverage = OPEN_RIDE_COVERAGE) {
    // Keep a rim of wall on both sides even when the ribbon is at its widest.
    const rim = bandHalfWidth + .016;
    if (openRide) return Math.max(.5 * coverage, rim);
    const opening = openings.find(section => distance > section.start && distance < section.end);
    if (!opening) return .5;
    const openAmount = openingProgress(opening, distance);
    const remaining = Math.max(.5 * opening.coverage, rim);
    return mix(.5, remaining, openAmount);
  }

  function buildChunk(route, number, material = tubeMaterial, patternAt = null) {
    const positions = [];
    const uv = [];
    const heat = [];
    const ribbon = [];
    const visibility = [];
    const ornaments = patternAt ? [] : null;
    const indices = [];
    const start = number * CHUNK;
    const end = start + CHUNK;
    const openings = route.openRide ? [] : route.openings.filter(section => section.start < end && section.end > start);
    for (let j = 0; j <= RINGS_PER_CHUNK; j++) {
      const d = start + j * RING;
      const pose = route.pose(d, meshPose);
      const { center, halfWidth } = route.ribbonAt(d, meshRibbon);
      const wall = wallHalfWidth(d, openings, halfWidth, route.openRide, route.custom ? route.custom.openCoverage / 100 : OPEN_RIDE_COVERAGE);
      const ornament = patternAt?.(d);
      const road = route.jump?.visibilityAt(d) ?? 1;
      for (let i = 0; i <= SIDES; i++) {
        const fraction = i / SIDES;
        putOnRing(positions, pose, fraction * TAU, pose.radius);
        uv.push(fraction, d);
        heat.push(pose.heat);
        ribbon.push(center, halfWidth, wall);
        visibility.push(road);
        if (ornaments) ornaments.push(ornament);
      }
      if (j === RINGS_PER_CHUNK) continue;
      for (let i = 0; i < SIDES; i++) {
        const a = j * (SIDES + 1) + i;
        const b = a + SIDES + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geometry = surfaceGeometry(positions, uv, indices);
    geometry.setAttribute('heat', new THREE.Float32BufferAttribute(heat, 1));
    geometry.setAttribute('ribbon', new THREE.Float32BufferAttribute(ribbon, 3));
    geometry.setAttribute('roadVisibility', new THREE.Float32BufferAttribute(visibility, 1));
    if (ornaments) geometry.setAttribute('mandala', new THREE.Float32BufferAttribute(ornaments, 1));
    if (route.astra) OrbitAstraVisual.decorate(geometry, route, start, RINGS_PER_CHUNK, RING, SIDES);
    if (route.neonAt) OrbitNeonVisual.decorate(geometry, route, start, RINGS_PER_CHUNK, RING, SIDES);
    const tube = new THREE.Mesh(geometry, material);
    tube.renderOrder = 1;
    return tube;
  }

  return { CHUNK, buildChunk, tubeMaterial, makeFractalMaterial };
})();
