# AudioTrash

## [▶ Play AudioTrash · Играть в браузере](https://levale666.github.io/audio-trash/)

Fly through a 3D tunnel shaped by your music. Stay on the glowing path to score.

- **Choose a song** starts a ride with one of seven included tracks. **Choose audio file** lets you play your own music. Audio is processed on your device.
- Steer with **A / D**, **← / →** or the mouse. Press **P** to pause.
- Open **Settings** to change language or try **Fly Neon**, **Fly Test 1** and **Fly Test 1+N**.

### Как играть

Нажмите **Choose a song**, чтобы выбрать одну из семи мелодий, или **Choose audio file**, чтобы открыть свой трек. Для русского интерфейса выберите **Русский** в списке **Language** при первом запуске или в **Settings**.

Держитесь на светящейся полосе с помощью **A / D**, **← / →** или мыши. **P** ставит игру на паузу.

### Run locally

The game runs entirely in the browser. GitHub Pages serves the root of `main`, including the JavaScript source, Three.js and music. No build step or external service is required.

From the repository root, run `python -m http.server 8000 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8000/).
