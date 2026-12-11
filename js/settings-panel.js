const OrbitSettingsPanel = (() => {
  'use strict';
  const { t } = OrbitI18n;
  function active(field, c, openRide = false) {
    if (field.key.startsWith('jump') && field.key !== 'jumpRule') return c.jumpRule === 'on';
    if (['astraAccelLimit','astraBrakeLimit','astraJerk'].includes(field.key)) return c.speedSource === 'astra';
    if (['slowFloor','momentumFloor'].includes(field.key)) return c.speedSource === 'fast-slow';
    if (['speedThreshold','speedRange'].includes(field.key)) return ['main','fast-slow'].includes(c.speedSource);
    if (['speedPower','acceleration','deceleration'].includes(field.key)) return c.speedSource !== 'constant';
    if (field.key === 'patternInterval') return c.pattern === 'fractal';
    if (field.key === 'openCoverage') return openRide || c.openingSource === 'always';
    if (field.key === 'geometryBlend') return c.geometrySource === 'blend';
    if (['astraLead','astraVoice','astraPhrase'].includes(field.key)) return c.geometrySource !== 'main';
    if (['hillHeight','hillWidth'].includes(field.key)) return ['repeated','smooth','both'].includes(c.hillSource);
    if (['kickHill','snareHill','impactWidth','minHillWidth'].includes(field.key)) return ['astra','both'].includes(c.hillSource);
    if (field.group === 'events') return c.eventSource !== 'off';
    if (field.group === 'turns') {
      if (c.turnSource === 'off') return false;
      if (['continueChance','attackScale','releaseScale','pauseScale','cueMelody','cueAccents','cuePhrases'].includes(field.key)) return c.turnSource === 'main';
      if (field.key === 'turnSpread') return ['main','fast-turn'].includes(c.turnSource);
    }
    if (field.group === 'openings' && field.key !== 'openingSource') return !['off','always'].includes(c.openingSource);
    return true;
  }

  function connect(getSettings, change) {
    const dialog = document.getElementById('settingsDialog');
    const panel = document.getElementById('builderPanel');
    const preset = document.getElementById('builderPreset');
    const rows = new Map();
    const sections = new Map();
    const search = document.getElementById('builderSearch');
    for (const [key, label] of Object.entries(OrbitBuilder.groups)) {
      const section = document.createElement('details');
      section.className = 'builder-section';
      section.open = key === 'sources' || key === 'speed';
      const summary = document.createElement('summary');
      summary.dataset.group = key;
      section.append(summary);
      panel.append(section);
      sections.set(key, { section, summary, label });
    }
    for (const field of OrbitBuilder.fields) {
      const row = document.createElement('div');
      row.className = 'builder-row';
      const label = document.createElement('label');
      const id = 'tune-' + field.key;
      label.htmlFor = id;
      const input = document.createElement(field.options ? 'select' : 'input');
      input.id = id;
      input.dataset.parameter = field.key;
      if (field.options) {
        for (const option of field.options) input.add(new Option(t(option.label), option.id));
      } else {
        input.type = 'number';
        input.min = field.min;
        input.max = field.max;
        input.step = field.step;
      }
      const control = document.createElement('div');
      control.className = 'builder-value';
      control.append(input);
      if (field.unit) {
        const unit = document.createElement('small');
        unit.textContent = field.unit;
        control.append(unit);
      }
      row.append(label, control);
      sections.get(field.group).section.append(row);
      rows.set(field.key, { row, label, input, field });
      let pending;
      function commit() {
        clearTimeout(pending);
        if (!field.options && (input.value === '' || !Number.isFinite(input.valueAsNumber))) { sync(); return; }
        const value = field.options ? input.value : input.valueAsNumber;
        const settings = getSettings();
        if (settings.custom[field.key] === value) return;
        change({ ...settings, custom: OrbitBuilder.normalize({ ...settings.custom, preset: 'custom', [field.key]: value }) });
        sync();
      }
      input.addEventListener('change', commit);
      if (!field.options) {
        input.addEventListener('blur', commit);
        input.addEventListener('input', () => { clearTimeout(pending); pending = setTimeout(commit, 350); });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') commit(); });
      }
    }
    for (const mode of ['custom', ...OrbitBuilder.modes]) {
      preset.add(new Option(mode === 'custom' ? t('edited') : OrbitSettings.modeLabels[mode], mode));
    }
    preset.addEventListener('change', () => {
      if (preset.value === 'custom') return;
      change({ ...getSettings(), custom: OrbitBuilder.preset(preset.value) });
      sync();
    });
    document.getElementById('resetProfile').addEventListener('click', () => {
      const settings = getSettings();
      change({ ...settings, custom: OrbitBuilder.preset(settings.custom.base) });
      sync();
    });
    const filter = () => {
      const query = search.value.toLocaleLowerCase().trim();
      for (const { row, field } of rows.values()) row.hidden = query && !t(field.label).toLocaleLowerCase().includes(query);
      for (const { section } of sections.values()) {
        section.hidden = ![...section.querySelectorAll('.builder-row')].some(row => !row.hidden);
        if (query && !section.hidden) section.open = true;
      }
    };
    search.addEventListener('input', filter);
    document.getElementById('exportProfile').addEventListener('click', () => {
      const data = JSON.stringify({ version: 1, profile: getSettings().custom }, null, 2);
      const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'AudioTrash-' + OrbitBuilder.signature(getSettings().custom) + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const file = document.getElementById('profileFile');
    document.getElementById('importProfile').addEventListener('click', () => { file.value = ''; file.click(); });
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      const status = document.getElementById('profileStatus');
      try {
        const data = JSON.parse(await file.files[0].text());
        if (data.version !== 1 || !data.profile || typeof data.profile.speedSource !== 'string'
          || !Number.isFinite(data.profile.minSpeed)) throw new Error('profile');
        change({ ...getSettings(), custom: OrbitBuilder.normalize(data.profile) });
        status.textContent = t('profileLoaded');
        sync();
      } catch { status.textContent = t('importError'); }
    });
    document.getElementById('language').addEventListener('change', event => change({ ...getSettings(), language: event.target.value }));
    document.getElementById('settingsButton').addEventListener('click', () => { sync(); dialog.showModal(); });
    document.getElementById('closeSettings').addEventListener('click', () => dialog.close());
    function sync() {
      const settings = getSettings();
      document.getElementById('language').value = settings.language;
      document.getElementById('modeHelp').textContent = OrbitSettings.description(settings.mode);
      document.getElementById('mouseSensitivity').value = settings.mouseSensitivity;
      document.getElementById('mouseSensitivityValue').value = settings.mouseSensitivity;
      document.getElementById('jumpHelp').hidden = settings.mode !== 'fly-jump'
        && !(settings.mode === 'custom' && settings.custom.jumpRule === 'on');
      document.getElementById('builderControls').hidden = settings.mode !== 'custom';
      preset.value = settings.custom.preset;
      preset.options[0].text = t('edited');
      document.getElementById('builderBase').textContent = t('fromPreset', { name: OrbitSettings.modeLabels[settings.custom.base] })
        + ' · ' + OrbitBuilder.signature(settings.custom);
      for (const { summary, label } of sections.values()) summary.textContent = t(label);
      for (const { label, input, field } of rows.values()) {
        label.textContent = t(field.label);
        input.value = settings.custom[field.key];
        input.disabled = !active(field, settings.custom, settings.openRide);
        if (field.options) field.options.forEach((option, i) => { input.options[i].text = t(option.label); });
      }
      filter();
    }
    document.addEventListener('languagechange', sync);
    sync();
    return { sync };
  }
  return { connect, active };
})();
