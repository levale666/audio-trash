const OrbitNotes = (() => {
  'use strict';

  const { TAU, clamp, frameValue, mix } = OrbitCore;
  const { newPose } = OrbitRoute;
  const AHEAD = 1.85;

  function planNotes(route) {
    const { fps, accents, tempo } = route.features;
    const notes = [];
    const ribbon = {};
    const sample = (values, time) => frameValue(values, clamp(time * fps, 0, values.length - 1));
    const centerAt = time => route.ribbonAt(route.distanceAt(time), ribbon).center;
    let previous = -1;
    for (let anchor = .28; anchor < route.duration - .06;) {
      const interval = clamp(60 / sample(tempo, anchor), .40, .68);
      let time = anchor;
      let best = sample(accents, anchor);
      // Keep the cue near its slot while letting nearby attacks pin it to the music.
      for (let at = Math.max(.06, anchor - .14); at <= Math.min(route.duration - .06, anchor + .14); at += 1 / fps) {
        const score = sample(accents, at) - 1.5 * Math.abs(at - anchor);
        if (score > best) { time = at; best = score; }
      }
      anchor += interval;
      if (time - previous < .27) continue;
      if (route.jump?.overlaps(time-.45,time+.45)) continue;
      const from = Math.max(0, time - .16);
      const to = Math.min(route.duration, time + .18);
      const rate = (centerAt(to) - centerAt(from)) / (to - from);
      if (Math.abs(rate) < .035) continue;
      const distance = route.distanceAt(time);
      const { center, halfWidth } = route.ribbonAt(distance, ribbon);
      const side = Math.sign(rate);
      notes.push({
        time, distance, side,
        angle: (center + side * Math.min(.075, halfWidth * .64)) * TAU,
        intensity: clamp((Math.abs(rate) - .035) / .33, 0, 1)
      });
      previous = time;
    }
    return notes;
  }

  function makeTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    const ctx = canvas.getContext('2d');
    const note = new Path2D('M96 24h9v9c4 13 24 17 30 32 7 16-2 29-14 35 8-11 9-22 3-29-5-6-14-8-19-11v55c0 16-19 29-38 29-15 0-25-8-21-18 4-12 21-20 36-18 6 0 11 2 14 5z');
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#fff9';
    ctx.shadowBlur = 18;
    ctx.fill(note);
    ctx.shadowBlur = 0;
    ctx.fill(note);
    return new THREE.CanvasTexture(canvas);
  }

  function create() {
    const group = new THREE.Group();
    const pose = newPose();
    const gentle = new THREE.Color(0x6bffa0);
    const brisk = new THREE.Color(0xffdf71);
    const sharp = new THREE.Color(0xff456b);
    const markers = [];
    let route;
    let notes = [];
    let first = 0;

    function setRoute(next) {
      route = next;
      notes = !next.preview && next.settings.turnHints ? planNotes(next) : [];
      first = 0;
      group.visible = notes.length > 0;
      if (!group.visible || markers.length) return;
      const texture = makeTexture();
      for (let i = 0; i < 6; i++) {
        const material = new THREE.SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false });
        const marker = new THREE.Sprite(material);
        marker.renderOrder = 2;
        marker.visible = false;
        markers.push(marker);
        group.add(marker);
      }
    }

    function update({ distance, time, beat }, motion) {
      if (!group.visible) return;
      while (first < notes.length && notes[first].distance <= distance) first++;
      const pulse = clamp(beat, 0, 1);
      for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const note = notes[first + i];
        const lead = note ? note.time - time : Infinity;
        marker.visible = lead > 0 && lead < AHEAD;
        if (!marker.visible) continue;
        route.pose(note.distance, pose);
        const tremble = Math.sin(time * 13 + note.distance * .14);
        const angle = note.angle + .015 * motion * tremble;
        const radius = pose.radius - .40;
        marker.position.copy(pose.center).addScaledVector(pose.right, Math.sin(angle) * radius)
          .addScaledVector(pose.up, -Math.cos(angle) * radius);
        const fade = clamp((AHEAD - lead) / .30, 0, 1) * clamp(lead / .15, 0, 1);
        const size = mix(5.35, 5.75, pulse * motion);
        marker.scale.set(size, size, 1);
        marker.material.rotation = -.20 * note.side + .055 * motion * tremble;
        marker.material.color.copy(gentle).lerp(brisk, Math.min(1, note.intensity * 2))
          .lerp(sharp, Math.max(0, note.intensity * 2 - 1));
        marker.material.opacity = fade * (.67 + .32 * pulse * motion);
      }
    }

    return { group, setRoute, update };
  }

  return { create };
})();
