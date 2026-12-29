# Imperium

**Two sides, one planet. A turn-based strategy game in 3D that runs in your browser.**

<a href="https://www.buymeacoffee.com/jpmoo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="41" width="174"></a>

You hold one city on a planet you cannot see. So does the enemy. Send infantry into the fog, take the unclaimed cities, build armies, aircraft and fleets, and capture every city the enemy holds.

Zoom out to the whole theater under its weather, or in until you can pick out single soldiers and tanks. The fog of war is real fog, rolling back as your forces advance.

![A mushroom cloud over an enemy coast](docs/screenshots/nuclear-strike.jpg)
*A nuclear strike leaves its target, and the land around it, wasteland for good.*

![A carrier, a battleship, destroyers and transports under way together](docs/screenshots/task-force.jpg)
*A task force under way.*

| | |
|---|---|
| ![Tanks and infantry around a port city](docs/screenshots/port-city.jpg) Forces on the move around a port | ![Three tanks, one of them firing](docs/screenshots/tanks-firing.jpg) A tank unit opens fire |
| ![A destroyer on fire, trailing black smoke](docs/screenshots/damaged-destroyer.jpg) A damaged destroyer runs for port | ![The whole theater, half of it under fog](docs/screenshots/map.jpg) The theater on day 100, with the enemy found |

![The start screen](docs/screenshots/start-screen.jpg)
*Choose the climate, the size of the planet and the strength of the enemy.*

## Quick start

