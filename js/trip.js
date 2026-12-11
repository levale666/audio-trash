const OrbitTrip = (() => {
  'use strict';

  const { clamp, damp, mix } = OrbitCore;
  const strengths = [0, .29, .58, 1];

  function create(renderer) {
    const screen = new THREE.Scene();
    const screenCamera = new THREE.Camera();
    const size = new THREE.Vector2();
    const material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
      uniforms: {
        picture: { value: null }, aspect: { value: 1 }, time: { value: 0 }, strength: { value: 0 },
        pulse: { value: 0 }, bass: { value: 0 }, mids: { value: 0 }
      },
      vertexShader: `
        varying vec2 pixel;
        void main() {
          pixel = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D picture;
        uniform float aspect;
        uniform float time;
        uniform float strength;
        uniform float pulse;
        uniform float bass;
        uniform float mids;
        varying vec2 pixel;

        vec4 frameAt(vec2 point) {
          vec2 reflected = 1.0 - abs(mod(point, 2.0) - 1.0);
          return texture2D(picture, reflected);
        }

        void main() {
          vec2 scale = vec2(aspect, 1.0);
          vec2 p = (pixel - .5) * scale;
          float radius = length(p);
          float t = time;
          float surge = .24 + .40 * bass + .36 * pulse;
          float bend = strength * (.10 * sin(t * .67) + .44 * surge * sin(radius * 4.5 - t * 1.8));
          float c = cos(bend), s = sin(bend);
          vec2 warped = mat2(c, s, -s, c) * p;
          vec2 wave = vec2(sin(p.y * 11.0 - t * 2.1 + 1.5 * cos(p.x * 4.0 + t)),
            sin(p.x * 8.0 + p.y * 6.0 + t * 1.6));
          warped += strength * (.025 + .13 * surge) * wave;
          warped *= 1.0 + strength * (.10 + .23 * pulse) * sin(radius * 6.3 - t * 2.4);

          float fold = pow(.5 + .5 * sin(p.y * 15.0 - t * 1.8 + sin(p.x * 3.5)), 5.0);
          warped.x += strength * strength * fold * (.09 + .29 * surge) * sin(t * 2.2 + p.x * 3.4);
          warped.y += strength * strength * (.022 + .08 * mids) * sin(p.x * 16.0 - t * 2.7) * sin(p.y * 9.0 + t);

          vec2 point = warped / scale + .5;
          vec2 spread = (vec2(.9, .28) + wave * .46) * strength * (.003 + .017 * surge);
          vec4 center = frameAt(point);
          vec4 red = frameAt(point + spread);
          vec4 blue = frameAt(point - spread);
          vec3 color = vec3(red.r, center.g, blue.b);
          float alpha = max(center.a, .90 * max(red.a, blue.a));
          vec2 echoOffset = strength * strength * (.023 + .065 * pulse) * vec2(sin(t * 1.3), cos(t * .9));
          vec4 echo = frameAt(point + echoOffset);
          float ghost = strength * strength * (.06 + .20 * pulse);
          color = mix(color, echo.gbr, ghost);
          gl_FragColor = vec4(color, mix(alpha, echo.a, ghost));
        }
      `
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    plane.frustumCulled = false;
    screen.add(plane);
    let target;

    function reset() {
      target?.dispose();
      target = null;
      material.uniforms.picture.value = null;
      material.uniforms.pulse.value = material.uniforms.bass.value = material.uniforms.mids.value = 0;
    }

    function render(scene, camera, frame, level, motion) {
      if (!level) { renderer.render(scene, camera); return; }
      renderer.getDrawingBufferSize(size);
      if (!target) target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 2 });
      else target.setSize(size.x, size.y);
      const uniforms = material.uniforms;
      const { time, dt, sound, energy, beat, drive } = frame;
      uniforms.picture.value = target.texture;
      uniforms.aspect.value = size.x / size.y;
      uniforms.time.value = time;
      uniforms.strength.value = strengths[level] * mix(.35, 1, motion);
      uniforms.pulse.value = mix(uniforms.pulse.value, clamp(beat, 0, 1), damp(11, dt));
      uniforms.bass.value = mix(uniforms.bass.value, sound?.bands[0] ?? energy, damp(7, dt));
      uniforms.mids.value = mix(uniforms.mids.value, sound?.bands[1] ?? drive, damp(6, dt));
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(screen, screenCamera);
    }

    return { reset, render };
  }

  return { create };
})();
