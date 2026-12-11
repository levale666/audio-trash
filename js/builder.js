const OrbitBuilder = (() => {
  'use strict';
  const fields = [];
  const n = (group, key, en, ru, value, min, max, step = .05, unit = '') =>
    fields.push({ group, key, label: [en, ru], value, min, max, step, unit });
  const s = (group, key, en, ru, value, options) =>
    fields.push({ group, key, label: [en, ru], value, options });
  const groups = {
    sources: ['Reaction sources', 'Источники реакций'], music: ['Musical influence', 'Влияние музыки'],
    speed: ['Speed & acceleration', 'Скорость и ускорение'], turns: ['Ribbon rotation', 'Вращение полосы'],
    geometry: ['Tube geometry', 'Геометрия трубы'], hills: ['Hills & impacts', 'Бугорки и удары'],
    events: ['Musical transitions', 'Музыкальные переходы'], ribbon: ['Scoring path', 'Зачётная полоса'],
    jumps: ['Jumps', 'Прыжки'], openings: ['Open sections', 'Открытые участки'], visuals: ['Patterns & camera', 'Узоры и камера']
  };
  const choice = (id, en, ru) => ({ id, label: [en, ru] });
  const main = choice('main', 'Main', 'Main');
  const astra = choice('astra', 'Astra', 'Astra');
  const off = choice('off', 'Off', 'Выкл.');
  s('sources','speedSource','Speed model','Модель скорости','main',[main,choice('fast-slow','Fast & Slow','Fast & Slow'),astra,choice('constant','Constant','Постоянная')]);
  s('sources','turnSource','Direction model','Модель направлений','main',[main,choice('fast-turn','Fast Turn','Fast Turn'),astra,choice('steady','Continuous','Непрерывная'),off]);
  s('sources','geometrySource','Tube trajectory','Траектория трубы','main',[main,astra,choice('blend','Blend Main + Astra','Смесь Main + Astra')]);
  s('sources','hillSource','Hill detection','Распознавание бугорков','repeated',[choice('repeated','Repeated accents','Повторяющиеся акценты'),choice('smooth','Broad low-speed hills','Широкие на малой скорости'),astra,choice('both','Repeated + Astra','Акценты + Astra'),off]);
  s('sources','eventSource','Transition detection','Распознавание переходов','director',[choice('director','Section contrast (Test 1)','Контраст частей (Test 1)'),astra,off]);
  s('sources','pattern','Tube pattern','Рисунок трубы','classic',[choice('classic','Classic neon','Классический неон'),choice('fractal','Spirals + mandalas','Спирали + мандалы'),choice('spiral','Mandelbrot spirals','Спирали Мандельброта'),choice('mandala','Mandala','Мандала'),astra]);
  s('sources','jumpRule','Path transfers & jumps','Перенос полосы и прыжки','off',[off,choice('on','Jump to the opposite wall','Прыжок на противоположную стенку')]);
  n('jumps','jumpDuration','Maximum jump duration','Максимальная длительность перелёта',1.05,.65,1.8,.05,'s');
  n('jumps','jumpInterval','Path transfer spacing','Интервал переноса полосы',17,8,40,1,'s');
  n('jumps','jumpGap','Path interruption length','Длина прерывания полосы',1,.5,1.12,.02);
  n('music','energyGain','Volume / energy','Громкость / энергия',1,0,3);
  n('music','bassGain','Bass','Бас',1,0,3);
  n('music','accentGain','Attack accents','Акценты ударов',1,0,3);
  n('music','driveGain','Arrangement density','Плотность аранжировки',1,0,3);
  n('music','momentumGain','Rhythmic momentum','Ритмическое движение',1,0,3);
  n('music','melodyGain','Melodic contour','Мелодический контур',1,0,3);
  n('music','voiceGain','Vocal articulation estimate','Оценка артикуляции голоса',1,0,3);
  n('music','snareGain','Mid-frequency attacks','Удары средних частот',1,0,3);
  n('music','airGain','High-frequency attacks','Удары высоких частот',1,0,3);
  n('music','phraseGain','Phrase dynamics','Динамика фраз',1,0,3);
  n('music','colorGain','Timbre / brightness','Тембр / яркость',1,0,3);
  n('speed','minSpeed','Minimum speed','Минимальная скорость',31,8,150,1);
  n('speed','maxSpeed','Maximum cruising speed','Максимальная обычная скорость',93,8,220,1);
  n('speed','boostLimit','Speed ceiling with impulses','Предел скорости с импульсами',113,8,260,1);
  n('speed','acceleration','Acceleration response','Отклик разгона',2.7,.1,10,.1);
  n('speed','deceleration','Deceleration response','Отклик замедления',1.85,.1,10,.05);
  n('speed','speedPower','Speed response curve','Степень реакции скорости',1,.25,3);
  n('speed','speedThreshold','Energy needed to accelerate','Порог начала разгона',.1,0,.8,.01);
  n('speed','speedRange','Energy response range','Диапазон энергии разгона',.82,.1,2,.01);
  n('speed','slowFloor','Slow section speed','Скорость тихих участков',24,8,120,1);
  n('speed','momentumFloor','Momentum attenuation','Ослабление при малом движении',.32,0,1,.01);
  n('speed','astraAccelLimit','Astra acceleration limit','Предел ускорения Astra',29,2,100,1);
  n('speed','astraBrakeLimit','Astra braking limit','Предел торможения Astra',36,2,120,1);
  n('speed','astraJerk','Astra acceleration smoothing','Плавность ускорения Astra',6,.2,15,.1);
  n('turns','turnSlow','Quiet phrase duration','Длительность спокойной фразы',5.5,.8,20,.1,'s');
  n('turns','turnFast','Intense phrase duration','Длительность интенсивной фразы',2.32,.5,15,.05,'s');
  n('turns','turnSpread','Duration variation','Разброс длительности',1,0,2);
  n('turns','continueChance','Keep direction probability','Вероятность продолжить направление',.55,0,1,.01);
  s('turns','direction','Direction selection','Выбор направления','music',[choice('music','Music & variation','Музыка и вариативность'),choice('alternate','Alternate','Чередовать'),choice('random','Independent random','Независимый случайный'),choice('left','Always left','Всегда влево'),choice('right','Always right','Всегда вправо')]);
  n('turns','turnBase','Base rotation rate','Базовая скорость вращения',.082,0,.8,.005);
  n('turns','turnEnergy','Density rotation gain','Вклад плотности во вращение',.29,0,1.5,.01);
  n('turns','turnAccent','Accent rotation gain','Вклад акцентов во вращение',.095,0,1,.005);
  n('turns','turnPower','Rotation response curve','Степень реакции вращения',1.4,.25,3);
  n('turns','turnLimit','Maximum rotation rate','Предел скорости вращения',.45,.02,2,.01,'turn/s');
  n('turns','turnResponse','Direction sharpness','Резкость смены направления',9,.3,25,.1);
  n('turns','attackScale','Turn entry duration','Длительность входа в поворот',1,.2,4);
  n('turns','releaseScale','Turn exit duration','Длительность выхода из поворота',1,.2,4);
  n('turns','pauseScale','Pauses between turns','Паузы между поворотами',1,0,3);
  n('turns','cueMelody','Melody in direction selection','Мелодия при выборе поворота',1,0,3);
  n('turns','cueAccents','Accents in direction selection','Удары при выборе поворота',1,0,3);
  n('turns','cuePhrases','Transitions in direction selection','Переходы при выборе поворота',1,0,3);
  n('geometry','geometryBlend','Astra trajectory share','Доля траектории Astra',.5,0,1,.01);
  n('geometry','yawScale','Horizontal bend amplitude','Амплитуда горизонтальных изгибов',1,0,3);
  n('geometry','pitchScale','Vertical bend amplitude','Амплитуда вертикальных изгибов',1,0,3);
  n('geometry','curveFrequency','Bend frequency','Частота изгибов',1,.2,3);
  n('geometry','yawResponse','Horizontal smoothing response','Отклик горизонтального изгиба',.16,.015,.8,.005);
  n('geometry','pitchResponse','Vertical smoothing response','Отклик вертикального изгиба',.15,.015,.8,.005);
  n('geometry','yawLimit','Horizontal curvature limit','Предел горизонтальной кривизны',.027,.003,.075,.001);
  n('geometry','pitchLimit','Vertical curvature limit','Предел вертикальной кривизны',.02,.003,.065,.001);
  n('geometry','rollScale','Tube banking amplitude','Амплитуда крена трубы',1,0,3);
  n('geometry','rollFrequency','Tube banking frequency','Частота крена трубы',1,.2,3);
  n('geometry','radius','Tube radius','Радиус трубы',10.3,6,24,.1);
  n('geometry','radiusVariation','Radius variation','Изменение радиуса',1,0,3);
  n('geometry','radiusEnergy','Energy-driven narrowing','Сужение от энергии',1.55,0,5);
  n('geometry','astraLead','Astra melodic pitch response','Реакция наклона на мелодию Astra',.43,0,1.5,.01);
  n('geometry','astraVoice','Astra articulation response','Реакция на артикуляцию Astra',.16,0,1,.01);
  n('geometry','astraPhrase','Astra phrase slope','Уклон музыкальной фразы Astra',.40,0,1.5,.01);
  n('hills','hillHeight','Repeated hill height','Высота повторных бугорков',1,0,3);
  n('hills','hillWidth','Repeated hill duration','Длительность повторных бугорков',1,.3,3);
  n('hills','kickHill','Astra bass crest','Басовый подъём Astra',.46,0,1.5,.01);
  n('hills','snareHill','Astra mid-frequency valley','Впадина средних частот Astra',.29,0,1,.01);
  n('hills','impactWidth','Astra impact duration','Длительность удара Astra',1,.3,3);
  n('hills','minHillWidth','Minimum impact length','Минимальная длина удара',9,3,35,1);
  n('events','eventSensitivity','Transition sensitivity','Чувствительность к переходам',1,.3,3);
  n('events','eventSpacing','Minimum transition gap (0 = automatic)','Интервал событий (0 = автоматически)',0,0,40,.5,'s');
  n('events','eventLimit','Maximum major events (0 = automatic)','Максимум событий (0 = автоматически)',0,0,24,1);
  n('events','eventWidth','Transition duration','Длительность реакции перехода',1,.3,3);
  n('events','eventSpeed','Transition speed impulse','Импульс скорости перехода',1,0,3);
  n('events','eventCurve','Transition geometry impulse','Импульс геометрии перехода',1,0,3);
  n('events','eventCamera','Transition camera impulse','Импульс камеры перехода',1,0,2);
  const reactions = [choice('original','Original gesture','Исходный жест'),choice('sweep','Lateral sweep','Боковой вираж'),choice('climb','Climb','Подъём'),choice('dive','Descent','Спуск'),off];
  s('events','liftReaction','Rising section reaction','Реакция на нарастание','original',reactions);
  s('events','releaseReaction','Falling section reaction','Реакция на спад','original',reactions);
  s('events','shiftReaction','Timbre change reaction','Реакция на смену тембра','original',reactions);
  s('ribbon','ribbonMode','Ribbon width rule','Правило ширины полосы','difficulty',[choice('difficulty','Follow difficulty','По сложности'),choice('dynamic','Dynamic','Динамическая'),choice('fixed','Fixed','Постоянная')]);
  n('ribbon','wideRibbon','Width at low speed / fixed','Ширина на малой скорости / постоянная',120,16,180,1,'°');
  n('ribbon','narrowRibbon','Width at high speed','Ширина на высокой скорости',38.88,12,180,.01,'°');
  n('ribbon','widthStart','Narrowing starts at speed','Начало сужения на скорости',34,8,150,1);
  n('ribbon','widthEnd','Full narrowing at speed','Полное сужение на скорости',93,9,220,1);
  n('ribbon','widthResponse','Width smoothing distance','Дистанция плавного изменения ширины',14,2,80,1);
  s('openings','openingSource','Opening trigger','Условие открытия','main',[main,astra,choice('always','Always open','Всегда открыто'),off]);
  n('openings','openingLength','Open section length multiplier','Множитель длины открытого участка',1,.2,6);
  n('openings','openingFrequency','Opening frequency','Частота открытий',1,.25,3);
  n('openings','coverageSlow','Wall remaining at low speed','Остаток стенок на малой скорости',45,10,90,1,'%');
  n('openings','coverageFast','Wall remaining at high speed','Остаток стенок на высокой скорости',21,10,90,1,'%');
  n('openings','openCoverage','Wall remaining in open ride','Остаток стенок в открытой поездке',21,10,90,1,'%');
  n('openings','openingFade','Opening transition duration','Длительность открытия и закрытия',1,.3,4);
  n('visuals','patternScale','Pattern size','Размер узора',1,.3,3);
  n('visuals','patternBrightness','Pattern brightness','Яркость узора',1,.1,2);
  n('visuals','patternInterval','Pattern fallback interval','Интервал смены узора',15,5,60,1,'s');
  n('visuals','visualizerGain','Space visualisation','Космическая визуализация',1,0,2);
  n('visuals','pulseGain','Music light response','Световая реакция на музыку',1,0,2);
  n('visuals','fov','Base field of view','Базовый угол обзора',65,45,95,1,'°');
  n('visuals','speedFov','Speed field-of-view gain','Расширение обзора от скорости',0,0,15,.1,'°');
  n('visuals','cameraMotion','Camera motion intensity','Интенсивность движений камеры',1,0,2);
  n('visuals','cameraFollow','Camera follow response','Отклик слежения камеры',15,3,30,.5);
  s('visuals','audioEffects','Random audio accents','Случайные звуковые акценты','off',[off,choice('light','Light echo & reverb','Лёгкое эхо и реверберация')]);

  const defaults = Object.fromEntries(fields.map(field => [field.key, field.value]));
  function preset(mode = 'fly-test-v1') {
    const result = { ...defaults, preset: mode, base: mode };
    if (mode === 'main') result.eventSource = 'off';
    if (mode === 'fast-turn') Object.assign(result, { turnSource: 'fast-turn', eventSource: 'off' });
    if (mode === 'fast-slow-test') Object.assign(result, { speedSource: 'fast-slow', hillSource: 'smooth', eventSource: 'off' });
    if (mode === 'fly-s') Object.assign(result, { pattern: 'fractal', audioEffects: 'light' });
    if (mode === 'fly-jump') result.jumpRule = 'on';
    if (mode === 'fly-astra') Object.assign(result, {
      speedSource: 'astra', turnSource: 'astra', geometrySource: 'astra', hillSource: 'astra',
      eventSource: 'off', openingSource: 'astra', pattern: 'astra', minSpeed: 23, maxSpeed: 113, radius: 10.8, radiusEnergy: 1.35,
      turnSlow: 3.8, turnFast: 2.6, yawLimit: .024, pitchLimit: .028, coverageSlow: 30, coverageFast: 30, fov: 63, speedFov: 8
    });
    return result;
  }
  const modes = ['main','fast-turn','fast-slow-test','fly-test-v1','fly-s','fly-astra','fly-jump'];
  function normalize(value) {
    const base = modes.includes(value?.base) ? value.base : 'fly-test-v1';
    const result = preset(base);
    for (const field of fields) {
      const input = value?.[field.key];
      if (field.options) {
        if (field.options.some(option => option.id === input)) result[field.key] = input;
      } else if (typeof input === 'number' && Number.isFinite(input)) {
        result[field.key] = Math.max(field.min, Math.min(field.max, input));
        if (field.step === 1) result[field.key] = Math.round(result[field.key]);
      }
    }
    result.maxSpeed = Math.max(result.minSpeed, result.maxSpeed);
    result.boostLimit = Math.max(result.maxSpeed, result.boostLimit);
    result.widthEnd = Math.max(result.widthStart + 1, result.widthEnd);
    result.narrowRibbon = Math.min(result.wideRibbon, result.narrowRibbon);
    result.preset = modes.includes(value?.preset) ? value.preset : 'custom';
    return result;
  }
  function signature(config) {
    const value = normalize(config);
    let hash = 2166136261;
    const text = JSON.stringify(fields.filter(field => value.jumpRule === 'on' || !field.key.startsWith('jump')).map(field => value[field.key]));
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
  function needsAstra(config) {
    const c = normalize(config);
    return c.speedSource === 'astra' || c.turnSource === 'astra' || c.geometrySource !== 'main'
      || ['astra','both'].includes(c.hillSource) || c.eventSource === 'astra' || c.openingSource === 'astra' || c.pattern === 'astra';
  }
  return { fields, groups, modes, preset, normalize, signature, needsAstra };
})();
