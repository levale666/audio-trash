const OrbitRecords = (() => {
  'use strict';

  const PREFIX = 'audio-trash.record.v1.';
  const CURRENT_PREFIX = 'audio-trash.record.v2.';
  const POINTS_PER_SECOND = 100;
  const memory = new Map();
  const medals = [
    [1, 'Диаманд', 'diamond'], [.95, 'Платина', 'platinum'], [.80, 'Золото', 'gold'],
    [.60, 'Серебро', 'silver'], [.40, 'Медь', 'copper'], [0, 'Дерево', 'wood']
  ];

  function medal(accuracy) {
    const [, name, color] = medals.find(([limit]) => accuracy >= limit);
    return { name: OrbitI18n.t(color), color };
  }

  function formatAccuracy(accuracy) {
    return OrbitI18n.number(Math.floor(accuracy * 1000 + 1e-10) / 1000, { style: 'percent', maximumFractionDigits: 1 });
  }

  function comparison(current, previous) {
    const change = Math.round((current - previous) * 1000) / 10;
    return `${formatAccuracy(previous)} · ${OrbitI18n.number(change, { signDisplay: 'exceptZero', maximumFractionDigits: 1 })} ${OrbitI18n.t('percentagePoints')}`;
  }

  function summarize(seconds, duration) {
    const time = Math.max(0, Math.min(duration, seconds));
    const accuracy = duration - time <= 1e-7 ? 1 : time / duration;
    const maximum = Math.floor(duration * POINTS_PER_SECOND + 1e-7);
    const points = accuracy === 1 ? maximum : Math.floor(time * POINTS_PER_SECOND + 1e-7);
    return { accuracy, points, maximum };
  }

  function formatPoints({ points, maximum }) {
    return `${OrbitI18n.number(points)} / ${OrbitI18n.number(maximum)}`;
  }

  async function identify(bytes) {
    if (globalThis.crypto?.subtle) {
      try {
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      } catch {}
    }
    // Full-file fingerprint for local browsers that restrict Web Crypto.
    let a = 2166136261;
    let b = 0x9e3779b9;
    for (const byte of new Uint8Array(bytes)) {
      a = Math.imul(a ^ byte, 16777619);
      b = Math.imul(b ^ byte, 0x85ebca6b);
      b ^= b >>> 13;
    }
    return `local-${bytes.byteLength}-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
  }

  function parse(value) {
    try {
      const record = JSON.parse(value);
      const valid = run => run && Number.isFinite(run.accuracy) && run.accuracy >= 0 && run.accuracy <= 1
        && Number.isSafeInteger(run.points) && Number.isSafeInteger(run.maximum) && run.points >= 0 && run.points <= run.maximum;
      return typeof record?.name === 'string' && valid(record.best) && valid(record.last) ? record : null;
    } catch {
      return null;
    }
  }

  function suffix({ mode, difficulty, custom } = OrbitSettings.defaults) {
    // The default preset keeps the record keys from earlier releases.
    if (mode === 'custom') return `.custom.${difficulty}.${OrbitBuilder.signature(custom)}`;
    return mode === 'main' && difficulty === 'main' ? '' : `.${mode}.${difficulty}`;
  }

  function save(hash, name, result, settings) {
    const revised = settings?.mode === 'fly-jump' || settings?.mode === 'custom';
    const key = (revised ? CURRENT_PREFIX : PREFIX) + hash + suffix(settings);
    function update() {
      let previous = memory.get(key);
      if (!previous) {
        try { previous = parse(localStorage.getItem(key)); } catch {}
      }
      const improved = !previous || result.accuracy > previous.best.accuracy;
      const record = { name, best: improved ? result : previous.best, last: result,
        ...(settings?.mode === 'custom' ? { custom: OrbitBuilder.normalize(settings.custom) } : {}) };
      let persisted = false;
      try {
        localStorage.setItem(key, JSON.stringify(record));
        memory.delete(key);
        persisted = true;
      } catch {
        memory.set(key, record);
      }
      return { previous: previous?.last, best: record.best, improved, persisted };
    }
    if (globalThis.navigator?.locks?.request) {
      return navigator.locks.request(key, update).catch(update);
    }
    return Promise.resolve(update());
  }

  function presetFromKey(key) {
    const revised = key.startsWith(CURRENT_PREFIX);
    const [hash, mode, difficulty, extra, invalid] = key.slice((revised ? CURRENT_PREFIX : PREFIX).length).split('.');
    if (!hash || invalid !== undefined || (mode !== 'custom' && extra !== undefined)) return null;
    if (mode === undefined) return OrbitSettings.normalize({ mode: 'main', difficulty: 'main' });
    if (mode === 'custom' && !/^[0-9a-f]{8}$/.test(extra ?? '')) return null;
    const preset = OrbitSettings.normalize({ mode, difficulty });
    return preset.mode === mode && preset.difficulty === difficulty
      ? { ...preset, profileId: extra, legacyRules: !revised && (mode === 'fly-jump' || mode === 'custom') } : null;
  }

  function list() {
    const found = new Map(memory);
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if ((!key?.startsWith(PREFIX) && !key?.startsWith(CURRENT_PREFIX)) || found.has(key)) continue;
        const record = parse(localStorage.getItem(key));
        if (record) found.set(key, record);
      }
    } catch {}
    const records = [];
    for (const [key, record] of found) {
      const preset = presetFromKey(key);
      if (preset) records.push({ ...record, preset: { ...preset, ...(record.custom ? { custom: record.custom } : {}) } });
    }
    return records.sort((a, b) => a.name.localeCompare(b.name, OrbitI18n.locale()) || b.best.accuracy - a.best.accuracy);
  }

  return { POINTS_PER_SECOND, medal, formatAccuracy, comparison, summarize, formatPoints, identify, save, list };
})();
