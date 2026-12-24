import { SHIP_LENGTH, SHIP_WIDTH, SHIP_MAX_HP, FUEL_MAX, LIFE_SUPPORT_MAX, UI_MIN_VIEW_WIDTH, UI_MIN_VIEW_HEIGHT } from './constants.js';

// Camera zoom (1.0 = default, lower = zoomed out, higher = zoomed in)
export let zoom = 1.0;
export function setZoom(z) { zoom = Math.max(0.15, Math.min(3.0, z)); }

/** A ship as it starts a game: full tanks, empty hold, no upgrades. */
function freshShip() {
	return {
		x: 0,
		y: 0,
		vx: 0,
		vy: 0,
		angle: -Math.PI / 2,
		angularVel: 0,
		length: SHIP_LENGTH,
		width: SHIP_WIDTH,
		hp: SHIP_MAX_HP,
		maxHp: SHIP_MAX_HP, // raised by hull upgrades, worked out every frame
		fuel: FUEL_MAX,
		lifeSupport: LIFE_SUPPORT_MAX,
		dead: false,
		deathTime: 0,
		deathCause: '',
		refueling: false,
		refuelStations: [], // stations currently pumping fuel into the ship
		insidePlanet: false, // taking damage from a planet
		insideDebris: false, // taking damage from debris or an asteroid
		interacting: false,
		interactStation: null,
		nearStation: null, // closest station (or the ramjet) in docking range
		menuIndex: 0,     // selected menu item index while docked
		menuColumn: 0,    // column of the station menu last selected: 0 ship, 1 station
		science: {},      // { "planetKey": { amount, planetName, planetX, planetY, planetColor, systemSeed } }
		gatheringScience: [], // keys of the science the ship is gathering right now
		minerals: 0,           // total minerals carried
		mineralAccum: 0,       // fraction of a unit gathered but not yet in the hold
		gatheringMinerals: false, // true when near an asteroid/debris collecting minerals
		cargo: [],             // [{ destId, destName, destX, destY, originId, originName, originX, originY, amount }]
		renameStationPending: false,
		stationSubMenu: null,   // category id when a sub-menu is open (e.g. 'cat-upgrades')
		subMenuIndex: 0,        // selected index within the sub-menu
		scienceMenuOpen: false,
		scienceMenuIndex: 0,
		collectScienceMenuOpen: false,
		collectScienceMenuIndex: 0,
		cargoMenuOpen: false,
		cargoMenuIndex: 0,
		// Inventory
		inventoryOpen: false,
		inventoryIndex: 0,      // selected item index in the hold section
		// Upgrades — count of each installed
		upgrades: { hull: 0, cargo: 0, mining: 0, fuel: 0, o2: 0, engine: 0, rcs: 0, autoflip: 0 },
		autoFlipping: false, // true while auto-flip is actively rotating the ship
		autoFlipTarget: null, // the heading auto flip aimed for last frame
		steering: false, // true while dragging a rotation button turns the ship, and after until the turn has stopped
		// Starship components
		starshipComponents: { Structure: false, Collector: false, Engine: false, Shielding: false },
		dockedWithRamjet: false, // true when the ramjet is attached to the ship
		// Station Core
		hasStationCore: false,
		deployConfirm: false,   // true when showing deploy confirmation
		deployMessage: '',      // feedback message (success/failure)
		deployMessageTime: 0,   // time remaining on the message
	};
}

export const ship = freshShip();

/** Universe state as a new game starts: tracks multi-system progression. */
function freshUniverse() {
	return {
		mode: 'local',              // 'local' | 'interstellar'
		homeSystemSeed: null,       // set on game start
		homePresetMap: null,        // preset map name if home is a preset (e.g. 'solar-system')
		currentSystemSeed: null,    // current local system seed
		currentSystemLabel: 'Home',
		interstellarSeed: 0,        // seed for the interstellar star field
		starshipPlaced: false,      // true once ramjet is assembled and placed in world
		starshipX: 0,
		starshipY: 0,
		starshipAngle: 0,
		interstellarX: 0,
		interstellarY: 0,
		interstellarVx: 0,
		interstellarVy: 0,
		interstellarAngle: 0,
		visitedSystems: {},         // { [seed]: { stations: [...] } }
		pickupsTaken: {},           // { [pickupId]: gameTime it was collected } — it respawns after a while
		nearStar: null,             // closest interstellar star in visit range
	};
}

export const universe = freshUniverse();

export function resetUniverse() {
	Object.assign(universe, freshUniverse());
}

