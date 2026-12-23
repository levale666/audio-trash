const OrbitFlight = (() => {
  'use strict';

  const { mix, damp } = OrbitCore;
  const { newPose } = OrbitRoute;
  const { CHUNK, buildChunk, tubeMaterial, makeFractalMaterial } = OrbitTunnel;
  const WORLD_UP = new THREE.Vector3(0, 1, 0);
  const TINTS = {
    echo: [.92, .98, 1.13],
    reverb: [1.13, 1.05, .91]
  };

  function createView(container) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    container.append(renderer.domElement);

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(66, 1, .14, 1250);
    const ship = OrbitDrone.makeShip();
    const comet = OrbitComet.create(ship.group);
    const smoke = OrbitDrone.makeSmoke();
    const sky = OrbitSpace.makeSky();
    const visualizer = OrbitVisualizer.create(renderer);
    const notes = OrbitNotes.create();
    const trip = OrbitTrip.create(renderer);
    const light = new THREE.DirectionalLight(0xc9fbff, 2.25);
    light.position.set(3, 8, 5);
    scene.add(visualizer.mesh, sky.group, ship.group, smoke.mesh, notes.group,
      new THREE.HemisphereLight(0x94d7ef, 0x1d2f44, 2.3), light);

    const chunks = new Map();
    const shipPose = newPose();
    const eyePose = newPose();
    const leadPose = newPose();
    const target = new THREE.Vector3();
    const radial = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const back = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const shipHeading = new THREE.Quaternion();
    const cameraHeading = new THREE.Quaternion();
    const eventFrame = {};
    let route;
    let fractalMaterial;
    let astraMaterial;
    let neonMaterial;
    let astraV2Material;
    const astraFrame = {};
    const neonFrame = {};
    let rideMaterial = tubeMaterial;
    let patternAt = null;
    let width;
    let height;
    let initialized = false;
    let lensShift = 0;
    let currentFov = 66;
    let banking = 0;
    let cameraAngle = 0;
    let softBeat = 0;
    let softEnergy = 0;

    function discardChunk(number, chunk) {
      scene.remove(chunk);
      chunk.geometry.dispose();
      chunks.delete(number);
    }

    function setRoute(next) {
      if (route !== next) {
        for (const [number, chunk] of chunks) discardChunk(number, chunk);
        route = next;
        patternAt = next.flyS ? OrbitFractals.sequence(next) : null;
      }
      rideMaterial = next.astraV2 ? (astraV2Material ??= OrbitAstraV2Visual.material())
        : next.neonAt ? (neonMaterial ??= OrbitNeonVisual.material())
        : next.astra ? (astraMaterial ??= OrbitAstraVisual.material())
        : next.flyS ? (fractalMaterial ??= makeFractalMaterial()) : tubeMaterial;
      rideMaterial.uniforms.patternScale.value = next.custom?.patternScale ?? 1;
      rideMaterial.uniforms.brightness.value = next.custom?.patternBrightness ?? 1;
      initialized = false;
      smoke.reset();
      comet.reset();
      visualizer.reset();
      notes.setRoute(next);
      trip.reset();
    }

    function updateChunks(distance) {
      const first = Math.floor((distance - 29) / CHUNK);
      const last = Math.floor((distance + 336) / CHUNK);
      for (const [number, chunk] of chunks) {
        if (number < first || number > last) discardChunk(number, chunk);
      }
      for (let number = first; number <= last; number++) {
        if (chunks.has(number)) continue;
        const chunk = buildChunk(route, number, rideMaterial, patternAt);
        chunks.set(number, chunk);
        scene.add(chunk);
      }
    }

    function shadeFractals(effect, motion) {
      const tint = TINTS[effect?.type];
      const light = rideMaterial.uniforms.wallTint.value;
      if (tint) {
        const amount = effect.amount * motion;
        light.set(mix(1, tint[0], amount), mix(1, tint[1], amount), mix(1, tint[2], amount));
      } else light.set(1, 1, 1);
    }

    function resize() {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      const ratio = Math.min(devicePixelRatio || 1, 1.65, Math.sqrt(3000000 / (width * height)));
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      sky.resize(ratio);
      smoke.resize(height * ratio);
      visualizer.resize(width, height);
    }

    function render(frame) {
      const { distance, dt, time, angle, turnVelocity, energy, beat } = frame;
      updateChunks(distance);
      const player = route.pose(distance, shipPose);
      const follow = rate => initialized ? damp(rate, dt) : 1;
      softBeat = mix(softBeat, beat, follow(4.5));
      softEnergy = mix(softEnergy, energy, follow(5.8));
      banking = mix(banking, .043 * turnVelocity, follow(7.5));
      radial.copy(player.right).multiplyScalar(Math.sin(angle)).addScaledVector(player.up, -Math.cos(angle));
      ship.group.position.copy(player.center).addScaledVector(radial, player.radius - 2.04);
      if (frame.jump) OrbitJump.place(frame.jump,player,ship.group.position);
      const bank = angle + banking;
      right.copy(player.right).multiplyScalar(Math.cos(bank)).addScaledVector(player.up, Math.sin(bank));
      up.copy(player.up).multiplyScalar(Math.cos(bank)).addScaledVector(player.right, -Math.sin(bank));
      back.copy(player.forward).negate();
      shipHeading.setFromRotationMatrix(basis.makeBasis(right, up, back));
      ship.group.quaternion.slerp(shipHeading, follow(17));
      for (const jet of ship.jets) jet.scale.z = .72 + softEnergy * .41 + softBeat * .25;
      ship.trail.uniforms.gain.value = .66 + .32 * softEnergy + .32 * softBeat;

      const astra = route.astra ? route.astraAt(time, astraFrame) : null;
      const neon = route.neon ? route.neonAt(time, neonFrame) : null;
      const timed = astra || neon;
      route.pose(distance - (route.preview ? 14.6 : 13.6), eyePose);
      route.pose(distance + (timed ? 14 + 9 * timed.pace : route.preview ? 21 : 16), leadPose);
      const motion = reducedMotion.matches ? .18 : 1;
      OrbitPalette.update(rideMaterial,route,time,motion);
      const cameraMotion = motion * (route.custom?.cameraMotion ?? 1);
      rideMaterial.uniforms.pulse.value = motion * (route.flyS ? softBeat : beat) * (route.custom?.pulseGain ?? 1);
      if (route.flyS) shadeFractals(frame.effect, motion);
      if (astra || route.neonAt) {
        rideMaterial.uniforms.playhead.value = time;
        rideMaterial.uniforms.motion.value = motion;
      }
      // The camera follows at a fixed distance even through the fastest sections.
      // In v2 the ship rides each drum crest. Keep the chase camera on the
      // underlying tube to avoid echoing the same impulse 13.6 units later.
      if (route.astraV2) {
        eyePose.radius = 10.65 - 1.46 * neon.pace;
        rideMaterial.uniforms.flow.value = neon.pace;
      }
      cameraAngle = mix(cameraAngle, angle, follow(10));
      const impulse = route.director?.sample(time, eventFrame)?.camera;
      let lift = cameraMotion * (.20 * softBeat + .21 * softEnergy * Math.sin(distance * .035));
      if (timed) lift = 0;
      if (impulse) lift += cameraMotion * .36 * impulse;
      const sway = timed ? 0 : cameraMotion * .12 * softBeat * Math.sin(distance * .029);
      camera.position.copy(eyePose.center).addScaledVector(eyePose.right, .44 * Math.sin(cameraAngle) * (eyePose.radius - 2) + sway)
        .addScaledVector(eyePose.up, -.44 * Math.cos(cameraAngle) * (eyePose.radius - 2) + .66 + lift);
      target.copy(leadPose.center).addScaledVector(radial, route.preview ? 1.4 : route.astraV2 ? 2.95 : 1.9);
      camera.up.copy(WORLD_UP).lerp(eyePose.up, Math.min(1, (astra ? .44 : neon ? .20 : .24) * cameraMotion)).normalize();
      cameraHeading.setFromRotationMatrix(basis.lookAt(camera.position, target, camera.up));
      camera.quaternion.slerp(cameraHeading, follow(route.astraV2 ? 11 : route.custom?.cameraFollow ?? 15));
      const desiredShift = route.preview ? width * (width < 680 ? .085 : .195) : 0;
      let desiredFov = route.preview ? 65 : 65 + motion * (softEnergy * 3.6 + softBeat * .9);
      if (astra) desiredFov = 63 + motion * 8 * (astra.speed - 23) / 90;
      else if (route.astraV2) {
        desiredFov = 64 + motion * 10 * neon.pace;
        // Preserve enough horizontal field for a full orbit on portrait screens.
        const scale = Math.max(1, .89 * height / width);
        desiredFov = Math.atan(Math.tan(desiredFov * Math.PI / 360) * scale) * 360 / Math.PI;
      }
      else if (neon) desiredFov = 66 + motion * 7 * (neon.speed - 23) / 90;
      if (impulse) desiredFov += motion * 5.2 * impulse;
      if (route.custom) {
        const c = route.custom;
        const frame = Math.min(route.speeds.length - 1, Math.max(0, Math.round(time * route.features.fps)));
        const pace = Math.max(0, Math.min(1, (route.speeds[frame] - c.minSpeed) / Math.max(1, c.maxSpeed - c.minSpeed)));
        const base = astra ? 63 : 65;
        desiredFov = c.fov + (desiredFov - base) * c.cameraMotion + motion * (c.speedFov - (astra ? 8 : 0)) * pace;
      }
      lensShift = mix(lensShift, desiredShift, follow(5));
      currentFov = mix(currentFov, desiredFov, follow(5));
      camera.fov = currentFov;
      camera.setViewOffset(width, height, -lensShift, 0, width, height);
      initialized = true;

      const speedFrame = Math.max(0,Math.min(route.speeds.length-1,Math.round(time*route.features.fps)));
      const speed = route.speeds[speedFrame];
      const heat = comet.update(speed,time,!route.preview && route.settings.comet,frame.onPath,motion);
      smoke.update(ship.group, time, softEnergy, softBeat, motion,heat);
      sky.update(camera, frame, motion, softBeat);
      const aperture = Math.max(route.apertureAt(distance - 13.6), .94 * route.apertureAt(distance), .68 * route.apertureAt(distance + 16));
      visualizer.update(frame, aperture, motion, route.custom?.visualizerGain ?? 1);
      notes.update(frame, motion);
      trip.render(scene, camera, frame, route.preview ? 0 : route.settings.tripLevel, motion);
    }

    function restore() {
      for (const [number, chunk] of chunks) discardChunk(number, chunk);
      initialized = false;
      smoke.reset();
      comet.reset();
      visualizer.reset();
      trip.reset();
    }
    resize();
    return { canvas: renderer.domElement, setRoute, resize, render, restore };
  }

  return { createView };
})();
