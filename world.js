import {
	CHUNK_SIZE,
	GRAVITY_RANGE_MULT, GRAVITY_STRENGTH, MAX_GRAVITY_RANGE,
	STAR_FIELD,
	CLOUD_FIELD,
	CLOUD_COUNT,
	CLOUD_HUES,
	INTERSTELLAR_CHUNK_SIZE, INTERSTELLAR_STAR_DENSITY,
	SYSTEM_RADIUS, SYSTEM_MAX_COMPANION_STARS,
	SYSTEM_COMPANION_MIN_DIST, SYSTEM_COMPANION_MAX_DIST,
	MINERAL_PICKUP_RESPAWN, MINERAL_PICKUP_PRESET_MARGIN,
} from './constants.js';
import { universe, zoom, gameTime } from './state.js';
import { generateAsteroid } from './objects/asteroid.js';
import { generatePlanet } from './objects/planet.js';
import { generateStation, registerStationName, stationId } from './objects/station.js';
import { generateDebris } from './objects/debris.js';
import { generateStarship } from './objects/starship.js';
import { generateMineralPickups } from './objects/pickup.js';
import { viewHalfExtent } from './camera.js';
import {
	loadPresetMap, getPresetChunkObjects,
	presetSpawn, activePreset, presetName, presetExtent, addPresetObject, removePresetStarships, getAllPresetStations,
} from './preset-map.js';

