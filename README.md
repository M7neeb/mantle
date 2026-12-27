# Mantle

A space sandbox for the browser. Make worlds, let them grow, wreck them, wind the clock back and do it again.

**[Play it](https://m7neeb.github.io/mantle/)** on a computer or a phone. Nothing to install, no account, no ads.

![A planet breaking apart, with the glowing mantle showing between the pieces](docs/break.jpg)

## What you can do

- **Make** planets, moons, gas giants, stars, black holes and rings. Everything has gravity, so what you add changes the orbits of the rest.
- **Paint** land, sea floor, forest, ice and cities, or heal damage. Water, air, heat, spin and gravity have sliders.
- **Destroy** with asteroids, comets, a laser, nukes, volcanoes, quakes, an ice age, a plague, a core bomb or a supernova. Or grab a planet and throw it at another one.
- Watch what follows. Lava cools, forests come back, cities spread and light up at night, send up rockets and shoot at asteroids. A world that drifts too far from its sun freezes.
- Slow time down, speed it up, or go back up to a minute.

Worlds can be saved under a name. The game also remembers where you stopped. Saves stay in your browser.

![A black hole with its bright disc bent around it](docs/hole.jpg)

## How the damage works

Each solid world keeps two maps of its globe on the graphics card: height, heat, soot and cracks in one; forest, cities, ice and sickness in the other. Tools draw into these maps, and a slow pass lets them live on. The ground is pushed in and out by the height map, up to half way to the middle, so a crater is a hole you can look into.

## Running it yourself

Needs Node 22 or newer.

```
npm install
npm run dev
```

`npm test` checks the physics, saves and rewinding. `npm run e2e` plays the game in Microsoft Edge (run `npm run build` first). `npm run check` checks the types.

Built with TypeScript, [Three.js](https://threejs.org) and [Svelte](https://svelte.dev). The font is [Archivo](https://github.com/Omnibus-Type/Archivo).
