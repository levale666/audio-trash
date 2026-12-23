const OrbitSettings = (() => {
  'use strict';

  const KEY = 'audio-trash.settings.v1';
  const defaults = Object.freeze({ mode: 'fly-neon', difficulty: 'main', openRide: false, autopilot: false, turnHints: false, tripLevel: 0,
    language: 'en', mouseSensitivity: 7, shimmerPath: false, shimmerTube: false, comet: false, cometModel: 'thermal', custom: OrbitBuilder.preset() });
  const fixedWidths = Object.freeze({ easy: 1 / 3, medium: 2 / 9 });
  const modeLabels = {
    main: 'Free Fly Main',
    'fast-turn': 'Free Fly Fast Turn',
    'fast-slow-test': 'Fly Fast&Slow Test',
    'fly-test-v1': 'Fly Test 1',
    'fly-test-v1-neon': 'Fly Test 1+N',
    'fly-s': 'Fly S',
    'fly-astra': 'Fly Astra',
    'fly-neon': 'Fly Neon',
    'fly-neon-blev': 'Neon Blev',
    'fly-neon-d': 'Fly Neon D',
    'fly-jump': 'Fly Jump',
    'fly-astra-v2': 'Fly Astra v2',
    custom: 'Custom'
  };
  const difficultyLabels = { easy: 'Лёгкий', medium: 'Средний', main: 'Основная' };
  const descriptions = { main: 'modeMain', 'fast-turn': 'modeFastTurn', 'fast-slow-test': 'modeFastSlow',
    'fly-test-v1': 'modeTest', 'fly-test-v1-neon': 'modeTestNeon', 'fly-s': 'modeS', 'fly-astra': 'modeAstra', 'fly-neon': 'modeNeon', 'fly-neon-blev': 'modeNeonBlev', 'fly-neon-d': 'modeNeonD', 'fly-jump': 'modeJump',
    'fly-astra-v2': 'modeAstraV2', custom: 'modeCustom' };
  const description = mode => OrbitI18n.t(descriptions[mode] ?? 'modeTest');

  function normalize(value) {
    return {
      mode: typeof value?.mode === 'string' && Object.hasOwn(modeLabels, value.mode) ? value.mode : defaults.mode,
      difficulty: typeof value?.difficulty === 'string' && Object.hasOwn(difficultyLabels, value.difficulty)
        ? value.difficulty : defaults.difficulty,
      openRide: value?.openRide === true,
      autopilot: value?.autopilot === true,
      turnHints: value?.turnHints === true,
      shimmerPath: value?.shimmerPath === true,
      shimmerTube: value?.shimmerTube === true,
      comet: value?.comet === true,
      cometModel: 'thermal',
      mouseSensitivity: Number.isFinite(value?.mouseSensitivity) ? Math.max(1,Math.min(10,Math.round(value.mouseSensitivity))) : 7,
      tripLevel: Number.isInteger(value?.tripLevel) && value.tripLevel >= 0 && value.tripLevel <= 3 ? value.tripLevel : 0,
      language: value?.language === 'ru' ? 'ru' : 'en',
      custom: OrbitBuilder.normalize(value?.custom ?? defaults.custom)
    };
  }

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY));
      // v0.17 enabled the comet by default. Opt into the new heating model explicitly.
      return normalize(stored?.cometModel === 'thermal' ? stored : { ...stored, comet: false });
    }
    catch { return normalize(defaults); }
  }

  function save(value) {
    const settings = normalize(value);
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
    return settings;
  }

  function label({ mode, difficulty, custom, profileId, legacyRules }) {
    const name = mode === 'custom' ? OrbitI18n.t('custom') + ' · ' + (profileId ?? OrbitBuilder.signature(custom)) : modeLabels[mode];
    return `${name} · ${OrbitI18n.t(difficulty)}` + (legacyRules ? ' · ' + OrbitI18n.t('legacyRules') : '');
  }

  return { defaults, fixedWidths, modeLabels, normalize, load, save, label, description };
})();
