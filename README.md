# Mantle

A space sandbox for the browser. Make worlds, let them grow, wreck them, wind the clock back and do it again.

**[Play it](https://m7neeb.github.io/mantle/)** on a computer or a phone. Nothing to install, no account, no ads.

![The Earth with a hurricane off Florida and a tsunami crossing the Atlantic](docs/earth.jpg)

![A mushroom cloud over a city by the sea](docs/city.jpg)

![A planet breaking apart, with the glowing mantle showing between the pieces](docs/break.jpg)

## What you can do

- Start in **our solar system**: the Sun, eight planets, Pluto, twelve moons, two belts of rocks and Halley's Comet. Distances are squeezed so you can see it all, but the order, tilt, climate and maps are the real ones.
- Visit **the Earth** with its real mountains, sea floor, city lights and 242 countries. Every country has its own count of people, taken from what is left of its towns and land, and figures on births, age, income and health. Raise the sea and see who goes under.
- Go **down into a city**. There are 6,486 to choose from, with their real streets, hills and houses. Drop Little Boy, Fat Man, Castle Bravo or the Tsar Bomba on them, each as strong as it was, or send a tornado, a quake or a flood. Smoke rises from the fires, the dust rides the shock wave, and you hear it all later the further away you are.
- Start an **outbreak** and make it cough, fly or hide, before the doctors find a cure. Every country is counted.
- Read the **news** about all of it, with the date of the game.
- Try a **what if**: the rock that ended the dinosaurs, an ice age, Jupiter next door, no Sun at all.
- **Make** planets, stars, black holes, belts, shields and mirrors that catch the light of a star. Everything has gravity, so what you add changes the orbits of the rest.
- **Paint** land, forest, ice and cities, bring a dead world to life, grow it or shrink it. Water, air, heat, spin, tilt, rings and every colour can be changed.
- Let **nature** loose: volcanoes, quakes, tsunamis, hurricanes, a plague, a solar flare, a falling moon, a supernova.
- Use **weapons**: asteroids, lasers, nukes, a war between two countries, invaders you can shoot down, a cut that halves a world, a collapse into a black hole. Or grab a planet and throw it at another one.
- Run time at ten speeds, from a twentieth to 64 times, or go back up to a minute.
- Change the **laws of nature**: gravity for everything at once, collisions, tides and how long debris lasts. Any world can have its orbit made round, turned back or stopped.

Worlds can be saved under a name. The game also remembers where you stopped. Saves stay in your browser.

![A black hole with its bright disc bent around it](docs/hole.jpg)

## How the damage works

Each solid world keeps two maps of its globe on the graphics card: height, heat, soot and cracks in one; forest, cities, ice and sickness in the other. Tools draw into these maps, and a slow pass lets them live on. The ground is pushed in and out by the height map, up to half way to the middle, so a crater is a hole you can look into.

The real worlds start from measured maps. What they were before anything happened stays at hand, so the game can tell a drowned coast from the sea, and a burnt forest from a desert.

## How the cities work

A city is put together in the browser from open maps: pictures from space at four scales, a height map, and the outlines and heights of its houses. Where the map knows few houses, blocks are filled in until there are enough for the people who live there. Without a connection the whole city is made up.

The reach of a bomb follows the usual scaling with the cube root of its strength. People are spread over a grid, most in the middle, so a second bomb only finds who is left. It is an estimate, but Little Boy on Hiroshima comes out near what happened in 1945.

Mantle is fiction, made for fun and to learn from.

## Running it yourself

Needs Node 22 or newer.

```
npm install
npm run dev
```

`npm test` checks the physics, saves and rewinding. `npm run e2e` plays the game in Microsoft Edge (run `npm run build` first). `npm run check` checks the types.

Built with TypeScript, [Three.js](https://threejs.org) and [Svelte](https://svelte.dev). The font is [Archivo](https://github.com/Omnibus-Type/Archivo). The maps come from NASA, Natural Earth, the World Bank, OpenStreetMap, EOX and Solar System Scope, see [the full list](public/maps/SOURCES.md).