1. Download the newest `Imperium` zip from [Releases](https://github.com/jpmoo/imperium/releases), then unpack it. Or `git clone https://github.com/jpmoo/imperium.git`.
2. Start the file for your computer:

| | Start it |
|---|---|
| **Windows** 10 or later | Double-click `start-windows.bat` |
| **Mac** | Double-click `start-mac.command` |
| **Linux** | Run `./start-linux.sh` in a terminal |

The game opens in your browser at http://127.0.0.1:8196/. Leave the window that opened with it alone while you play; close it, or press Ctrl+C in it, to stop. Press **?** in the game for the full rules.

**What gets installed.** The only thing the game needs is [Node.js](https://nodejs.org) 18 or later. If you have it, that copy is used. If not, the start file asks, then downloads it from nodejs.org, checks it, and keeps it in `.node` inside this folder. That needs the internet once; after that the game runs offline. It needs no administrator password and changes nothing else. To remove it all, delete the folder.

**Browser.** Use a current Chrome, Edge, Firefox or Safari with hardware acceleration on. A computer with a weak graphics chip will do better on Menu, Graphics, Low.

**Saved games.** The game saves itself in the browser as you play, for that address: another browser, or another port, has its own. To keep a copy or move a game to another computer, use **Menu, Save to a file**, and **Load a saved game** on the title screen.

### If it does not start

- **Windows says it protected your PC:** click **More info**, then **Run anyway**.
- **Windows says files are missing:** right-click the zip, choose **Extract All**, and start it from the extracted folder.
- **Mac says it cannot be opened or verified:** open **System Settings, Privacy & Security**, and click **Open Anyway**. Or open Terminal, type `sh ` with a space, drag `start-mac.command` onto the window, and press Return.
- **"Permission denied" on Linux or Mac:** run `sh start-linux.sh` or `sh start-mac.command`.
- **The browser does not open:** go to the address shown in the window.
- **The port is taken:** the next free one is used, and the window shows it. To choose one, add it: `./start-linux.sh 9000`.
- **The download fails:** install Node.js yourself from [nodejs.org](https://nodejs.org), then start again.

## How to play

Each city builds one piece at a time. Infantry takes cities, and is spent doing it, so keep it coming. Start by spreading out and taking the unclaimed cities on your continent, build a fighter early to scout, then load a transport and go looking for the next shore.

You see only what is near your own pieces and cities. The rest is under fog, or remembered from when you last passed.

### The pieces

| Piece | Days | What it is for |
|---|---|---|
| **Infantry** | 4 | The only piece that takes cities. Sends out drones to scout or strike |
| **APC** | 6 | Carries two infantry at the speed of a tank |
| **Tank** | 8 | The strongest piece on land. Hits enemies two sectors away |
| **Artillery** | 8 | Shells anything in a sector up to four away, and nothing can fire back |
| **Fighter** | 8 | Scouts, hunts aircraft and strafes cities |
| **Bomber** | 20 | Destroys everything in its target sector, and itself. The blast grows every 100 days |
| **Nuclear bomber** | 60 | Destroys its target and turns that sector and the land around it into wasteland for good |
| **Airlifter** | 14 | Drops infantry, APCs, tanks and artillery by parachute, even into an enemy city |
| **Transport** | 10 | Loads in port, lands troops on any shore |
| **Destroyer** | 8 | Fast, and the only piece that finds submarines |
| **Submarine** | 11 | Unseen, and deadly to ships |
| **Carrier** | 15 | A base at sea for ten fighters |
| **Battleship** | 20 | The heaviest guns afloat |

### The ground

- **High ground** sees farther and attacks harder. It also hides what is behind it.
- **Forest** hides whoever is in it until they fire or you walk into them. Artillery, fighters and bombers can attack a sector where you only suspect an ambush.
- **Cities** fire on enemy aircraft that come close.
- **Stacks:** pieces in the same sector can move together, then split up.
- **Damage** shows: tank units lose tanks, ships smoke, burn and list. End a damaged unit's day in one of your cities (a port, for a ship) and it is fully repaired after 2 days there.

### Climates

| Climate | What it is like |
|---|---|
| **Temperate** | Balanced land and sea with plenty of forest. Heavy rain slows tanks and APCs |
| **Ocean** | Scattered islands. Gales halve the speed of ships |
| **Arid** | Big continents with little cover. The heat cuts how far aircraft can fly |
| **Glacial** | Troops can walk across frozen bays and straits. Blizzards cut everyone's sight |

Planets come in three sizes, and the enemy in 15 levels. Level 8 is an even fight; the only thing the level changes is how fast enemy cities build.

### Controls

| | |
|---|---|
| Left click | Move to or attack a neighboring sector; select a city or piece |
| Right click | Send the current piece there, over as many days as it takes |
| Drag, wheel | Pan and zoom |
| Right drag, **Q** and **E** | Turn and tilt the view |
| **Tab**, **Shift+Tab** | Next or previous piece waiting for orders |
| **A** | List of all units and their orders |
| **Enter** | End the day |
| **?** | Help, with every key and rule |

## For developers

With Node.js installed:

```bash
npm test
```

runs the rules tests.

```bash
node tests/sim.mjs 6 planet temperate 8
```

plays the computer against itself: games, size (`moon`, `planet`, `giant`), world (`temperate`, `ocean`, `arid`, `ice`) and level.

| Where | What |
|---|---|
| `web/js/engine/defs.js` | Every number worth tuning: pieces, costs, worlds, sizes, enemy levels |
| `web/js/engine/game.js` | The rules. No browser code, so tests and simulations run the same game |
| `web/js/engine/ai.js` | The computer opponent |
| `web/js/engine/mapgen.js` | Planets from a seed |
| `web/js/gfx/` | The picture: terrain, farmland and water, volumetric fog of war, contact shading, models (near and far versions), effects, map counters |
| `web/js/gfx/materials.js`, `sky.js`, `weather.js`, `lens.js` | Surface relief, hours of the day, rain and snow, and camera focus and colour |
| `web/js/audio.js` | Every sound, synthesized in the browser; no audio files |
| `web/js/ui.js`, `web/js/main.js` | Panels and controls |
| `start-*`, `tools/`, `serve.mjs` | The start files, what they share, and the local server |
| `web/vendor/` | Three.js, kept in the project so the game needs no network |

The game is plain JavaScript with no build step.

See [docs/DESIGN.md](docs/DESIGN.md) for the design and how it differs from the original.

## Credits

- Deeply inspired by *Strategic Conquest* (Peter Merrill; the 1987 Apple II version by Arthur Britto). Imperium is an independent game with its own code, graphics and names, and is not connected with it.
- [Three.js](https://threejs.org), MIT license ([text](web/vendor/LICENSE)).
- [Saira Semi Condensed](https://fonts.google.com/specimen/Saira+Semi+Condensed), SIL Open Font License ([text](web/fonts/LICENSE)).

## License

Copyright (C) 2026 jpmoo. Imperium is free software under the [GNU General Public License, version 3](LICENSE): you may use, change and share it, and any version you share must come with its source code under the same license. It comes with no warranty. Three.js and the font keep their own licenses, listed above.

## Support

If you enjoy the game, you can buy me a coffee.

<a href="https://www.buymeacoffee.com/jpmoo" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="41" width="174"></a>
