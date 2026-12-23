# SpaceBar

One key. Let go of a star, bend home to the next, and draw a constellation across a living sky.

Play: [zephyrsai.github.io/spacebarv2](https://zephyrsai.github.io/spacebarv2)

## How to fly

- **Press** to let go of a star. The dots show where you would go.
- **Keep holding** to bend towards the next star. Bending spends *light*, the bar at the bottom.
- Fly straight through a star's **heart** to earn light and raise your **flow**. Flow multiplies everything.
- The ring burns down behind you. Leave before it is gone, or your flow halves.
- A heart with the bar full ignites **Nova**: double points and free bending.
- Miss, and an **echo** rewinds you. Nothing rewinds a black hole.

A new region every twelve stars: planets that bend your path, stars that drift, belts, pulsars, black holes, then all of them together. Golden embers are worth triple. Shimmering stars grant a wish.

| Mode | |
| --- | --- |
| Drift | How far can you go? |
| Daily | One sky a day, the same for everyone, with your own ghost to race |
| Rush | Sixty seconds. Hearts buy time |
| Zen | No score, no end |

Every run folds into a named constellation. The best are kept in your Atlas, where you can play them back as a melody or share them as a picture. Goals, ranks and comets carry on between runs. Stardust is earned by playing; there is nothing to buy.

## Controls

| | |
| --- | --- |
| Fly | `Space`, `Enter`, click, touch or any gamepad button |
| Pause | `Esc` or `P` |
| Restart | `R` |
| Full screen | `F` (also starts by itself; turn it off in Settings) |
| Mute | `M` |

Needs a browser with WebGL 2: any current Chrome, Edge, Safari or Firefox. It installs as an app and works offline.

## How it stays light

- The sky is a real fluid simulation, solved on the GPU on a grid 128 cells across and stretched smoothly over the screen. The comet stirs it.
- Everything else is one batch of instanced shapes, one ribbon and 9,000 grains of dust that never leave the GPU.
- The simulation runs at a fixed 120 steps a second, apart from the picture, so it plays the same on any display.
- Resolution drops by itself if a machine cannot keep up. Paused means no drawing at all.
- Music and sound are generated. There are no assets and no dependencies.

## Working on it

The game is written in `src/` and joined into one self-contained `index.html`.

```
npm run build     # writes index.html and sw.js
npm test          # rules, progress, every hop solvable, long soaks
npm run balance   # how far players of different skill get
```

| File | |
| --- | --- |
| `src/sim.js`, `src/world.js` | The rules and the course. No drawing, no clock, same result every time |
| `src/view.js`, `src/gl.js`, `src/looks.js` | Camera and effects, shaders, colours |
| `src/audio.js` | Music and sound |
| `src/meta.js`, `src/ui.js` | Progress and saves, screens |
| `src/main.js` | Input, loop, full screen |

Open the page with `?lab` for test tools; `test/lab.js` drives the whole page and checks its layout.

The first version is in the history before 3.0.

## Credit

Made with ❤️ by [ZSai](https://github.com/ZephyrSai) from 🇮🇳

Please fork it and modify it to your heart's content. But please give proper credit. 🫡