/** Seed of the interstellar star field around a home system. */
export function interstellarSeedFor(homeSystemSeed) {
	return (homeSystemSeed * 7 + 13) >>> 0;
}

// Active thruster flags — set in update(), read in draw()
export const thrusters = {
	rearFwd: false, // W — rear thrusters pushing forward
	frontBrk: false, // S — front thrusters pushing backward
	rightL: false, // A — right-side thrusters pushing left
	leftR: false, // D — left-side thrusters pushing right
	rotateCCW: false, // Q
	rotateCW: false, // E
	mainDrive: false, // SPACE
	// X kill — reuses the above flags based on velocity
};

export function resetThrusters() {
	for (const k in thrusters) thrusters[k] = false;
}

// Stations gathering from a planet or asteroid right now: [{ station, body, color }] — set in update(), read in draw()
export const stationCollecting = [];

// The station under the pointer, if clicking it would dock — set in update(), read in draw()
export let hoveredStation = null;

export function setHoveredStation(station) {
	hoveredStation = station;
}

// Explosion particles
export const explosionParts = [];

export let godMode = false;

export function setGodMode(on) {
	godMode = on;
}

export let idealRocketMode = false;

export function setIdealRocketMode(on) {
	idealRocketMode = on;
}

// Camera turns with the ship, so the ship points up. Off: the world keeps a fixed orientation.
export let rotateWithShip = false;

export function setRotateWithShip(on) {
	rotateWithShip = on;
}

// With "Rotate with Ship", the camera eases after the ship's heading. Off: it turns in step with the ship.
export let smoothCamera = true;

export function setSmoothCamera(on) {
	smoothCamera = on;
}

// Size of the HUD and menus chosen in Settings (1 = normal)
export let uiScale = 1;

export function setUiScale(scale) {
	uiScale = Number.isFinite(scale) ? Math.max(0.5, Math.min(3, scale)) : 1;
}

/** The UI scale in use: the chosen one, unless that would make the in-game menus too big for the canvas. */
export function fittedUiScale(canvas) {
	const fit = Math.min(canvas.width / UI_MIN_VIEW_WIDTH, canvas.height / UI_MIN_VIEW_HEIGHT);
	return Math.min(uiScale, Math.max(1, fit));
}

export let menuOpen = false;

export function setMenuOpen(open) {
	menuOpen = open;
}

export let gameTime = 0;

export function advanceGameTime(dt) {
	gameTime += dt;
}

export function setGameTime(t) {
	gameTime = t;
}

export function resetShip() {
	Object.assign(ship, freshShip());
	explosionParts.length = 0;
}

export function resetShipTo(x, y, angle) {
	resetShip();
	ship.x = x;
	ship.y = y;
	ship.angle = angle;
}

export function spawnExplosion() {
	for (let i = 0; i < 60; i++) {
		const a = Math.random() * Math.PI * 2;
		const speed = 30 + Math.random() * 150;
		const hue =
			Math.random() < 0.5
				? `rgb(255,${Math.floor(100 + Math.random() * 155)},${Math.floor(Math.random() * 60)})`
				: `rgb(255,${Math.floor(200 + Math.random() * 55)},${Math.floor(100 + Math.random() * 100)})`;
		explosionParts.push({
			x: ship.x + (Math.random() - 0.5) * ship.length,
			y: ship.y + (Math.random() - 0.5) * ship.width,
			vx: Math.cos(a) * speed + ship.vx * 0.3,
			vy: Math.sin(a) * speed + ship.vy * 0.3,
			size: 2 + Math.random() * 4,
			life: 1.5 + Math.random() * 1.5,
			maxLife: 3,
			color: hue,
		});
	}
	// Add some larger debris chunks
	for (let i = 0; i < 12; i++) {
		const a = Math.random() * Math.PI * 2;
		const speed = 20 + Math.random() * 80;
		explosionParts.push({
			x: ship.x + (Math.random() - 0.5) * ship.length,
			y: ship.y + (Math.random() - 0.5) * ship.width,
			vx: Math.cos(a) * speed + ship.vx * 0.3,
			vy: Math.sin(a) * speed + ship.vy * 0.3,
			size: 3 + Math.random() * 5,
			life: 2 + Math.random() * 2,
			maxLife: 4,
			color: `rgb(${80 + Math.floor(Math.random() * 60)},${80 + Math.floor(Math.random() * 60)},${90 + Math.floor(Math.random() * 60)})`,
			spin: (Math.random() - 0.5) * 8,
			isChunk: true,
		});
	}
}
