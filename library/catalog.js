const OrbitLibrary = (() => {
  'use strict';

  const tracks = [
    { file: '01.mp3', title: 'Skin Again 2', artist: 'levalesongs' },
    { file: '02.mp3', title: 'Sadelora MХ v37', artist: 'levalesongs' },
    { file: '03.mp3', title: 'Hypnotic Arpeggio', artist: 'levalesongs' },
    { file: '04.mp3', title: 'Ascent of the Analog Sky', artist: 'levalesongs' },
    { file: '05.mp3', title: 'I CLICKED AGREE max + var + pers', artist: 'levalesongs' },
    { file: '06.mp3', title: 'shablon 2', artist: 'levalesongs' },
    { file: '07.mp3', title: "WE'LL FIX IT IN THE NEXT RELEASE max + var + pers", artist: 'levalesongs' }
  ];
  const urlFor = track => new URL(`library/${track.file}`, document.baseURI);
  const audioResponse = response => response.ok
    && /^(audio\/|application\/octet-stream\b)/i.test(response.headers.get('content-type') || '');

  function connect(trigger, dialog, activateAudio, loadFile) {
    const list = dialog.querySelector('#libraryList');
    const status = dialog.querySelector('#libraryStatus');
    let request;
    let statusKey = 'selectSong';
    let statusValues = {};
    function message(key, values = {}) {
      statusKey = key;
      statusValues = values;
      status.textContent = OrbitI18n.t(key, values);
    }
    document.addEventListener('languagechange', () => { status.textContent = OrbitI18n.t(statusKey, statusValues); });

    async function play(track, current) {
      const buttons = list.querySelectorAll('button');
      try {
        activateAudio();
        for (const button of buttons) button.disabled = true;
        message('loadingSong', { title: track.title });
        const response = await fetch(urlFor(track), { signal: current.signal });
        if (!audioResponse(response)) throw new Error('missing track');
        const audio = await response.blob();
        if (current.signal.aborted || !dialog.open) return;
        dialog.close();
        await loadFile(new File([audio], `${track.title}.mp3`, { type: 'audio/mpeg' }), track);
      } catch {
        if (current.signal.aborted) return;
        message('libraryError');
        for (const button of buttons) button.disabled = false;
      }
    }

    trigger.addEventListener('click', async () => {
      request?.abort();
      const current = request = new AbortController();
      list.replaceChildren();
      message('checkingLibrary');
      dialog.showModal();
      if (location.protocol === 'file:') {
        message('libraryLocal');
        return;
      }
      const available = await Promise.all(tracks.map(async track => {
        try {
          const response = await fetch(urlFor(track), { method: 'HEAD', cache: 'no-cache', signal: current.signal });
          return audioResponse(response) ? track : null;
        } catch {
          return null;
        }
      }));
      if (current.signal.aborted || !dialog.open) return;
      for (const track of available.filter(Boolean)) {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'library-track';
        button.textContent = track.title;
        button.setAttribute('aria-label', track.artist ? track.title + ' — ' + track.artist : track.title);
        if (track.artist) {
          const artist = document.createElement('small');
          artist.textContent = track.artist;
          button.append(artist);
        }
        button.addEventListener('click', () => play(track, current));
        row.append(button);
        list.append(row);
      }
      message(list.childElementCount ? 'selectSong' : 'emptyLibrary');
    });
    dialog.addEventListener('close', () => { if (!dialog.open) request?.abort(); });
  }

  return { connect };
})();
