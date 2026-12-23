# outbound

Physics-based space exploration game that runs in your browser. Fly a ship with Newtonian thrusters through procedurally generated or preset star systems, managing fuel and oxygen while you gather science and minerals, haul cargo, and upgrade stations.

Written in plain JavaScript and rendered on an HTML canvas, with no dependencies.

## Build

There is no build step, and nothing to install beyond [Node.js](https://nodejs.org/).

## Run

```sh
node server.js
```

Then open http://localhost:3333.

To use a different port, set `PORT`:

```sh
# macOS / Linux / Git Bash
PORT=8080 node server.js

# PowerShell
$env:PORT = 8080; node server.js
```

Controls are listed in-game under How to Play, in the main menu and the pause menu (`Esc`).

## Credits

Milky Way image: [ESO/S. Brunier](https://www.eso.org/public/images/eso0932a/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cropped, darkened and resized.

The other galaxies in `images/` are rendered by `tools/render-galaxies.py`.
