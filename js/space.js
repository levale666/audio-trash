const OrbitSpace = (() => {
  'use strict';

  const { TAU, randomStream } = OrbitCore;

  function makeStars() {
    const random = randomStream(16941821);
    const positions = [];
    const brightness = [];
    const colors = [];
    for (let i = 0; i < 6500; i++) {
      const theta = random() * TAU;
      const inBelt = i >= 4000;
      const y = inBelt ? (random() + random() - 1) * .29 + .29 * Math.sin(theta + .8) : random() * 2 - 1;
      const radial = Math.sqrt(1 - y * y);
      const radius = 770 + random() * 300;
      positions.push(Math.cos(theta) * radial * radius, y * radius, Math.sin(theta) * radial * radius);
      brightness.push(random() ** (inBelt ? 5 : 3));
      const tint = random();
      const lavender = inBelt && tint < .46;
      const warm = tint > .88;
      colors.push(warm ? .99 : lavender ? .79 : .58, warm ? .78 : lavender ? .66 : .86, warm ? .69 : .98);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('brightness', new THREE.Float32BufferAttribute(brightness, 1));
    geometry.setAttribute('tint', new THREE.Float32BufferAttribute(colors, 3));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { pixels: { value: 1 }, time: { value: 0 }, glow: { value: .7 } },
      vertexShader: `
        attribute vec3 tint;
        attribute float brightness;
        uniform float pixels;
        uniform float time;
        uniform float glow;
        varying vec3 starColor;
        varying float power;
        void main() {
          float twinkle = .82 + .18 * sin(time * (1.4 + brightness * .8) + position.x * .062);
          power = (.36 + .64 * brightness) * twinkle * glow;
          starColor = tint;
          gl_PointSize = (1.35 + 4.6 * brightness) * pixels;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 starColor;
        varying float power;
        void main() {
          float d = length(gl_PointCoord - .5) * 2.0;
          float a = exp(-d * d * 8.0) * (1.0 - smoothstep(.75, 1.0, d));
          gl_FragColor = vec4(starColor, a * power);
        }`
    });
    const stars = new THREE.Points(geometry, material);
    stars.renderOrder = -5;
    stars.frustumCulled = false;
    return stars;
  }

  function makeConstellations() {
    const random = randomStream(448991);
    const segments = [];
    const marks = [];
    const axis = new THREE.Vector3(0, 1, 0);
    const center = new THREE.Vector3();
    const across = new THREE.Vector3();
    const up = new THREE.Vector3();
    const shape = [[-.16, -.07], [-.087, .036], [.007, -.009], [.075, .092], [.14, .028]];
    for (let i = 0; i < 31; i++) {
      const y = random() * 1.92 - .96;
      const spin = random() * TAU;
      const radial = Math.sqrt(1 - y * y);
      center.set(Math.cos(spin) * radial, y, Math.sin(spin) * radial);
      across.crossVectors(center, axis).normalize().applyAxisAngle(center, random() * TAU);
      up.crossVectors(across, center).normalize();
      const scale = .60 + .55 * random();
      const nodes = shape.map(([x, y]) => center.clone().addScaledVector(across, x * scale)
        .addScaledVector(up, (y + (random() - .5) * .04) * scale).normalize().multiplyScalar(865));
      for (const node of nodes) marks.push(node.x, node.y, node.z);
      for (let j = 1; j < nodes.length; j++) {
        const from = nodes[j - 1];
        const to = nodes[j];
        segments.push(from.x, from.y, from.z, to.x, to.y, to.z);
      }
    }
    const segmentGeometry = new THREE.BufferGeometry();
    segmentGeometry.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3));
    const lines = new THREE.LineSegments(segmentGeometry, new THREE.LineBasicMaterial({
      color: 0x9bafe3, transparent: true, depthWrite: false, opacity: .18, blending: THREE.AdditiveBlending
    }));
    const markGeometry = new THREE.BufferGeometry();
    markGeometry.setAttribute('position', new THREE.Float32BufferAttribute(marks, 3));
    const nodes = new THREE.Points(markGeometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { pixels: { value: 1 }, glow: { value: .45 } },
      vertexShader: `
        uniform float pixels;
        void main() {
          gl_PointSize = 4.1 * pixels;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float glow;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          gl_FragColor = vec4(.76, .80, 1.0, glow * exp(-dot(p, p) * 5.4));
        }`
    }));
    lines.renderOrder = nodes.renderOrder = -4;
    return { lines, nodes };
  }

  function makeSky() {
    const group = new THREE.Group();
    const stars = makeStars();
    const constellations = makeConstellations();
    group.add(stars, constellations.lines, constellations.nodes);
    return {
      group,
      resize(pixels) {
        stars.material.uniforms.pixels.value = pixels;
        constellations.nodes.material.uniforms.pixels.value = pixels;
      },
      update(camera, frame, motion, softBeat) {
        group.position.copy(camera.position);
        stars.material.uniforms.time.value = frame.time * motion;
        stars.material.uniforms.glow.value = .60 + .30 * frame.drive + .16 * softBeat * motion;
        constellations.lines.material.opacity = .14 + .19 * frame.drive;
        constellations.nodes.material.uniforms.glow.value = .33 + .27 * frame.drive;
      }
    };
  }

  return { makeSky };
})();