// Seeded RNG for deterministic procedural generation
export function mulberry32(seed) {
	return function () {
		seed |= 0;
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// World mode: 'procedural' or 'preset'
export let worldMode = 'procedural';

// World seed from URL parameter, default to random
const urlParams = new URLSearchParams(window.location.search);
export let WORLD_SEED = urlParams.has('seed')
	? parseInt(urlParams.get('seed'), 10) || 0
	: Math.floor(Math.random() * 2147483647);

// A ?map= or ?seed= link opens the New Game menu with that world filled in
export const initialMap = urlParams.get('map') || null;
export const hasInitialSeed = urlParams.has('seed');

// Stars in multiple parallax layers
export const starLayers = [
	{ parallax: 0.05, count: 3000, maxSize: 0.8, maxBright: 0.3 },
	{ parallax: 0.15, count: 2500, maxSize: 1.0, maxBright: 0.5 },
	{ parallax: 0.3, count: 2000, maxSize: 1.5, maxBright: 0.7 },
	{ parallax: 0.5, count: 1000, maxSize: 2.0, maxBright: 0.9 },
	{ parallax: 0.7, count: 400, maxSize: 2.5, maxBright: 1.0 },
];

// Space clouds — dim nebula blobs at the deepest parallax layer
export const clouds = [];

function generateBackdrop() {
	for (const layer of starLayers) {
		layer.stars = [];
		for (let i = 0; i < layer.count; i++) {
			layer.stars.push({
				x: Math.random() * STAR_FIELD - STAR_FIELD / 2,
				y: Math.random() * STAR_FIELD - STAR_FIELD / 2,
				size: Math.random() * layer.maxSize + 0.3,
				brightness: Math.random() * layer.maxBright + 0.1,
			});
		}
	}

	clouds.length = 0;
	const cloudRng = mulberry32(WORLD_SEED ^ 0xdeadbeef);
	for (let i = 0; i < CLOUD_COUNT; i++) {
		const h = CLOUD_HUES[Math.floor(cloudRng() * CLOUD_HUES.length)];
		clouds.push({
			x: cloudRng() * CLOUD_FIELD - CLOUD_FIELD / 2,
			y: cloudRng() * CLOUD_FIELD - CLOUD_FIELD / 2,
			radius: 300 + cloudRng() * 400,
			color: h,
			alpha: 1,
			blobs: Array.from({ length: 3 + Math.floor(cloudRng() * 4) }, () => ({
				ox: (cloudRng() - 0.5) * 250,
				oy: (cloudRng() - 0.5) * 250,
				r: 100 + cloudRng() * 200,
			})),
		});
	}
}
generateBackdrop();

export function resetWorld(seed) {
	worldMode = 'procedural';
	WORLD_SEED = seed;
	clearChunks();
	generateBackdrop();
}

export async function resetWorldPreset(mapName) {
	await loadPresetMap(mapName);
	worldMode = 'preset';
	generateBackdrop();
}

export { presetSpawn, activePreset, presetName };

// Generate a chunk of space objects for a given grid cell
const chunkCache = {};

function clearChunks() {
	for (const key in chunkCache) delete chunkCache[key];
	for (const key in pickupCache) delete pickupCache[key];
	systemStations = null;
}

// ── Star System Layout ─────────────────────────────────────
// Generated once per seed — describes star positions for the current system.
let systemLayout = null;
let systemLayoutSeed = null;

function getSystemLayout() {
	if (systemLayoutSeed === WORLD_SEED && systemLayout) return systemLayout;
	const rng = mulberry32(WORLD_SEED ^ 0xABCD1234);

	const stars = [{ x: 0, y: 0, radius: 100 + rng() * 60 }]; // primary star at origin

	// Companion stars
	const companionCount = Math.floor(rng() * (SYSTEM_MAX_COMPANION_STARS + 1));
	for (let i = 0; i < companionCount; i++) {
		const dist = SYSTEM_COMPANION_MIN_DIST + rng() * (SYSTEM_COMPANION_MAX_DIST - SYSTEM_COMPANION_MIN_DIST);
		const angle = rng() * Math.PI * 2;
		stars.push({
			x: Math.cos(angle) * dist,
			y: Math.sin(angle) * dist,
			radius: 40 + rng() * 40,
		});
	}

	systemLayout = { stars, radius: SYSTEM_RADIUS };
	systemLayoutSeed = WORLD_SEED;
	return systemLayout;
}

/** Every object in the chunks that overlap the box reaching `halfW` and `halfH` from (x, y), mineral pickups included. */
export function objectsNear(x, y, halfW, halfH = halfW) {
	return chunkObjectsNear(x, y, halfW, halfH, true);
}

function chunkObjectsNear(x, y, halfW, halfH, withPickups) {
	const minCX = Math.floor((x - halfW) / CHUNK_SIZE);
	const maxCX = Math.floor((x + halfW) / CHUNK_SIZE);
	const minCY = Math.floor((y - halfH) / CHUNK_SIZE);
	const maxCY = Math.floor((y + halfH) / CHUNK_SIZE);
	const objects = [];
	for (let cx = minCX; cx <= maxCX; cx++) {
		for (let cy = minCY; cy <= maxCY; cy++) {
			objects.push(...generateChunk(cx, cy));
			if (withPickups) {
				for (const p of chunkPickups(cx, cy)) if (!isPickupTaken(p)) objects.push(p);
			}
		}
	}
	return objects;
}

// ── Mineral pickups ────────────────────────────────────────
// Kept apart from the chunks' other objects, so adding them changes nothing that existing seeds generate.

const pickupCache = {};

/** Names the current system, in pickup ids and seeds. */
function worldKey() {
	return worldMode === 'preset' ? `preset-${activePreset}` : `seed-${WORLD_SEED}`;
}

function hashString(str) {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
	return h >>> 0;
}

/** Whether a pickup can sit at (x, y): inside the system, and in open space away from planets and rocks. */
function isOpenSpace(x, y) {
	if (worldMode === 'preset') {
		if (Math.hypot(x, y) > presetExtent + MINERAL_PICKUP_PRESET_MARGIN) return false;
	} else {
		const { stars, radius } = getSystemLayout();
		if (!stars.some(star => Math.hypot(x - star.x, y - star.y) < radius)) return false;
	}
	return !chunkObjectsNear(x, y, MAX_GRAVITY_RANGE, MAX_GRAVITY_RANGE, false).some((obj) => {
		const dist = Math.hypot(obj.x - x, obj.y - y);
		if (obj.type === 'planet') return dist < obj.radius * GRAVITY_RANGE_MULT;
		if (obj.type === 'asteroid') return dist < obj.radius + 60;
		if (obj.type === 'station') return dist < 150;
		if (obj.type === 'debris') return dist < 100;
		return false;
	});
}

function chunkPickups(cx, cy) {
	const prefix = worldKey();
	const key = `${prefix}:${cx},${cy}`;
	if (!pickupCache[key]) {
		const rng = mulberry32((cx * 83492791) ^ (cy * 2654435761) ^ hashString(prefix));
		pickupCache[key] = generateMineralPickups(rng, cx, cy, CHUNK_SIZE, prefix, isOpenSpace);
	}
	return pickupCache[key];
}

function isPickupTaken(pickup) {
	const taken = universe.pickupsTaken && universe.pickupsTaken[pickup.id];
	return taken != null && gameTime - taken < MINERAL_PICKUP_RESPAWN;
}

/** Take some or all of a pickup. Once it is empty it is gone until it respawns. */
export function takeFromPickup(pickup, amount) {
	pickup.amount -= amount;
	if (pickup.amount > 0) return;
	if (!universe.pickupsTaken) universe.pickupsTaken = {};
	// Forget pickups that have come back, so the save doesn't keep growing
	for (const id in universe.pickupsTaken) {
		if (gameTime - universe.pickupsTaken[id] >= MINERAL_PICKUP_RESPAWN) delete universe.pickupsTaken[id];
	}
	universe.pickupsTaken[pickup.id] = gameTime;
	// It comes back full
	delete pickupCache[pickup.id.slice(0, pickup.id.lastIndexOf(':'))];
}

/** Acceleration at (x, y) from the planets whose gravity field reaches it. */
export function gravityAt(x, y, planets) {
	let ax = 0;
	let ay = 0;
	for (const planet of planets) {
		const dx = planet.x - x;
		const dy = planet.y - y;
		const distSq = dx * dx + dy * dy;
		const dist = Math.sqrt(distSq);
		if (dist < 5 || dist > planet.radius * GRAVITY_RANGE_MULT) continue;
		// Gravitational strength scales with planet radius (mass ~ r²)
		const force = (planet.radius * planet.radius * GRAVITY_STRENGTH) / distSq;
		ax += (dx / dist) * force;
		ay += (dy / dist) * force;
	}
	return { ax, ay };
}

/** Return the first planet or star whose gravity field contains (x, y), or null. */
function gravityFieldAt(x, y) {
	for (const obj of objectsNear(x, y, MAX_GRAVITY_RANGE)) {
		if (obj.type !== 'planet') continue;
		const range = obj.radius * GRAVITY_RANGE_MULT;
		if (Math.hypot(obj.x - x, obj.y - y) <= range) return { x: obj.x, y: obj.y, range };
	}
	return null;
}

/** Get a safe spawn position: the first point on the +X axis outside every gravity field. */
export function getSystemSpawn() {
	if (worldMode === 'preset') return presetSpawn;
	let spawnX = 0;
	let field;
	while ((field = gravityFieldAt(spawnX, 0))) {
		// Jump to where this field's edge crosses the X axis on the far side. Fields can
		// overlap, so the new point is checked again; the +1 steps just past the edge.
		spawnX = field.x + Math.sqrt(field.range * field.range - field.y * field.y) + 1;
	}
	return { x: spawnX, y: 0, angle: -Math.PI / 2 };
}

/** Get the system layout (exported for rendering the boundary). */
export function getCurrentSystemLayout() {
	if (worldMode === 'preset') return null;
	return getSystemLayout();
}

export function generateChunk(cx, cy) {
	if (worldMode === 'preset') {
		return getPresetChunkObjects(cx, cy);
	}

	const key = cx + ',' + cy;
	if (chunkCache[key]) return chunkCache[key];

	const rng = mulberry32((cx * 73856093) ^ (cy * 19349663) ^ WORLD_SEED);
	const objects = [];
	const layout = getSystemLayout();

	// Chunk center
	const chunkCenterX = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
	const chunkCenterY = cy * CHUNK_SIZE + CHUNK_SIZE / 2;

	// Distance from chunk center to nearest star
	// (Not Math.hypot, which can round differently and so change what existing seeds generate)
	let nearestStarDist = Infinity;
	for (const star of layout.stars) {
		const dx = chunkCenterX - star.x;
		const dy = chunkCenterY - star.y;
		nearestStarDist = Math.min(nearestStarDist, Math.sqrt(dx * dx + dy * dy));
	}

	// Outside system boundary — no objects
	if (nearestStarDist > layout.radius) {
		chunkCache[key] = objects;
		return objects;
	}

	// Density falls off with distance from nearest star
	// density: 1.0 at star surface, ~0.1 at system edge
	const densityFactor = Math.max(0.05, 1 - (nearestStarDist / layout.radius) * 0.9);
	const maxObjects = Math.floor(rng() * 4 * densityFactor) + (densityFactor > 0.3 ? 1 : 0);

	// Generate system stars in this chunk (if they fall here)
	layout.stars.forEach((star, i) => {
		if (Math.floor(star.x / CHUNK_SIZE) !== cx || Math.floor(star.y / CHUNK_SIZE) !== cy) return;
		// The star is a large hot planet (rendered distinctively)
		rng(); // formerly the brightness, which nothing uses; still taken so existing seeds keep their worlds
		objects.push({
			type: 'planet',
			x: star.x,
			y: star.y,
			radius: star.radius,
			color1: `rgb(255,${200 + Math.floor(rng() * 55)},${80 + Math.floor(rng() * 80)})`,
			color2: `rgb(${200 + Math.floor(rng() * 55)},${140 + Math.floor(rng() * 60)},${20 + Math.floor(rng() * 40)})`,
			rings: false,
			angle: 0,
			name: i === 0 ? 'Primary' : `Companion ${i}`,
			isStar: true,
		});
	});

	// Only the home system has stations; elsewhere the player builds their own
	const hasStations = !universe.homeSystemSeed || WORLD_SEED === universe.homeSystemSeed;
	for (let i = 0; i < maxObjects; i++) {
		const type = rng();
		const wx = cx * CHUNK_SIZE + rng() * CHUNK_SIZE;
		const wy = cy * CHUNK_SIZE + rng() * CHUNK_SIZE;
		const angle = rng() * Math.PI * 2;

		// Don't place objects on top of system stars
		const onStar = layout.stars.some((star) => {
			const dx = wx - star.x;
			const dy = wy - star.y;
			return Math.sqrt(dx * dx + dy * dy) < star.radius * 2;
		});
		if (onStar) continue;

		if (type < 0.5) {
			objects.push(generateAsteroid(rng, wx, wy, angle));
		} else if (type < 0.7) {
			objects.push(generatePlanet(rng, wx, wy, angle));
		} else if (type < 0.85) {
			objects.push(hasStations ? generateStation(rng, wx, wy, angle) : generateAsteroid(rng, wx, wy, angle));
		} else {
			objects.push(generateDebris(rng, wx, wy));
		}
	}

	chunkCache[key] = objects;
	return objects;
}

/** Get all stations from the current world. Used for save game. */
export function getAllCachedStations() {
	if (worldMode === 'preset') {
		return getAllPresetStations();
	}
	const stations = [];
	for (const key in chunkCache) {
		for (const obj of chunkCache[key]) {
			if (obj.type === 'station') stations.push(obj);
		}
	}
	return stations;
}

// Every station in the current procedural system, or null when it has to be collected again
let systemStations = null;

/** Every station in the current system, including parts of it the ship has not been near yet. */
export function getSystemStations() {
	if (worldMode === 'preset') return getAllPresetStations();
	if (!systemStations) {
		// Chunks are filled only within the system radius of a star
		const { stars, radius } = getSystemLayout();
		const half = radius + Math.max(...stars.map(s => Math.hypot(s.x, s.y)));
		chunkObjectsNear(0, 0, half, half, false);
		systemStations = getAllCachedStations();
	}
	return systemStations;
}

// ── Saving stations ────────────────────────────────────────

/** What is kept of a station in a save: its progress, and for a station the player built, how to draw it. */
export function serializeStation(s) {
	return {
		id: s.id, x: s.x, y: s.y, name: s.name, basePrefix: s.basePrefix,
		level: s.level, storedResearch: s.storedResearch, storedMinerals: s.storedMinerals,
		coresAvailable: s.coresAvailable || 0,
		componentSold: s.componentSold || false,
		availableCargo: s.availableCargo || [],
		lastCargoGenTime: s.lastCargoGenTime ?? -9999,
		science: s.science || {},
		isDynamic: s.isDynamic || false,
		onAsteroid: s.onAsteroid || null,
		minedMinerals: s.minedMinerals || 0,
		baseSize: s.baseSize, baseColor: s.baseColor,
		angle: s.angle, spin: s.spin, color: s.color,
	};
}

/** The progress of a saved station, to lay over the station as generated. */
function savedStationState(saved) {
	return {
		id: saved.id || stationId(saved.x, saved.y),
		name: saved.name,
		level: saved.level,
		storedResearch: saved.storedResearch ?? saved.storedScience ?? 0, // older saves stored research as science
		storedMinerals: saved.storedMinerals,
		coresAvailable: saved.coresAvailable || 0,
		componentSold: saved.componentSold || false,
		science: saved.science || {},
		availableCargo: saved.availableCargo || [],
		lastCargoGenTime: saved.lastCargoGenTime ?? -9999,
		onAsteroid: saved.onAsteroid || null,
		minedMinerals: saved.minedMinerals || 0,
	};
}

/** Put saved stations back in the current world: rebuild the ones the player built, update the rest. */
export function restoreStations(savedStations = []) {
	for (const saved of savedStations) {
		const state = savedStationState(saved);
		// So cargo bound for it shows its name before the station is generated again
		registerStationName(state);
		if (saved.isDynamic) {
			addObjectToWorld({
				type: 'station',
				x: saved.x, y: saved.y,
				baseSize: saved.baseSize, size: saved.baseSize,
				angle: saved.angle, spin: saved.spin,
				baseColor: saved.baseColor, color: saved.color,
				basePrefix: saved.basePrefix,
				isDynamic: true,
				...state,
			});
			continue;
		}
		// Find the matching station by id or position
		const station = generateChunk(Math.floor(saved.x / CHUNK_SIZE), Math.floor(saved.y / CHUNK_SIZE)).find(obj =>
			obj.type === 'station' && (obj.id === state.id || (Math.abs(obj.x - saved.x) < 1 && Math.abs(obj.y - saved.y) < 1)));
		if (station) Object.assign(station, state);
	}
}

// ── Interstellar ───────────────────────────────────────────

const interstellarChunkCache = {};

const STAR_PREFIXES = ['Alpha','Beta','Gamma','Delta','Epsilon','Zeta','Theta','Kappa','Lambda','Sigma','Tau','Omega','Proxima','Barnard','Luyten','Kapteyn','Lacaille','Groombridge','Kruger','Ross','Wolf','Lalande','Gliese','Kepler','Trappist','Vega','Altair','Fomalhaut','Pollux','Arcturus','Deneb','Rigel','Spica','Antares','Aldebaran','Regulus','Canopus','Achernar','Betelgeuse','Sirius'];
const STAR_SUFFIXES = ['','I','II','III','IV','V','VI','VII','VIII','IX','X','Prime','Minor','Major'];
const SPECTRAL_COLORS = [
	{ color1: 'rgb(255,220,180)', color2: 'rgb(255,180,100)' }, // G (yellow)
	{ color1: 'rgb(255,200,150)', color2: 'rgb(255,150,80)' },  // K (orange)
	{ color1: 'rgb(255,140,100)', color2: 'rgb(200,80,40)' },   // M (red)
	{ color1: 'rgb(200,220,255)', color2: 'rgb(150,180,255)' }, // A (white-blue)
	{ color1: 'rgb(180,200,255)', color2: 'rgb(120,150,255)' }, // B (blue)
	{ color1: 'rgb(255,255,230)', color2: 'rgb(255,240,180)' }, // F (yellow-white)
];

function generateInterstellarChunk(cx, cy) {
	// The seed is part of the key because another game has other stars
	const key = `${universe.interstellarSeed}:${cx},${cy}`;
	if (interstellarChunkCache[key]) return interstellarChunkCache[key];

	const rng = mulberry32((cx * 73856093) ^ (cy * 19349663) ^ (universe.interstellarSeed || 42));
	const objects = [];

	if (rng() < INTERSTELLAR_STAR_DENSITY) {
		const wx = cx * INTERSTELLAR_CHUNK_SIZE + rng() * INTERSTELLAR_CHUNK_SIZE;
		const wy = cy * INTERSTELLAR_CHUNK_SIZE + rng() * INTERSTELLAR_CHUNK_SIZE;
		const radius = 5 + rng() * 10;
		const spectral = SPECTRAL_COLORS[Math.floor(rng() * SPECTRAL_COLORS.length)];
		const prefix = STAR_PREFIXES[Math.floor(rng() * STAR_PREFIXES.length)];
		const suffix = STAR_SUFFIXES[Math.floor(rng() * STAR_SUFFIXES.length)];
		objects.push({
			type: 'interstellar-star',
			x: wx, y: wy,
			radius,
			color1: spectral.color1,
			color2: spectral.color2,
			brightness: 0.6 + rng() * 0.4,
			name: suffix ? `${prefix} ${suffix}` : prefix,
			// Deterministic system seed from position
			systemSeed: ((Math.round(wx) * 73856) ^ (Math.round(wy) * 19349)) >>> 0,
		});
	}

	interstellarChunkCache[key] = objects;
	return objects;
}

// Home star — always at interstellar origin
const HOME_STAR = {
	type: 'interstellar-star',
	x: 0, y: 0,
	radius: 12,
	color1: 'rgb(255,230,100)',
	color2: 'rgb(255,200,50)',
	brightness: 1.0,
	name: 'Home',
	systemSeed: 0, // set to homeSystemSeed when used
	isHome: true,
};

/** The home star, and every star in the interstellar chunks that overlap the square reaching `half` from (x, y). */
export function starsNear(x, y, half) {
	HOME_STAR.systemSeed = universe.homeSystemSeed || 0;
	const stars = [HOME_STAR];
	const minCX = Math.floor((x - half) / INTERSTELLAR_CHUNK_SIZE);
	const maxCX = Math.floor((x + half) / INTERSTELLAR_CHUNK_SIZE);
	const minCY = Math.floor((y - half) / INTERSTELLAR_CHUNK_SIZE);
	const maxCY = Math.floor((y + half) / INTERSTELLAR_CHUNK_SIZE);
	for (let cx = minCX; cx <= maxCX; cx++) {
		for (let cy = minCY; cy <= maxCY; cy++) stars.push(...generateInterstellarChunk(cx, cy));
	}
	return stars;
}

/** Get interstellar objects visible on screen. */
export function getInterstellarVisibleObjects(canvas, ship) {
	const half = viewHalfExtent(canvas, zoom) + 200;
	return starsNear(ship.x, ship.y, half).filter(obj =>
		Math.abs(obj.x - ship.x) < half + obj.radius && Math.abs(obj.y - ship.y) < half + obj.radius);
}

/** Save the current system's state to visitedSystems. */
function saveCurrentSystem() {
	if (universe.currentSystemSeed == null) return;
	universe.visitedSystems[universe.currentSystemSeed] = {
		stations: getAllCachedStations().map(serializeStation),
	};
}

/** Enter a star system from interstellar space. The system left behind was saved by switchToInterstellar(). */
export async function switchToSystem(seed, label) {
	// Use the preset loader if returning to a preset home
	if (seed === universe.homeSystemSeed && universe.homePresetMap) {
		await resetWorldPreset(universe.homePresetMap);
	} else {
		resetWorld(seed);
	}
	universe.currentSystemSeed = seed;
	universe.currentSystemLabel = label || (seed === universe.homeSystemSeed ? 'Home' : `System ${seed}`);
	universe.mode = 'local';

	// Restore saved state if previously visited
	const saved = universe.visitedSystems[seed];
	if (saved) restoreStations(saved.stations);
}

/** Put the starship in the world, left where the ship is not carrying it. */
export function placeStarship(x, y, angle) {
	addObjectToWorld(generateStarship(x, y, angle));
	universe.starshipPlaced = true;
	universe.starshipX = x;
	universe.starshipY = y;
	universe.starshipAngle = angle;
}

/** Take the starship out of the world, because the ship is carrying it or it no longer exists. */
export function removeStarships() {
	removePresetStarships();
	for (const key in chunkCache) {
		chunkCache[key] = chunkCache[key].filter(obj => obj.type !== 'starship');
	}
}

/** Switch to interstellar mode. */
export function switchToInterstellar() {
	saveCurrentSystem();
	universe.mode = 'interstellar';
	clearChunks();
}

// Add a dynamically created object into the correct chunk
export function addObjectToWorld(obj) {
	if (worldMode === 'preset') {
		addPresetObject(obj);
	} else {
		// generateChunk makes sure the chunk exists, so the object joins what is generated there
		generateChunk(Math.floor(obj.x / CHUNK_SIZE), Math.floor(obj.y / CHUNK_SIZE)).push(obj);
		systemStations = null;
	}
}

// Collect all visible space objects
export function getVisibleObjects(canvas, ship) {
	const half = viewHalfExtent(canvas, zoom) + 200;
	return objectsNear(ship.x, ship.y, half).filter(obj => {
		const r = obj.radius || obj.size || 60;
		return Math.abs(obj.x - ship.x) < half + r && Math.abs(obj.y - ship.y) < half + r;
	});
}
