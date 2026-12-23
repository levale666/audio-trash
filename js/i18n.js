const OrbitI18n = (() => {
  'use strict';
  let language = 'en';
  const messages = {
    settings: ['Settings', 'Настройки'], close: ['Close', 'Закрыть'], language: ['Language', 'Язык'],
    fullscreen: ['Full screen', 'На весь экран'], exitFullscreen: ['Exit full screen', 'Выйти из полного экрана'],
    fullscreenError: ['Full screen is unavailable. Try the browser full-screen command.', 'Полный экран недоступен. Попробуйте полноэкранный режим браузера.'],
    rideSettings: ['Ride settings', 'Настройки заезда'], mainModes: ['Main ride modes', 'Основные режимы езды'],
    experimentalModes: ['Experimental algorithms', 'Экспериментальные алгоритмы'],
    chooseSong: ['Choose a song', 'Выбрать мелодию'],
    difficulty: ['Difficulty', 'Сложность'], easy: ['Easy', 'Лёгкий'], medium: ['Medium', 'Средний'],
    main: ['Dynamic', 'Основная'], custom: ['Custom builder', 'Конструктор'],
    wide: ['Wide ribbon · 120°', 'Широкая полоса · 120°'], middle: ['Medium ribbon · 80°', 'Средняя полоса · 80°'],
    dynamic: ['Ribbon width follows speed', 'Ширина полосы зависит от скорости'],
    openRide: ['Open ride', 'Открытая поездка'], autopilot: ['Autopilot', 'Автопилот'], turnHints: ['Turn hints', 'Подсказки'],
    mouseSensitivity: ['Mouse sensitivity', 'Чувствительность мыши'],
    shimmerPath: ['Shimmering path', 'Переливающийся путь'], shimmerTube: ['Shimmering tunnel', 'Переливающийся туннель'],
    comet: ['Comet · gradual heating & cooling', 'Комета · плавный нагрев и остывание'],
    cometHelp: ['Stay on the path at high speed to build heat. Leaving the path cools the comet gradually.', 'Держитесь на полосе на высокой скорости, чтобы накапливать нагрев. Вне полосы комета постепенно остывает.'],
    jumpHelp: ['Space jumps to the opposite wall. Score protection applies only to jumps from the path at a planned transfer. Some songs have no suitable transfers. P pauses.', 'Пробел — перелёт на противоположную стенку. Очки в полёте защищены только при прыжке с полосы в момент переноса. На некоторых треках подходящих переносов нет. P — пауза.'],
    jumpAction: ['Space · Jump', 'Пробел · Прыжок'], jump: ['Jump to the opposite wall', 'Прыжок на противоположную стенку'],
    trip: ['Trip level', 'Уровень Trip'], choose: ['Choose audio file', 'Выбрать аудиофайл'], upload: ['Load a song', 'Загрузить песню'],
    modeMain: ['The original music-driven flight and direction changes.', 'Исходный полёт с движением и сменой направлений под музыку.'],
    modeFastTurn: ['The earlier continuous turning model, with musical open sections.', 'Ранняя модель непрерывных поворотов с открытыми участками под музыку.'],
    modeFastSlow: ['An experimental pace model with slower quiet sections and wider hills.', 'Экспериментальная модель с медленными спокойными частями и широкими бугорками.'],
    modeTest: ['The track changes with major transitions in the music.', 'Трасса меняется вместе с крупными переходами в музыке.'],
    modeTestNeon: ['Fly Test 1 with the pulsing tunnel and track colors of Fly Neon.', 'Трасса Fly Test 1 с мерцающим тоннелем и цветами полосы из Fly Neon.'],
    modeS: ['Musical flight with spiral fractals and mandalas.', 'Музыкальный полёт со спиральными фракталами и мандалами.'],
    modeAstra: ['A separate rhythm and melody analysis, with its own tube architecture.', 'Отдельный анализ ритма и мелодии со своей архитектурой трубы.'],
    modeAstraV2: ['Glide with the melody. Feel each drum hit under the ship, then pick up speed and roll as the rhythm builds.', 'Мелодия ведёт трассу вверх и вниз. Отдельные удары ощущаются под кораблём. Когда ритм набирает силу, полёт ускоряется и полоса закручивается.'],
    modeNeon: ['Beat-grid turns, separated melody contour and chorus lifts in a neon tube.', 'Повороты в такт, отделённый контур мелодии и взлёты припевов в неоновом тоннеле.'],
    modeNeonBlev: ['Frozen V0.19c Neon baseline: dense rhythmic bumps, continuous speed and 360° accent spins.', 'Зафиксированный вариант Neon V0.19c: плотные ритмичные кочки, непрерывная скорость и прокручивания на акцентах.'],
    modeNeonD: ['Absolute-tempo speed, wide 3D tunnel curves, speed-scaled bumps/hills/glide and contrastive 360° accent spins.', 'Честная скорость от темпа песни, широкие 3D-виражи трубы, три зоны рельефа (кочки / горки / парение) и контрастное вращение на акцентах.'],
    modeJump: ['Fly Test 1 with opposite-wall transfers on suitable original sections.', 'Fly Test 1 с переносами на противоположную стенку на подходящих исходных участках.'],
    modeCustom: ['Combine existing musical reactions and adjust their parameters.', 'Совмещайте существующие музыкальные реакции и настраивайте их параметры.'],
    legacyRules: ['Rules before 0.18', 'Правила до 0.18'],
    replay: ['Ride again', 'Повторить заезд'], library: ['Library', 'Библиотека'], records: ['Records', 'Рекорды'],
    musicRide: ['MUSIC IN MOTION', 'МУЗЫКАЛЬНАЯ 3D-ГОНКА'], headline: ['FLY WITH', 'ПОЛЁТ'],
    headline2: ['THE RHYTHM.', 'ПО РИТМУ.'],
    intro: ['Your song builds the track. Stay inside the glowing path to score.', 'Ваш трек строит трассу. Держите дрон на светящейся полосе тоннеля, чтобы набирать очки.'],
    idleHint: ['Or drop a file here. Your audio stays on your device.', 'Или перетащите файл сюда. Трек остаётся на вашем устройстве.'],
    or: ['or', 'или'], steer: ['steer around the tube', 'поворот по окружности'],
    mouseHelp: ['· Mouse · click the track', '· Мышь · клик по трассе'],
    inFlight: ['IN FLIGHT', 'В ПОЛЁТЕ'], idle: ['AWAITING SIGNAL', 'ОЖИДАНИЕ СИГНАЛА'], loading: ['ANALYSING SIGNAL', 'АНАЛИЗ СИГНАЛА'],
    paused: ['PAUSED', 'ПАУЗА'], finished: ['RIDE COMPLETE', 'ЗАЕЗД ЗАВЕРШЁН'], autoState: ['AUTOPILOT', 'АВТОПИЛОТ'],
    menu: ['Menu', 'В меню'], exit: ['Exit to menu', 'Выйти в меню'], pause: ['Pause', 'Пауза'], resume: ['Resume', 'Продолжить'],
    space: ['Space', 'пробел'], mouse: ['Mouse steering', 'Управление мышью'], mouseTitle: ['Mouse · Esc to release', 'Мышь · Esc — отпустить'],
    mouseRelease: ['Esc to release the mouse', 'Esc — отпустить мышь'],
    mouseDrag: ['Hold the left button and drag', 'Зажмите левую кнопку и ведите мышь'],
    replace: ['Choose another audio file', 'Выбрать другой аудиофайл'], left: ['Turn left', 'Поворот влево'], right: ['Turn right', 'Поворот вправо'],
    controls: ['Controls', 'Управление'], playback: ['Song playback', 'Воспроизведение трека'], drop: ['Drop audio here', 'Перетащите аудиофайл сюда'],
    score: ['SCORE', 'ОЧКИ'], points: ['{value} points', '{value} очков'], result: ['RIDE RESULT', 'РЕЗУЛЬТАТ ЗАЕЗДА'],
    accuracy: ['TIME INSIDE THE PATH', 'ВРЕМЯ НА ПОЛОСЕ'],
    first: ['First ride with this setup', 'Первый заезд с этими настройками'], previous: ['Previous ride {value}', 'Прошлый заезд {value}'],
    best: ['Personal best {value}', 'Личный рекорд {value}'], improved: [' · improved', ' · обновлён'],
    manualRecords: ['Manual rides count towards records.', 'В рекорды идут ручные заезды.'],
    saving: ['Saving result…', 'Сохраняем результат…'], memoryResult: ['Result is available until this tab closes.', 'Результат доступен до закрытия вкладки.'],
    log: ['FLIGHT LOG', 'БОРТОВОЙ ЖУРНАЛ'], emptyRecords: ['Complete a ride to record your result.', 'Завершите заезд, чтобы здесь появился результат.'],
    recordList: ['Best results by song', 'Лучшие результаты по трекам'], libraryList: ['Library songs', 'Треки библиотеки'],
    musicLibrary: ['MUSIC FOR THE JOURNEY', 'МУЗЫКА ДЛЯ ПОЛЁТА'],
    medalScale: ['Diamond 100% · Platinum 95% · Gold 80% · Silver 60% · Copper 40% · Wood below 40%', 'Диаманд 100% · Платина 95% · Золото 80% · Серебро 60% · Медь 40% · Дерево ниже 40%'],
    diamond: ['Diamond', 'Диаманд'], platinum: ['Platinum', 'Платина'], gold: ['Gold', 'Золото'],
    silver: ['Silver', 'Серебро'], copper: ['Copper', 'Медь'], wood: ['Wood', 'Дерево'], percentagePoints: ['pp', 'п. п.'],
    analysing: ['Analysing song…', 'Анализ трека…'], reading: ['Reading audio…', 'Читаем аудиофайл…'],
    analysis: ['Analysing rhythm and energy…', 'Анализ ритма и энергии…'], progress: ['Analysing rhythm and energy · {value}%', 'Анализ ритма и энергии · {value}%'],
    analysisAstra: ['Analysing Astra rhythm and melody…', 'Анализ ритма и мелодии Astra…'],
    analysisAstraV2: ['Analysing hits, melody and transitions for Fly Astra v2…', 'Анализ ударов, мелодии и переходов для Fly Astra v2…'],
    analysisNeon: ['Analysing Neon beats and melody…', 'Анализ тактов и мелодии Neon…'],
    preparingVisuals: ['Preparing fractal patterns…', 'Подготовка фрактальных узоров…'],
    graphicsLost: ['GRAPHICS PAUSED', 'ГРАФИКА ПРИОСТАНОВЛЕНА'], graphicsRestored: ['GRAPHICS RESTORED · PAUSED', 'ГРАФИКА ВОССТАНОВЛЕНА · ПАУЗА'],
    invalidFile: ['Choose a non-empty audio file.', 'Выберите непустой аудиофайл.'], chooseState: ['CHOOSE AUDIO', 'ВЫБЕРИТЕ АУДИО'],
    decodeError: ['This browser cannot decode the audio file. Choose another file.', 'Браузер не смог прочитать аудиофайл. Выберите другой файл.'],
    analysisError: ['Cannot analyse this song. Try another audio file.', 'Не удалось проанализировать трек. Попробуйте другой аудиофайл.'],
    audioError: ['Web Audio is unavailable in this browser.', 'В этом браузере недоступен Web Audio.'],
    audioUnavailable: ['AUDIO UNAVAILABLE', 'ЗВУК НЕДОСТУПЕН'], fileError: ['Cannot open this song.', 'Не удалось открыть трек.'],
    webglError: ['This game requires a browser with WebGL 2 support.', 'Для полёта нужен браузер с поддержкой WebGL 2.'],
    astraError: ['Reload the song to use Fly Astra.', 'Для Fly Astra нужно заново загрузить трек.'],
    neonError: ['Reload the song to use Fly Neon.', 'Для Fly Neon нужно заново загрузить трек.'],
    checkingLibrary: ['Checking library…', 'Проверяем библиотеку…'], loadingSong: ['Loading “{title}”…', 'Загружаем «{title}»…'],
    libraryError: ['Song could not load. Try again.', 'Трек не загрузился. Попробуйте ещё раз.'],
    libraryLocal: ['The library is available on the website or a local HTTP server.', 'Библиотека доступна на сайте или через локальный HTTP-сервер.'],
    selectSong: ['Choose a song to ride.', 'Выберите трек для заезда.'], emptyLibrary: ['No songs have been added yet.', 'Треки пока не добавлены.'],
    warningTitle: ['Flashing lights & moving patterns', 'Мигающий свет и движущиеся узоры'],
    warningBody: ['This game contains flashing lights, changing patterns and intense motion. These may trigger seizures or discomfort, including in people without a known history of epilepsy. If you have a history of seizures or photosensitivity, consult a doctor before playing. Stop immediately if you feel dizzy, develop vision changes or experience involuntary movements.', 'Игра содержит мигающий свет, меняющиеся узоры и интенсивное движение. Они могут вызвать приступ или недомогание, в том числе у людей без известной эпилепсии. При эпилепсии или светочувствительности проконсультируйтесь с врачом перед игрой. Немедленно прекратите игру при головокружении, нарушениях зрения или непроизвольных движениях.'],
    warningConfirm: ['I have read and understood this warning.', 'Я прочитал(а) и понял(а) предупреждение.'],
    continue: ['Continue', 'Продолжить'], preset: ['Starting preset', 'Исходный профиль'], edited: ['Custom', 'Custom'],
    builder: ['Advanced ride builder', 'Продвинутый конструктор трассы'],
    builderHelp: ['Choose a starting preset, then combine reactions and adjust their values. A source selection replaces that reaction. Independent layers can be combined. Dimmed values belong to another source. Changes apply to your next ride.', 'Выберите исходный профиль, затем сочетайте реакции и меняйте значения. Выбор источника замещает соответствующую реакцию. Независимые слои можно совмещать. Затемнённые значения относятся к другому источнику. Изменения действуют со следующего заезда.'],
    resetProfile: ['Reset to preset', 'Сбросить к профилю'], export: ['Export profile', 'Экспорт профиля'],
    import: ['Import profile', 'Импорт профиля'], importError: ['Invalid profile file.', 'Неверный файл профиля.'],
    profileLoaded: ['Profile imported.', 'Профиль импортирован.'], customTag: ['Custom · {name}', 'Custom · {name}'],
    fromPreset: ['Based on {name}', 'На основе {name}'], search: ['Find a parameter', 'Найти параметр']
  };
  function t(key, values = {}) {
    const entry = messages[key] ?? key;
    let text = Array.isArray(entry) ? entry[language === 'ru' ? 1 : 0] : entry;
    for (const [name, value] of Object.entries(values)) text = text.replaceAll('{' + name + '}', String(value));
    return text;
  }
  function apply(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(node => { node.textContent = t(node.dataset.i18n); });
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      root.querySelectorAll('[data-i18n-' + attr + ']').forEach(node => node.setAttribute(attr, t(node.getAttribute('data-i18n-' + attr))));
    }
  }
  function set(next) {
    language = next === 'ru' ? 'ru' : 'en';
    document.documentElement.lang = language;
    apply();
    document.dispatchEvent(new Event('languagechange'));
  }
  const locale = () => language === 'ru' ? 'ru-RU' : 'en-US';
  const number = (value, options) => new Intl.NumberFormat(locale(), options).format(value);
  return { t, set, apply, number, locale, has: key => Object.hasOwn(messages, key), get language() { return language; } };
})();
