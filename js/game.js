(() => {
  'use strict';

  const { TAU, clamp, mix, damp, wrapTurn, frameValue } = OrbitCore;

  const { Route, secondsInRibbon } = OrbitRoute;

  const { analyzeAudio, analysisInput, fingerprint, createMonitor } = OrbitMusic;
  const { POINTS_PER_SECOND } = OrbitRecords;

  const $ = id => document.getElementById(id);

  const STEER_RATE = 10.5;
  const { t } = OrbitI18n;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');


  const previewEnergy = Float32Array.from({ length: 2701 }, (_, i) => .46 + .16 * Math.sin(i / 111));
  const previewFeatures = { fps: 30, energy: previewEnergy, sub: previewEnergy, accents: previewEnergy, drive: previewEnergy };
  const makePreview = settings => new Route(previewFeatures, 90, 841632, true, settings);
  let settings = OrbitSettings.load();
  OrbitI18n.set(settings.language);
  let preview = makePreview(settings);

  const viewRibbon = { center: 0, halfWidth: 0 };
  const jumpFrame = {};
  const jumpSteering = {};
  let jumper;
  const keys = new Set();
  const touch = new Map();
  const leftKeys = ['KeyA', 'ArrowLeft'];
  const rightKeys = ['KeyD', 'ArrowRight'];

  let view;
  let graphicsLost = false;
  let preparing = false;
  let mouse;
  let route = preview;
  let lastDraw = 0;
  let idleTime = 0;
  let angle = 0;
  let turnVelocity = 0;

  let scoredSeconds = 0;
  let scoreTime = 0;
  let scoreAngle = 0;
  let displayedPoints = -1;
  let mode = 'idle';
  let audio;
  let monitor;
  let decoded;
  let song;
  let finalResult;
  let finishedContext;
  let panel;
  let source;
  let effects;
  let effectGraph;
  let startAt = 0;
  let offset = 0;
  let lastStamp = 0;
  let lastClockText = '';
  let dragDepth = 0;

  let idleHint = t('idleHint');

  function hint(text, error = false) {
    $('hint').textContent = text;
    $('hint').classList.toggle('error', error);
  }

  function changeMode(next) {
    mode = next;
    const flying = mode === 'riding' || mode === 'paused';
    const busy = mode === 'loading';
    const finished = mode === 'finished';
    const { autopilot } = route.settings;
    document.body.classList.toggle('flying', flying);
    document.body.classList.toggle('loading', busy);
    document.body.classList.toggle('autopilot-active', flying && autopilot);
    $('autoBadge').hidden = !(flying && autopilot);
    $('landing').hidden = flying;
    $('footer').hidden = flying;
    $('flight').hidden = !flying;
    $('exitRun').hidden = !flying;
    $('touch').hidden = !flying || autopilot;
    $('jumpControl').hidden = !flying || !route.jump || autopilot;
    $('welcome').hidden = finished;
    $('result').hidden = !finished;
    $('runSettings').hidden = busy || flying;
    $('pick').disabled = busy || !view || graphicsLost;
    $('libraryButton').disabled = busy || !view || graphicsLost;
    $('replay').disabled = busy || !view || graphicsLost;
    $('pause').disabled = graphicsLost;
    $('settingsButton').disabled = busy;
    $('pickLabel').textContent = t(busy ? 'analysing' : finished ? 'upload' : 'choose');
    for (const id of ['libraryButton', 'pick']) $(id).classList.toggle('secondary', Boolean(song));
    $('replay').hidden = busy || !song || flying;
    $('state').textContent = {
      idle: t('idle'), loading: t('loading'),
      riding: t(autopilot ? 'autoState' : 'inFlight'), paused: t('paused'), finished: t('finished')
    }[next];
    $('pauseIcon').hidden = mode === 'paused';
    $('playIcon').hidden = mode !== 'paused';
    $('mouseControl').hidden = mode !== 'riding' || autopilot;
    const pauseLabel = t(mode === 'paused' ? 'resume' : 'pause');
    $('pause').setAttribute('aria-label', pauseLabel);
    $('pause').title = pauseLabel + ' · ' + (route.jump ? 'P' : t('space') + ' / P');
  }

  function selectRoute(next) {
    if (next.preview) { effects = null; jumper = null; }
    route = next;
    view.setRoute(next);
  }

  function clearControls() {
    keys.clear();
    touch.clear();
    mouse?.reset();
    $('touchLeft').classList.remove('active');
    $('touchRight').classList.remove('active');
  }

  function accrueScore(time) {
    // The computer's path stays at the ribbon center between rendered frames, too.
    if (route.settings.autopilot) scoredSeconds = time;
    else scoredSeconds += jumper ? jumper.score(scoreTime,time,scoreAngle,angle)
      : secondsInRibbon(route, scoreTime, time, scoreAngle, angle);
    scoreTime = time;
    scoreAngle = angle;
  }

  function showScore(earning) {
    const wholePoints = Math.floor(scoredSeconds * POINTS_PER_SECOND + 1e-7);
    if (wholePoints !== displayedPoints) $('score').textContent = OrbitI18n.number(displayedPoints = wholePoints);
    $('scorePanel').classList.toggle('earning', earning);
  }

  function stamp() {
    if (!source || audio.state !== 'running') return lastStamp;
    const output = audio.getOutputTimestamp?.();
    const clock = output?.contextTime > 0 && output.performanceTime > 0
      ? output.contextTime + clamp((performance.now() - output.performanceTime) / 1000, 0, .045)
      : audio.currentTime;
    lastStamp = clamp(Math.max(lastStamp, clock - startAt + offset), offset, decoded.duration);
    return lastStamp;
  }

  function formatTime(seconds) {
    const time = Math.floor(seconds);
    return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
  }

  function step(now) {
    requestAnimationFrame(step);
    const dt = clamp((now - lastDraw) / 1000, 0, .06);
    lastDraw = now;
    if (document.hidden || !view || graphicsLost) return;

    if (mode === 'riding' || mode === 'paused') {
      const time = mode === 'riding' ? stamp() : offset;
      const distance = route.distanceAt(time);
      const audioFrame = clamp(time * route.features.fps, 0, route.features.energy.length - 1);
      const energy = frameValue(route.features.energy, audioFrame);
      const beat = frameValue(route.features.accents, audioFrame);
      route.ribbonAt(distance, viewRibbon);
      let mouseTurn = 0;
      if (mode === 'riding' && route.settings.autopilot) jumper?.auto(time,angle,turnVelocity);
      const jump = jumper?.sample(time,jumpFrame);
      if (jump) {
        angle = jump.angle;
        turnVelocity = mode === 'riding' ? jump.velocity : 0;
        if (mode === 'riding' && !route.settings.autopilot) mouse.step(dt);
      } else if (route.settings.autopilot) {
        if (jumper) {
          if (mode === 'riding') {
            jumper.follow(time,angle,turnVelocity,clamp(time-scoreTime,0,.06),jumpSteering,3.6,STEER_RATE);
            angle=jumpSteering.angle;
            turnVelocity=jumpSteering.velocity;
          } else turnVelocity=0;
        } else {
          const targetAngle = viewRibbon.center * TAU;
          const elapsed = Math.max(dt, time - scoreTime);
          turnVelocity = mode === 'riding' && elapsed > 0 ? (targetAngle - angle) / elapsed : 0;
          angle = targetAngle;
        }
      } else if (mode === 'riding') {
        const steer = Number(rightKeys.some(key => keys.has(key)) || [...touch.values()].includes(1))
          - Number(leftKeys.some(key => keys.has(key)) || [...touch.values()].includes(-1));
        const targetVelocity = steer * 3.6;
        const response = damp(STEER_RATE, dt);
        mouseTurn = mouse.step(dt);
        angle += targetVelocity * dt + (turnVelocity - targetVelocity) * response / STEER_RATE + mouseTurn;
        turnVelocity = mix(turnVelocity, targetVelocity, response);
      }
      if (mode === 'riding') accrueScore(time);
      $('progress').style.transform = `scaleX(${time / decoded.duration})`;
      const clock = `${formatTime(time)} / ${formatTime(decoded.duration)}`;
      if (clock !== lastClockText) $('time').textContent = lastClockText = clock;
      const drive = frameValue(route.features.drive, audioFrame);
      const tempo = frameValue(route.features.tempo, audioFrame);
      const sound = mode === 'riding' ? monitor.sample() : null;
      const effect = effects?.sample(time);
      const inRibbon = Math.abs(wrapTurn(angle / TAU - viewRibbon.center)) <= viewRibbon.halfWidth;
      const onPath = jump ? jump.onPath : inRibbon && (route.jump?.visibilityAt(distance) ?? 1) > .5;
      view.render({ distance, dt, time, angle, turnVelocity: turnVelocity + mouseTurn / (dt || 1), energy, beat, drive, tempo, sound, effect, jump, onPath });
      showScore(mode === 'riding' && (jump ? jump.credited : onPath));
      if (route.jump && !route.settings.autopilot) {
        $('jumpControl').disabled = Boolean(jump) || mode === 'paused';
      }
      if (mode === 'riding' && time >= decoded.duration) endRun();
    } else {
      if (!reducedMotion.matches) idleTime += dt;
      if (idleTime > 83) {
        idleTime = 0;
        view.setRoute(preview);
      }
      const beat = .22 + .55 * ((1 + Math.sin(idleTime * 3.1)) * .5) ** 3;
      const distance = preview.distanceAt(idleTime);
      const { center } = preview.ribbonAt(distance, viewRibbon);
      const previewAngle = center * TAU + .15 * Math.sin(idleTime * .46);
      view.render({ distance, dt, time: idleTime, angle: previewAngle, turnVelocity: 0, energy: .47, beat, drive: .53, tempo: 112 });
    }
  }

  function openAudio() {
    if (!audio) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error(t('audioError'));
      audio = new Context();
      monitor = createMonitor(audio);
    }
    // Request activation inside the click or drop gesture, before decoding the file.
    audio.resume().catch(() => {});
  }

  function stopSource() {
    if (!source) return;
    try { source.stop(); } catch {}
    source.disconnect();
    source = null;
    effectGraph?.disconnect();
    effectGraph = null;
  }

  function startSource(position) {
    stopSource();
    source = audio.createBufferSource();
    source.buffer = decoded;
    if (effects) effectGraph = OrbitFlyEffects.connect(audio, source, monitor.input, effects);
    else source.connect(monitor.input);
    startAt = audio.currentTime + .075;
    offset = lastStamp = position;
    effectGraph?.schedule(startAt, position);
    source.start(startAt, position);
  }

  const needsAstra = value => value.mode === 'fly-astra' || value.mode === 'custom' && OrbitBuilder.needsAstra(value.custom);
  const needsNeon = ({ mode }) => ['fly-neon', 'fly-test-v1-neon', 'fly-neon-blev', 'fly-neon-d'].includes(mode);
  const progressHint = value => hint(t('progress', { value: Math.round(value * 100) }));
  async function startRun() {
    if (preparing) return;
    preparing = true;
    changeMode('loading');
    try {
      if (needsAstra(settings) && !song.features.astra) {
        hint(t('analysisAstra'));
        const additional = await analyzeAudio(await analysisInput(decoded), progressHint, { onlyAstra: true });
        song.features = { ...song.features, ...additional };
        void OrbitAnalysisCache.put(song.hash, song.features);
        song.route = null;
      }
      const v2 = settings.mode === 'fly-astra-v2';
      if (v2 ? song.features.astraV2?.version !== 1 : needsNeon(settings) && song.features.neon?.version !== 6) {
        hint(t(v2 ? 'analysisAstraV2' : 'analysisNeon'));
        const options = v2 ? { v2: true, onlyV2: true } : { onlyNeon: true, neon: true };
        const additional = await analyzeAudio(await analysisInput(decoded), progressHint, options);
        song.features = { ...song.features, ...additional };
        void OrbitAnalysisCache.put(song.hash, song.features);
        song.route = null;
      }
      if (settings.mode === 'fly-s' || settings.mode === 'custom' && ['fractal','spiral','mandala'].includes(settings.custom.pattern)) {
        hint(t('preparingVisuals'));
        await OrbitFractals.prepare();
      }
      const shapeKey = JSON.stringify([settings.mode, settings.difficulty, settings.openRide,
        settings.mode === 'custom' ? settings.custom : null]);
      if (!song.route || song.route.shapeKey !== shapeKey) {
        song.route = new Route(song.features, decoded.duration, song.seed, false, settings);
        song.route.shapeKey = shapeKey;
      } else song.route.settings = settings;
      selectRoute(song.route);
      jumper = route.jump ? OrbitJump.controller(route) : null;
      effects = (route.custom ? route.custom.audioEffects === 'light' : route.flyS)
        ? OrbitFlyEffects.plan(route.features, decoded.duration) : null;
      $('trackName').textContent = song.displayName;
      $('trackName').title = song.displayName;
      angle = 0;
      turnVelocity = 0;
      scoredSeconds = scoreTime = scoreAngle = 0;
      showScore(false);
      lastClockText = '';
      offset = lastStamp = 0;
      clearControls();
      if (audio.state === 'running' && !document.hidden && !graphicsLost) {
        startSource(0);
        changeMode('riding');
      } else {
        changeMode('paused');
        $('pause').focus({ preventScroll: true });
      }
    } finally { preparing = false; }
  }

  function exitRun() {
    if (mode !== 'riding' && mode !== 'paused') return;
    stopSource();
    clearControls();
    turnVelocity = 0;
    idleTime = 0;
    selectRoute(preview);
    changeMode('idle');
    hint(idleHint);
    $('replay').focus({ preventScroll: true });
  }

  async function endRun() {
    stopSource();
    clearControls();
    turnVelocity = 0;
    const playedSettings = route.settings;
    const { autopilot } = playedSettings;
    const result = OrbitRecords.summarize(scoredSeconds, decoded.duration);
    finalResult = result;
    finishedContext = { settings: playedSettings, result, saved: null };
    renderResult();
    hint('');
    idleTime = 0;
    selectRoute(preview);
    changeMode('finished');
    $('replay').focus({ preventScroll: true });
    if (autopilot) return;
    const saved = await OrbitRecords.save(song.hash, song.displayName, result, playedSettings);
    if ($('recordsDialog').open) renderRecords();
    if (mode !== 'finished' || finalResult !== result) return;
    finishedContext.saved = saved;
    renderResult();
    if (!saved.persisted) hint(t('memoryResult'));
  }

  function renderResult() {
    if (!finishedContext) return;
    const { settings: playedSettings, result, saved } = finishedContext;
    const badge = OrbitRecords.medal(result.accuracy);
    $('resultTrack').textContent = song.displayName;
    $('resultAccuracy').textContent = OrbitRecords.formatAccuracy(result.accuracy);
    $('resultMedal').textContent = badge.name;
    $('resultMedal').dataset.tier = badge.color;
    $('resultPoints').textContent = OrbitRecords.formatPoints(result);
    $('resultPreset').textContent = OrbitSettings.label(playedSettings) + (playedSettings.autopilot ? ' · ' + t('autopilot') : '');
    $('resultPrevious').textContent = saved ? saved.previous
      ? t('previous', { value: OrbitRecords.comparison(result.accuracy, saved.previous.accuracy) }) : t('first') : '';
    $('resultBest').textContent = playedSettings.autopilot ? t('manualRecords') : saved
      ? t('best', { value: OrbitRecords.formatAccuracy(saved.best.accuracy) }) + (saved.improved && saved.previous ? t('improved') : '')
      : t('saving');
  }

  function renderRecords() {
    const records = OrbitRecords.list();
    $('recordsEmpty').hidden = records.length > 0;
    $('recordsList').replaceChildren(...records.map(({ name, best, preset }) => {
      const row = document.createElement('li');
      const details = document.createElement('div');
      const title = document.createElement('strong');
      const runPreset = document.createElement('small');
      const points = document.createElement('small');
      title.textContent = name;
      runPreset.textContent = OrbitSettings.label(preset);
      points.textContent = t('points', { value: OrbitRecords.formatPoints(best) });
      details.append(title, runPreset, points);
      const rating = document.createElement('div');
      rating.className = 'record-rating';
      const badge = document.createElement('span');
      const medal = OrbitRecords.medal(best.accuracy);
      badge.className = 'medal';
      badge.dataset.tier = medal.color;
      badge.textContent = medal.name;
      rating.append(OrbitRecords.formatAccuracy(best.accuracy), badge);
      row.append(details, rating);
      return row;
    }));
  }

  function pauseRun() {
    if (mode !== 'riding') return;
    offset = stamp();
    const jump = jumper?.sample(offset,jumpFrame);
    if (jump) angle = jump.angle;
    accrueScore(offset);
    showScore(false);
    stopSource();
    clearControls();
    turnVelocity = 0;
    changeMode('paused');
  }

  let resuming = false;
  async function togglePause() {
    if (mode === 'riding') {
      pauseRun();
    } else if (mode === 'paused' && !resuming && !graphicsLost) {
      resuming = true;
      try {
        await audio.resume();
        if (mode === 'paused') {
          startSource(offset);
          changeMode('riding');
        }
      } catch {
        if (mode === 'paused') $('state').textContent = t('audioUnavailable');
      } finally {
        resuming = false;
      }
    }
  }

  async function loadFile(file, libraryInfo = {}) {
    if (!view || graphicsLost || !file || mode === 'loading') return;
    if (!file.size || (!/\.(mp3|wav|wave|ogg|oga|opus|flac|m4a|aac|mp4|webm)$/i.test(file.name) && !/^audio\//i.test(file.type))) {
      if (mode === 'riding' || mode === 'paused') {
        $('state').textContent = t('chooseState');
        setTimeout(() => { if ($('state').textContent === t('chooseState')) changeMode(mode); }, 2200);
      } else {
        hint(t('invalidFile'), true);
      }
      return;
    }
    stopSource();
    clearControls();
    turnVelocity = 0;
    selectRoute(preview);
    changeMode('loading');
    hint(t('reading'));
    try {
      openAudio();
      const bytes = await file.arrayBuffer();
      const seed = fingerprint(bytes);
      const hash = await OrbitRecords.identify(bytes);
      let buffer = song?.hash === hash ? decoded : null;
      try {
        buffer ??= await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes);
      } catch {
        throw new Error(t('decodeError'));
      }
      let features = await OrbitAnalysisCache.get(hash);
      if (!features) {
        hint(t('analysis'));
        features = await analyzeAudio(await analysisInput(buffer), progressHint, { astra: needsAstra(settings), neon: needsNeon(settings),
          v2: settings.mode === 'fly-astra-v2' });
        void OrbitAnalysisCache.put(hash, features);
      }
      decoded = buffer;
      const metadata = await OrbitMetadata.read(file);
      const name = metadata.title || libraryInfo.title || file.name.replace(/\.[^.]+$/i, '') || file.name;
      const artist = metadata.artist || libraryInfo.artist || '';
      song = { name, artist, displayName: artist ? artist + ' — ' + name : name, features, seed, hash };
      await startRun();
    } catch (error) {
      selectRoute(preview);
      changeMode('idle');
      hint(error instanceof Error ? error.message : t('fileError'), true);
      $('pick').focus({ preventScroll: true });
    }
  }

  function chooseFile() {
    try {
      openAudio();
      $('file').value = '';
      $('file').click();
    } catch (error) {
      hint(error.message, true);
    }
  }

  $('pick').addEventListener('click', chooseFile);
  $('replace').addEventListener('click', chooseFile);
  OrbitLibrary.connect($('libraryButton'), $('libraryDialog'), openAudio, loadFile);
  $('file').addEventListener('change', event => loadFile(event.currentTarget.files[0]));
  $('pause').addEventListener('click', togglePause);
  function jumpRun() {
    if (mode === 'riding' && jumper && !route.settings.autopilot) jumper.start(stamp(),angle,turnVelocity);
  }
  $('jumpControl').addEventListener('click',jumpRun);
  $('exitRun').addEventListener('click', exitRun);
  for (const name of ['openRide', 'autopilot', 'turnHints', 'shimmerPath', 'shimmerTube', 'comet']) {
    const option = $(name);
    option.checked = settings[name];
    option.addEventListener('change', () => {
      changeSettings({ ...settings, [name]: option.checked });
    });
  }
  $('mouseSensitivity').addEventListener('input', event => {
    changeSettings({ ...settings, mouseSensitivity: Number(event.target.value) });
  });
  const tripControl = $('tripControl');
  const tripLevel = $('tripLevel');
  tripControl.hidden = true;
  tripLevel.value = settings.tripLevel;
  $('tripValue').value = settings.tripLevel;
  tripLevel.addEventListener('input', () => {
    changeSettings({ ...settings, tripLevel: Number(tripLevel.value) });
    $('tripValue').value = settings.tripLevel;
  });
  for (const option of document.querySelectorAll('input[name="mode"], input[name="difficulty"]')) {
    option.checked = settings[option.name] === option.value;
    option.addEventListener('change', () => {
      if (!option.checked) return;
      changeSettings({ ...settings, [option.name]: option.value });
    });
  }
  $('recordsButton').addEventListener('click', () => {
    renderRecords();
    $('recordsDialog').showModal();
  });
  $('replay').addEventListener('click', () => {
    openAudio();
    startRun().catch(error => { changeMode('idle'); hint(error.message || t('fileError'), true); });
  });
  addEventListener('keydown', event => {
    if (event.code === 'KeyT' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey
      && (mode === 'idle' || mode === 'finished')
      && !['text', 'search'].includes(event.target.type)
      && (!document.querySelector('dialog[open]') || $('settingsDialog').open)) {
      if (!$('settingsDialog').open) $('settingsDialog').showModal();
      tripControl.hidden = !tripControl.hidden;
      if (!tripControl.hidden) tripControl.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (mode !== 'riding' && mode !== 'paused') return;
    if (leftKeys.includes(event.code) || rightKeys.includes(event.code)) {
      event.preventDefault();
      if (!route.settings.autopilot) keys.add(event.code);
    }
    if (event.code === 'Space' && route.jump) {
      event.preventDefault();
      if (!event.repeat) jumpRun();
    } else if (event.code === 'KeyP' || (event.code === 'Space' && event.target.tagName !== 'BUTTON')) {
      event.preventDefault();
      if (!event.repeat) togglePause();
    }
  });
  addEventListener('keyup', event => keys.delete(event.code));
  addEventListener('blur', clearControls);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRun(); });
  for (const [id, direction] of [['touchLeft', -1], ['touchRight', 1]]) {
    const button = $(id);
    button.addEventListener('pointerdown', event => {
      if (route.settings.autopilot) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      touch.set(event.pointerId, direction);
      button.classList.add('active');
    });
    const release = event => {
      touch.delete(event.pointerId);
      if (![...touch.values()].includes(direction)) button.classList.remove('active');
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, release);
  }
  addEventListener('dragenter', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth++;
    $('drop').hidden = false;
  });
  addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('drop').hidden = true;
  });
  addEventListener('drop', event => {
    event.preventDefault();
    dragDepth = 0;
    $('drop').hidden = true;
    if (!document.querySelector('dialog[open]')) loadFile(event.dataTransfer.files[0]);
  });

  function initializeView() {
    try {
      view = OrbitFlight.createView($('space'));
      mouse = OrbitMouse.attach(view.canvas, $('mouseControl'), $('mouseGuide'),
        () => mode === 'riding' && !route.settings.autopilot, () => route.settings.mouseSensitivity);
      view.canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        pauseRun();
        graphicsLost = true;
        changeMode(mode);
        $('state').textContent = t('graphicsLost');
      });
      view.canvas.addEventListener('webglcontextrestored', () => {
        graphicsLost = false;
        view.restore();
        changeMode(mode);
        if (mode === 'paused') $('state').textContent = t('graphicsRestored');
      });
      addEventListener('resize', view.resize);
      selectRoute(preview);
      changeMode('idle');
      requestAnimationFrame(step);
    } catch {
      view = null;
      changeMode('idle');
      hint(t('webglError'), true);
    }
  }

  function changeSettings(next) {
    const previous = settings;
    const previousLanguage = settings.language;
    settings = OrbitSettings.save(next);
    if (previousLanguage !== settings.language) OrbitI18n.set(settings.language);
    if (previous.mode !== settings.mode || previous.difficulty !== settings.difficulty) {
      preview = makePreview(settings);
      if (view && (mode === 'idle' || mode === 'finished')) selectRoute(preview);
    } else preview.settings = settings;
    panel?.sync();
  }
  panel = OrbitSettingsPanel.connect(() => settings, changeSettings);
  document.addEventListener('languagechange', () => {
    idleHint = t('idleHint');
    if (mode === 'idle') hint(idleHint);
    changeMode(mode);
    if (mode === 'finished') renderResult();
    if ($('recordsDialog').open) renderRecords();
  });
  const warning = $('warningDialog');
  const confirmation = $('warningConfirm');
  const continueButton = $('warningContinue');
  $('warningLanguage').value = settings.language;
  $('warningLanguage').addEventListener('change', event => changeSettings({ ...settings, language: event.target.value }));
  warning.addEventListener('cancel', event => event.preventDefault());
  confirmation.addEventListener('change', () => { continueButton.disabled = !confirmation.checked; });
  continueButton.addEventListener('click', () => {
    if (!confirmation.checked) return;
    try { localStorage.setItem('audio-trash.photosensitivity.v1', 'accepted'); } catch {}
    warning.close();
    initializeView();
  });
  let acknowledged = false;
  try { acknowledged = localStorage.getItem('audio-trash.photosensitivity.v1') === 'accepted'; } catch {}
  changeMode('idle');
  if (acknowledged) initializeView();
  else warning.showModal();
})();
