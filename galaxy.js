// The galaxy as seen from inside it: a band of stars across the sky, behind everything else.
// Each is a panorama, images/<name>.jpg, with the band running along the middle. The left and right
// edges must join up, as it repeats sideways, and the top and bottom must fade to black.
// milky-way is a photo; tools/render-galaxies.py makes the others.
import { GALAXY_BRIGHTNESS, GALAXY_PARALLAX, GALAXY_SIZE, GALAXY_TILT } from './constants.js';

const GALAXIES = [
	'milky-way',
	'grand-spiral', 'barred-spiral', 'flocculent-spiral', 'ring',
	'lenticular-low', 'lenticular-high',
	'elliptical-midplane', 'elliptical-elevated', 'elliptical-pole', 'elliptical-dusty',
	'irregular',
];
const PRESET_GALAXIES = {
	'solar-system': 'milky-way',
	'solar-system-moons': 'milky-way',
	'binary-stars': 'ring',
	'nebula-cluster': 'irregular',
	'the-expanse': 'barred-spiral',
	'lagrange-lab': 'elliptical-elevated',
};

/** The galaxy a game takes place in. It follows from the home system, as every star the ship can reach is in the same one. */
export function homeGalaxy(homePresetMap, homeSystemSeed) {
	if (homePresetMap) return PRESET_GALAXIES[homePresetMap] || 'milky-way';
	return GALAXIES[Math.abs(homeSystemSeed) % GALAXIES.length];
}

const images = {}; // by name, so switching back to one doesn't load it again
let current = null;

export function setGalaxy(name) {
	if (!images[name]) {
		images[name] = new Image();
		images[name].src = `images/${name}.jpg`;
	}
	current = images[name];
}
setGalaxy('milky-way'); // for the title screen

/** Draw the galaxy in camera space. It turns with the camera, but is too far away for zoom to change its size. */
export function renderGalaxy(ctx, cx, cy, ship, zoom) {
	if (!current?.naturalWidth) return; // still loading, or missing
	const { width, height } = ctx.canvas;
	const w = Math.max(width, height) * GALAXY_SIZE;
	const h = w * current.naturalHeight / current.naturalWidth;
	const reach = Math.hypot(width, height) / 2; // from the middle of the screen to a corner

	ctx.save();
	ctx.translate(cx, cy);
	ctx.scale(1 / zoom, 1 / zoom);
	ctx.translate(-ship.x * GALAXY_PARALLAX, -ship.y * GALAXY_PARALLAX);
	ctx.rotate(GALAXY_TILT);
	ctx.globalAlpha = GALAXY_BRIGHTNESS;
	// Where the middle of the screen is along the band, to repeat the image across all that's visible
	const along = (ship.x * Math.cos(GALAXY_TILT) + ship.y * Math.sin(GALAXY_TILT)) * GALAXY_PARALLAX;
	const first = Math.floor((along - reach) / w + 0.5);
	const last = Math.floor((along + reach) / w + 0.5);
	// The extra pixel hides the seam between copies
	for (let i = first; i <= last; i++) ctx.drawImage(current, (i - 0.5) * w, -h / 2, w + 1, h);
	ctx.restore();
}
