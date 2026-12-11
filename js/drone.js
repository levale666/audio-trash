const OrbitDrone = (() => {
  'use strict';

  const { randomStream, surfaceGeometry } = OrbitCore;

  function makeShip() {
    const group = new THREE.Group();
    const alloy = new THREE.MeshStandardMaterial({ color: 0x8bb7c1, metalness: .45, roughness: .33, flatShading: true, side: THREE.DoubleSide });
    const armor = new THREE.MeshStandardMaterial({ color: 0x243f4e, metalness: .37, roughness: .37, flatShading: true, side: THREE.DoubleSide });
    const glass = new THREE.MeshStandardMaterial({ color: 0x2a8e91, emissive: 0x086069, emissiveIntensity: .7, roughness: .22, side: THREE.DoubleSide });
    const light = new THREE.MeshBasicMaterial({ color: 0xa0ffeb, side: THREE.DoubleSide });
    const vertices = [
      [0, .06, -2.53], [-.43, .26, -.77], [.43, .26, -.77], [0, .61, -.44],
      [-.57, .07, 1.34], [.57, .07, 1.34], [0, .39, 1.13],
      [-1.92, -.15, 1.57], [1.92, -.15, 1.57], [-1.05, .04, .44], [1.05, .04, .44],
      [0, -.34, .81], [0, -.16, -1.54]
    ];
    function facets(points, triangles, material) {
      const geometry = new THREE.BufferGeometry();
      const positions = triangles.flatMap(index => points[index]);
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      group.add(new THREE.Mesh(geometry, material));
    }
    facets(vertices, [0, 1, 3, 0, 3, 2, 1, 4, 6, 1, 6, 3, 2, 3, 6, 2, 6, 5, 4, 5, 6, 1, 9, 7, 1, 7, 4, 2, 8, 10, 2, 5, 8], alloy);
    facets(vertices, [0, 12, 1, 0, 2, 12, 1, 12, 11, 2, 11, 12, 1, 11, 4, 2, 5, 11, 4, 11, 5, 7, 11, 4, 8, 5, 11], armor);
    facets([[0, .615, -.56], [-.30, .415, .11], [.30, .415, .11], [0, .515, .66]], [0, 1, 2, 1, 3, 2], glass);
    const jets = [];
    const trail = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { gain: { value: .7 } },
      vertexShader: `
        varying vec2 shape;
        void main() { shape = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec2 shape;
        uniform float gain;
        void main() {
          float profile = max(0.0, 1.0 - abs(shape.x * 2.0 - 1.0));
          float flame = pow(profile, 2.6) * pow(1.0 - shape.y, 2.8);
          gl_FragColor = vec4(mix(vec3(.07, .62, .70), vec3(.75, 1.0, .90), flame), flame * gain);
        }`
    });
    for (const side of [-1, 1]) {
      const x = side * .43;
      const engine = new THREE.Mesh(new THREE.BoxGeometry(.23, .13, .13), light);
      engine.position.set(x, .095, 1.36);
      group.add(engine);
      facets([[side * 1.13, -.06, .88], [side * 1.65, -.112, 1.42], [side * 1.53, -.085, 1.42]], [0, 1, 2], light);
      const flame = new THREE.Mesh(surfaceGeometry(
        [-.28, 0, 0, .28, 0, 0, -.09, 0, 4.7, .09, 0, 4.7],
        [0, 0, 1, 0, 0, 1, 1, 1], [0, 1, 2, 1, 3, 2]
      ), trail);
      flame.position.set(x, .10, 1.42);
      flame.renderOrder = 3;
      group.add(flame);
      jets.push(flame);
    }
    return { group, jets, trail };
  }

  function makeSmoke() {
    const count = 432;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const puffs = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    const origins = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    const drift = new THREE.BufferAttribute(velocities, 3).setUsage(THREE.DynamicDrawUsage);
    const info = new THREE.BufferAttribute(puffs, 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', origins);
    geometry.setAttribute('velocity', drift);
    geometry.setAttribute('puff', info);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, pixels: { value: 1 }, heat: { value: 0 } },
      vertexShader: `
        attribute vec3 velocity;
        attribute vec3 puff;
        uniform float time;
        uniform float pixels;
        uniform float heat;
        varying vec3 veil;
        void main() {
          float age = max(0.0, time - puff.x);
          float life = clamp(age / (.66 + heat * .40), 0.0, 1.0);
          vec4 view = modelViewMatrix * vec4(position + velocity * age, 1.0);
          veil = vec3(life, puff.y, puff.z);
          if (life >= 1.0 || view.z > -.45) {
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          } else {
            float size = .43 + (1.8 + puff.y * .75) * pow(life, .57);
            size = mix(size, (.25 + .65 * life), heat * step(.83,puff.y));
            size *= 1.0 + .30 * heat;
            gl_PointSize = clamp(pixels * projectionMatrix[1][1] * size / (-2.0 * view.z), 1.0, 78.0);
            gl_Position = projectionMatrix * view;
          }
        }`,
      fragmentShader: `
        varying vec3 veil;
        uniform float heat;
        void main() {
          vec2 uv = 2.0 * gl_PointCoord - 1.0;
          float age = veil.x;
          vec2 twist = vec2(sin(uv.y * 4.0 + veil.y * 17.0), cos(uv.x * 3.5 - veil.y * 19.0));
          float radius = length(uv + twist * (.12 + age * .10));
          float vapor = (1.0 - smoothstep(.05, .90, radius)) * (1.0 - smoothstep(.76, 1.0, length(uv)));
          vapor *= .84 + .16 * sin(uv.x * 9.0 - uv.y * 7.0 + veil.y * 25.0 + age * 6.0);
          float alpha = vapor * pow(1.0 - age, 1.4) * veil.z;
          vec3 tint = mix(vec3(.88, .28, .36), vec3(.52, .13, .25), age);
          vec3 fire = mix(vec3(1.0,.88,.53),vec3(1.0,.27,.08),clamp(age*1.5,0.0,1.0));
          tint = mix(tint,fire,heat);
          gl_FragColor = vec4(tint, alpha);
        }`
    });
    const mesh = new THREE.Points(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    const last = [new THREE.Vector3(), new THREE.Vector3()];
    const emitters = [new THREE.Vector3(), new THREE.Vector3()];
    const origin = new THREE.Vector3();
    const velocity = new THREE.Vector3();
    let random;
    let cursor;
    let previousTime;
    let nextPuff;
    let expandedUntil;

    function reset() {
      random = randomStream(411228);
      cursor = 0;
      previousTime = -1;
      nextPuff = 0;
      expandedUntil = -1;
      for (let i = 0; i < count; i++) puffs[i * 3] = -10;
      geometry.setDrawRange(0,156);
      info.needsUpdate = true;
    }

    function update(ship, time, energy, beat, motion, heat = 0) {
      material.uniforms.time.value = time;
      material.uniforms.heat.value = heat;
      const activeCount = heat > .006 ? count : 156;
      // Retire extra particles after their maximum lifetime, without cutting a live tail.
      if (activeCount === count) expandedUntil = time + 1.06;
      geometry.setDrawRange(0, time < expandedUntil ? count : 156);
      cursor %= activeCount;
      if (time === previousTime) return;
      for (let i = 0; i < emitters.length; i++) {
        emitters[i].set((2 * i - 1) * .53, .09, 1.58).applyQuaternion(ship.quaternion).add(ship.position);
      }
      if (previousTime >= 0) {
        nextPuff = Math.max(nextPuff, previousTime, time - .08);
        let changed = false;
        while (nextPuff <= time) {
          const phase = (nextPuff - previousTime) / (time - previousTime);
          for (let i = 0; i < emitters.length; i++) {
            const offset = cursor * 3;
            origin.copy(last[i]).lerp(emitters[i], phase);
            velocity.set((2 * i - 1) * (.65 + random() * 1.2), (random() - .4) * 1.5, 1.6 + random() * 3.4)
              .applyQuaternion(ship.quaternion);
            origin.toArray(positions, offset);
            velocity.toArray(velocities, offset);
            puffs.set([nextPuff, random(), (.20 + energy * .13 + beat * .09 + heat * .25) * motion], offset);
            cursor = (cursor + 1) % activeCount;
          }
          nextPuff += .0125 - heat * .0080;
          changed = true;
        }
        if (changed) origins.needsUpdate = drift.needsUpdate = info.needsUpdate = true;
      }
      for (let i = 0; i < emitters.length; i++) last[i].copy(emitters[i]);
      previousTime = time;
    }

    reset();
    return { mesh, reset, update, resize: pixels => { material.uniforms.pixels.value = pixels; } };
  }

  return { makeShip, makeSmoke };
})();
