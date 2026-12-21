import { ship, stationCollecting, thrusters, explosionParts, gameTime, menuOpen, godMode, setGodMode, idealRocketMode, setIdealRocketMode, rotateWithShip, setRotateWithShip, smoothCamera, setSmoothCamera, uiScale, setUiScale, fittedUiScale, resetShip, resetShipTo, resetGameTime, setGameTime, universe, resetUniverse, zoom, setZoom } from './state.js';
import {
	CHUNK_SIZE, INTERSTELLAR_CHUNK_SIZE, RESEARCH_DIST_SCALE,
	INTERSTELLAR_STAR_VISIT_RANGE, INTERSTELLAR_STAR_VISIT_MAX_VEL,
} from './constants.js';
import {
	WORLD_SEED, initialMap, hasInitialSeed, starLayers, clouds, generateChunk, getVisibleObjects,
	resetWorld, resetWorldPreset, worldMode, presetSpawn, presetName, activePreset,
	getAllCachedStations, getSystemStations, addObjectToWorld, getInterstellarVisibleObjects, getCurrentSystemLayout,
	getSystemSpawn, savedResearch,
} from './world.js';
import { applyCamera, snapCamera, updateCamera, viewHalfExtent } from './camera.js';
import { update, requestRespawn } from './update.js';
import { justPressed, consumeWheelDelta } from './input.js';
import { newSaveKey, hasSave, readSave, deleteSave, listSaves, mostRecentSave, uniqueSaveName } from './saves.js';
import { openMenu, openPanel, closeMenu, isMenuVisible, onPanelShow, setMenuStatus } from './menu.js';
import { registerStationName, lookupStationName, shipFuelMax, shipO2Max, getUpgradeBonus } from './objects/station.js';
import { generateStarship, renderStarship } from './objects/starship.js';
import { renderShip, renderTrajectory, renderOrbitalVector, renderDamageFlash, renderDamageTint, renderRefuelLines } from './render-ship.js';
import { renderNebulae, renderStars, renderSpaceObjects, renderExplosion } from './render-world.js';
import {
	renderMinimap, renderStationArrows, renderHealthBar, renderFuelBar, renderLifeSupportBar,
	renderGameOver, renderInteractPrompt, renderInteractMenu, renderScienceIndicator,
	renderScienceCounter, renderInventory, renderStationCoreHUD,
} from './render-hud.js';

// --- DOM ---
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const speedEl = document.getElementById('speed');
const seedEl = document.getElementById('seed');
const seedLabelEl = document.getElementById('seed-label');
const hudEl = document.getElementById('hud');
const continueBtn = document.getElementById('continue-btn');
const continueDetail = document.getElementById('continue-detail');
const seedInput = document.getElementById('seed-input');
const seedSection = document.getElementById('seed-section');
const startBtn = document.getElementById('start-btn');
const resumeBtn = document.getElementById('resume-btn');
const saveBtn = document.getElementById('save-btn');
const quitBtn = document.getElementById('quit-btn');
const randomSeedBtn = document.getElementById('random-seed-btn');
const godModeToggle = document.getElementById('god-mode-toggle');
const idealRocketToggle = document.getElementById('ideal-rocket-toggle');
const rotateWithShipToggle = document.getElementById('rotate-with-ship-toggle');
const smoothCameraToggle = document.getElementById('smooth-camera-toggle');
const uiScaleSelect = document.getElementById('ui-scale');
const mapModeSelect = document.getElementById('map-mode');
const saveList = document.getElementById('save-list');
const renameOverlay = document.getElementById('rename-overlay');
const renameInput = document.getElementById('rename-input');
const renameCancelBtn = document.getElementById('rename-cancel-btn');
const renameConfirmBtn = document.getElementById('rename-confirm-btn');
const gameOverEl = document.getElementById('game-over');
const deathCauseEl = document.getElementById('death-cause');
const deathButtons = document.getElementById('death-buttons');
const deathRespawnBtn = document.getElementById('death-respawn-btn');
const deathLoadBtn = document.getElementById('death-load-btn');
const deathStatus = document.getElementById('death-status');

function updateHudLabel() {
	if (worldMode === 'preset') {
		seedLabelEl.textContent = 'Map';
		seedEl.textContent = presetName;
	} else {
		seedLabelEl.textContent = 'Seed';
		seedEl.textContent = WORLD_SEED;
	}
}

function resize() {
	canvas.width = window.innerWidth;
	canvas.height = window.innerHeight;
	document.documentElement.style.setProperty('--ui-scale', fittedUiScale(canvas));
}

/**
 * Draw HUD elements at the UI scale. `draw` gets the screen size and center in scaled units, which
 * replace the real ones inside it.
 */
function drawUi(draw) {
	const ui = fittedUiScale(canvas);
	const screen = { width: canvas.width / ui, height: canvas.height / ui };
	ctx.save();
	ctx.scale(ui, ui);
	draw(screen, screen.width / 2, screen.height / 2, ui);
	ctx.restore();
}
resize();
window.addEventListener('resize', resize);

// --- Game session ---

let inGame = false;    // false on the title screens
let saveKey = null;    // save slot of the current game
let saveName = '';
let busy = false;      // a game is being started or loaded

function randomSeed() {
	return 1 + Math.floor(Math.random() * 2147483646);
}

function enterGame(key, name) {
	saveKey = key;
	saveName = name;
	inGame = true;
	stationCollecting.length = 0; // from the previous game
	snapCamera();
	// A ?seed= or ?map= link has done its job once a game starts
	history.replaceState(null, '', location.pathname);
	hudEl.classList.remove('hidden');
	updateHudLabel();
	closeMenu();
}

async function startNewGame() {
	if (busy) return;
	busy = true;
	try {
		const map = mapModeSelect.value;
		resetUniverse();
		if (map === 'procedural') {
			const rawSeed = seedInput.value.trim();
			const seed = rawSeed === '' ? randomSeed() : (parseInt(rawSeed, 10) || 0);
			// Set before generating anything: only the home system gets stations
			universe.homeSystemSeed = seed;
			resetWorld(seed);
			const spawn = getSystemSpawn();
			resetShipTo(spawn.x, spawn.y, spawn.angle);
		} else {
			await resetWorldPreset(map);
			universe.homeSystemSeed = randomSeed();
			universe.homePresetMap = map;
			resetShipTo(presetSpawn.x, presetSpawn.y, presetSpawn.angle);
		}
		universe.currentSystemSeed = universe.homeSystemSeed;
		universe.interstellarSeed = (universe.homeSystemSeed * 7 + 13) >>> 0;
		resetGameTime();

		const world = map === 'procedural' ? `Seed ${WORLD_SEED}` : mapLabel(map);
		enterGame(newSaveKey(), uniqueSaveName(world, saveTitle));
		autosave();
	} catch (e) {
		setMenuStatus('Could not start game: ' + e.message, 'error');
	} finally {
		busy = false;
	}
}

/** Save before leaving the current game. Returns false if the player chooses to stay. */
function saveBeforeLeaving() {
	// Saving while dead would capture the wreck, so the last save stands
	if (!inGame || ship.dead) return true;
	const error = saveGame();
	return !error || confirm(`Could not save the current game (${error}). Leave it anyway?`);
}

async function loadFromMenu(key) {
	if (busy) return;
	// Reloading the current game means going back to its last save, so don't overwrite that
	if (key !== saveKey && !saveBeforeLeaving()) return;
	const error = await loadGame(key);
	if (error) setMenuStatus('Load failed: ' + error, 'error');
}

function quitToMainMenu() {
	if (busy || !saveBeforeLeaving()) return;
	inGame = false;
	saveKey = null;
	resetShip();
	hudEl.classList.add('hidden');
	openMenu('main');
}

// --- Menu ---

/** Display name of a preset map, taken from the New Game menu. */
function mapLabel(map) {
	const option = [...mapModeSelect.options].find(o => o.value === map);
	return option ? option.textContent : map;
}

/** The map or seed a save was created with. */
function saveWorldLabel(data) {
	if (data.worldMode === 'preset') return mapLabel(data.presetMap);
	const home = data.universe || {};
	// Older versions could save the previous game's universe with another world
	const homeKnown = home.homeSystemSeed != null && home.currentSystemSeed === data.worldSeed;
	if (!homeKnown) return `Seed ${data.worldSeed}`;
	return home.homePresetMap ? mapLabel(home.homePresetMap) : `Seed ${home.homeSystemSeed}`;
}

function saveTitle(data) {
	return data.name || saveWorldLabel(data);
}

function saveDetail(data) {
	const parts = [];
	const world = saveWorldLabel(data);
	if (world !== saveTitle(data)) parts.push(world);
	const minutes = Math.floor((data.gameTime || 0) / 60);
	parts.push(minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m played` : `${minutes}m played`);
	if (data.savedAt) parts.push(new Date(data.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }));
	return parts.join(' \u00b7 ');
}

function updateSeedSectionVisibility() {
	seedSection.style.display = mapModeSelect.value === 'procedural' ? '' : 'none';
}

onPanelShow('main', () => {
	const recent = mostRecentSave();
	continueBtn.classList.toggle('hidden', !recent);
	if (recent) continueDetail.textContent = saveTitle(recent.data);
});

onPanelShow('pause', () => {
	saveBtn.disabled = ship.dead;
	quitBtn.textContent = ship.dead ? 'Quit to Main Menu' : 'Save & Quit to Main Menu';
});

onPanelShow('settings', () => {
	godModeToggle.checked = godMode;
	idealRocketToggle.checked = idealRocketMode;
	rotateWithShipToggle.checked = rotateWithShip;
	smoothCameraToggle.checked = smoothCamera;
	uiScaleSelect.value = uiScale;
});

onPanelShow('new-game', () => {
	seedInput.value = randomSeed();
	updateSeedSectionVisibility();
});

onPanelShow('load', populateSaveList);

continueBtn.addEventListener('click', () => {
	const recent = mostRecentSave();
	if (recent) loadFromMenu(recent.key);
});

startBtn.addEventListener('click', startNewGame);
// keyup, because menu.js keeps keydown events from reaching the input
seedInput.addEventListener('keyup', (e) => {
	if (e.key === 'Enter') startNewGame();
});
resumeBtn.addEventListener('click', closeMenu);
quitBtn.addEventListener('click', quitToMainMenu);

saveBtn.addEventListener('click', () => {
	const error = saveGame();
	if (error) setMenuStatus('Save failed: ' + error, 'error');
	else setMenuStatus('Game saved.');
});

randomSeedBtn.addEventListener('click', () => {
	seedInput.value = randomSeed();
});

mapModeSelect.addEventListener('change', updateSeedSectionVisibility);

// --- Settings (shared by all games) ---

const SETTINGS_KEY = 'space-game-settings';

function loadSettings() {
	try {
		const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
		setGodMode(!!settings.godMode);
		setIdealRocketMode(!!settings.idealRocketMode);
		setRotateWithShip(!!settings.rotateWithShip);
		setSmoothCamera(settings.smoothCamera ?? true);
		setUiScale(settings.uiScale ?? 1);
		resize();
	} catch (e) { /* ignore corrupt settings */ }
}

function saveSettings() {
	setGodMode(godModeToggle.checked);
	setIdealRocketMode(idealRocketToggle.checked);
	setRotateWithShip(rotateWithShipToggle.checked);
	setSmoothCamera(smoothCameraToggle.checked);
	setUiScale(Number(uiScaleSelect.value));
	resize();
	try {
		localStorage.setItem(SETTINGS_KEY, JSON.stringify({ godMode, idealRocketMode, rotateWithShip, smoothCamera, uiScale }));
	} catch (e) {
		setMenuStatus('Settings could not be stored: ' + e.message, 'error');
	}
}

godModeToggle.addEventListener('change', saveSettings);
idealRocketToggle.addEventListener('change', saveSettings);
rotateWithShipToggle.addEventListener('change', saveSettings);
smoothCameraToggle.addEventListener('change', saveSettings);
uiScaleSelect.addEventListener('change', saveSettings);

// --- Save / Load ---

const AUTOSAVE_INTERVAL = 30000; // auto-save every 30 seconds

/** Write the current game to its slot. Returns an error message, or null on success. */
function saveGame() {
	const stations = getAllCachedStations();
	// Save all generated stations so level, research, and minerals are preserved
	const modifiedStations = stations.map(s => ({
		id: s.id, x: s.x, y: s.y, name: s.name, basePrefix: s.basePrefix,
		level: s.level, storedResearch: s.storedResearch, storedMinerals: s.storedMinerals,
		coresAvailable: s.coresAvailable || 0,
		componentSold: s.componentSold || false,
		totalDocks: s.totalDocks, lastVisitTime: s.lastVisitTime,
		availableCargo: s.availableCargo || [],
		lastCargoGenTime: s.lastCargoGenTime || -9999,
		science: s.science || {},
		// Save full generation data for dynamically deployed stations
		baseSize: s.baseSize, baseArms: s.baseArms, baseColor: s.baseColor,
		angle: s.angle, spin: s.spin, color: s.color,
		isDynamic: s.isDynamic || false,
		onAsteroid: s.onAsteroid || null,
		minedMinerals: s.minedMinerals || 0,
	}));

	const save = {
		version: 3,
		name: saveName,
		savedAt: Date.now(),
		worldMode,
		worldSeed: WORLD_SEED,
		presetMap: activePreset,
		gameTime,
		universe: {
			mode: universe.mode,
			homeSystemSeed: universe.homeSystemSeed,
			homePresetMap: universe.homePresetMap || null,
			currentSystemSeed: universe.currentSystemSeed,
			currentSystemLabel: universe.currentSystemLabel,
			interstellarSeed: universe.interstellarSeed,
			starshipPlaced: universe.starshipPlaced,
			starshipX: universe.starshipX, starshipY: universe.starshipY,
			starshipAngle: universe.starshipAngle,
			interstellarX: universe.interstellarX, interstellarY: universe.interstellarY,
			interstellarVx: universe.interstellarVx, interstellarVy: universe.interstellarVy,
			interstellarAngle: universe.interstellarAngle,
			visitedSystems: universe.visitedSystems,
		},
		ship: {
			x: ship.x, y: ship.y, vx: ship.vx, vy: ship.vy,
			angle: ship.angle, angularVel: ship.angularVel,
			hp: ship.hp, fuel: ship.fuel, lifeSupport: ship.lifeSupport,
			science: ship.science, minerals: ship.minerals, cargo: ship.cargo,
			upgrades: ship.upgrades,
			starshipComponents: ship.starshipComponents,
			dockedWithRamjet: ship.dockedWithRamjet,
			hasStationCore: ship.hasStationCore,
		},
		stations: modifiedStations,
	};

	try {
		localStorage.setItem(saveKey, JSON.stringify(save));
		return null;
	} catch (e) {
		return e.message;
	}
}

function autosave() {
	autosaveNotice = saveGame() ? 'autosave failed' : 'saved';
	autosaveNotifyTime = 2;
}

/** Restore a game and switch to it. Returns an error message, or null on success. */
async function loadGame(key) {
	const save = readSave(key);
	if (!save) return 'the save is missing or unreadable';

	busy = true;
	try {
		// Restore world
		if (save.worldMode === 'preset' && save.presetMap) {
			await resetWorldPreset(save.presetMap);
		} else {
			resetWorld(save.worldSeed || 0);
		}

		// Restore universe state before any chunks are generated: it decides which system has stations
		resetUniverse();
		Object.assign(universe, save.universe);
		if (save.worldMode === 'preset') {
			universe.homePresetMap = save.presetMap;
		} else if (universe.currentSystemSeed !== save.worldSeed) {
			// Older versions could save the previous game's universe with another world
			universe.homePresetMap = null;
			universe.homeSystemSeed = null;
		}
		// Initialize universe for older saves
		if (universe.homeSystemSeed == null) {
			universe.homeSystemSeed = save.worldSeed || 0;
			universe.currentSystemSeed = universe.homeSystemSeed;
			universe.interstellarSeed = (universe.homeSystemSeed * 7 + 13) >>> 0;
		}

		// Restore ship
		resetShip();
		const s = save.ship;
		ship.x = s.x; ship.y = s.y;
		ship.vx = s.vx; ship.vy = s.vy;
		ship.angle = s.angle; ship.angularVel = s.angularVel;
		ship.hp = s.hp; ship.fuel = s.fuel; ship.lifeSupport = s.lifeSupport;
		ship.starshipComponents = s.starshipComponents || { Structure: false, Collector: false, Engine: false, Shielding: false };
		ship.dockedWithRamjet = s.dockedWithRamjet || false;
		ship.science = s.science || {};
		ship.minerals = s.minerals || 0;
		ship.cargo = s.cargo || [];
		ship.upgrades = s.upgrades || { hull: 0, cargo: 0, fuel: 0, o2: 0, engine: 0, rcs: 0, autoflip: 0 };
		ship.hasStationCore = s.hasStationCore || false;

		// Restore game time
		setGameTime(save.gameTime || 0);

		// Restore station state — generate chunks around saved stations, then overlay data
		for (const saved of (save.stations || [])) {
			// Register name so cargo lookups work immediately
			const sid = saved.id || `st_${Math.round(saved.x)}_${Math.round(saved.y)}`;
			registerStationName({ id: sid, name: saved.name });
			if (saved.isDynamic) {
				// Re-create dynamically deployed stations
				addObjectToWorld({
					type: 'station',
					id: saved.id || `st_${Math.round(saved.x)}_${Math.round(saved.y)}`,
					x: saved.x, y: saved.y,
					baseSize: saved.baseSize, size: saved.baseSize,
					baseArms: saved.baseArms, arms: saved.baseArms,
					angle: saved.angle, spin: saved.spin,
					baseColor: saved.baseColor,
					color: saved.color,
					basePrefix: saved.basePrefix,
					name: saved.name,
					level: saved.level,
					storedResearch: savedResearch(saved),
					storedMinerals: saved.storedMinerals,
					coresAvailable: saved.coresAvailable || 0,
					componentSold: saved.componentSold || false,
					totalDocks: saved.totalDocks,
					lastVisitTime: saved.lastVisitTime,
					science: saved.science || {},
					availableCargo: saved.availableCargo || [],
					lastCargoGenTime: saved.lastCargoGenTime || -9999,
					isDynamic: true,
					onAsteroid: saved.onAsteroid || null,
					minedMinerals: saved.minedMinerals || 0,
				});
			} else {
				// Find the matching station by id or position and overlay saved state
				const cx = Math.floor(saved.x / CHUNK_SIZE);
				const cy = Math.floor(saved.y / CHUNK_SIZE);
				const objs = generateChunk(cx, cy);
				for (const obj of objs) {
					if (obj.type === 'station' && (obj.id === sid || (Math.abs(obj.x - saved.x) < 1 && Math.abs(obj.y - saved.y) < 1))) {
						obj.id = saved.id || `st_${Math.round(saved.x)}_${Math.round(saved.y)}`;
						obj.level = saved.level;
						obj.name = saved.name;
						obj.storedResearch = savedResearch(saved);
						obj.storedMinerals = saved.storedMinerals;
						obj.coresAvailable = saved.coresAvailable || 0;
						obj.componentSold = saved.componentSold || false;
						obj.totalDocks = saved.totalDocks;
						obj.lastVisitTime = saved.lastVisitTime;
						obj.science = saved.science || {};
						obj.availableCargo = saved.availableCargo || [];
						obj.lastCargoGenTime = saved.lastCargoGenTime || -9999;
						obj.onAsteroid = saved.onAsteroid || null;
						obj.minedMinerals = saved.minedMinerals || 0;
						break;
					}
				}
			}
		}

		// Re-create the ramjet if it was left in the current system. An attached one is part of the ship.
		if (universe.starshipPlaced && !ship.dockedWithRamjet && universe.mode === 'local') {
			const ramjet = generateStarship(
				universe.starshipX || 0,
				universe.starshipY || 0,
				universe.starshipAngle || 0
			);
			addObjectToWorld(ramjet);
		}

		enterGame(key, saveTitle(save));
		return null;
	} catch (e) {
		return e.message;
	} finally {
		busy = false;
	}
}

function populateSaveList() {
	saveList.textContent = '';
	const saves = listSaves();
	if (!saves.length) {
		const empty = document.createElement('div');
		empty.className = 'save-empty';
		empty.textContent = 'No saved games';
		saveList.appendChild(empty);
		return;
	}
	for (const { key, data } of saves) {
		const isCurrent = key === saveKey;
		const title = data ? saveTitle(data) : 'Unreadable save';

		const openBtn = document.createElement('button');
		openBtn.className = 'save-open';
		openBtn.textContent = isCurrent ? `${title} (current)` : title;
		// Not disabled, so the row can still be reached by keyboard to delete it
		if (!data) openBtn.classList.add('unreadable');
		const detail = document.createElement('span');
		detail.className = 'save-detail';
		detail.textContent = data ? saveDetail(data) : key;
		openBtn.appendChild(detail);
		openBtn.addEventListener('click', () => loadFromMenu(key));

		const entry = document.createElement('div');
		entry.className = 'save-entry';
		entry.appendChild(openBtn);

		// The game being played would just be saved again
		if (!isCurrent) {
			const deleteBtn = document.createElement('button');
			deleteBtn.className = 'save-delete';
			deleteBtn.textContent = '\u2715';
			deleteBtn.title = 'Delete save';
			deleteBtn.setAttribute('aria-label', `Delete ${title}`);
			deleteBtn.addEventListener('click', () => {
				if (!confirm(`Delete "${title}"? This can't be undone.`)) return;
				deleteSave(key);
				const row = [...saveList.children].indexOf(entry);
				populateSaveList();
				setMenuStatus('Save deleted.', 'warn');
				// Keep the keyboard position in the list
				const buttons = saveList.querySelectorAll('.save-open');
				if (buttons.length) buttons[Math.min(row, buttons.length - 1)].focus();
			});
			entry.appendChild(deleteBtn);
		}
		saveList.appendChild(entry);
	}
}

// --- Rename station ---

function showRenameDialog() {
	if (!ship.interactStation) return;
	renameInput.value = ship.interactStation.name;
	renameOverlay.classList.remove('hidden');
	renameInput.focus();
	renameInput.select();
}

function hideRenameDialog() {
	renameOverlay.classList.add('hidden');
	ship.renameStationPending = false;
	canvas.focus();
}

function confirmRename() {
	const newName = renameInput.value.trim();
	if (newName && ship.interactStation) {
		ship.interactStation.name = newName;
		registerStationName(ship.interactStation);
	}
	hideRenameDialog();
}

renameCancelBtn.addEventListener('click', hideRenameDialog);
renameConfirmBtn.addEventListener('click', confirmRename);
renameInput.addEventListener('keydown', (e) => {
	e.stopPropagation();
	if (e.key === 'Enter') confirmRename();
	if (e.key === 'Escape') hideRenameDialog();
});

// --- Startup ---

function init() {
	loadSettings();

	// Skip while dead, or the save would capture the wreck and Load would restore a dead ship
	setInterval(() => {
		if (inGame && !busy && !ship.dead) autosave();
	}, AUTOSAVE_INTERVAL);

	if (initialMap || hasInitialSeed) {
		// Shared link: go straight to New Game with that world filled in
		openMenu('main');
		openPanel('new-game');
		if (initialMap) mapModeSelect.value = initialMap;
		if (mapModeSelect.selectedIndex === -1) mapModeSelect.value = 'procedural';
		if (hasInitialSeed) seedInput.value = WORLD_SEED;
		updateSeedSectionVisibility();
	} else {
		openMenu('splash');
	}

	requestAnimationFrame(loop);
}

// --- Autosave notification ---
let autosaveNotifyTime = 0;
let autosaveNotice = '';

// --- Title screen background ---

function drawTitleBackground(now) {
	const cx = canvas.width / 2;
	const cy = canvas.height / 2;
	const camera = { x: now * 0.02, y: 0 };
	ctx.fillStyle = '#000';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	renderNebulae(ctx, cx, cy, clouds, camera);
	renderStars(ctx, cx, cy, starLayers, camera);
}

// --- Main draw ---

function draw() {
	const cx = canvas.width / 2;
	const cy = canvas.height / 2;
	const z = zoom || 1;

	ctx.fillStyle = '#000';
	ctx.fillRect(0, 0, canvas.width, canvas.height);

	// Zoom and rotate for world rendering
	ctx.save();
	applyCamera(ctx, cx, cy, z);

	if (universe.mode === 'interstellar') {
		// Interstellar draw — stars only, simplified HUD
		renderStars(ctx, cx, cy, starLayers, ship);
		const visibleObjects = getInterstellarVisibleObjects(canvas, ship);
		renderSpaceObjects(ctx, cx, cy, visibleObjects, ship, gameTime);
		// Render the ramjet as the player's vessel
		renderStarship(ctx, cx, cy, { angle: ship.angle, x: ship.x, y: ship.y, name: '', thrusting: thrusters.mainDrive, showDockedShip: true }, gameTime);

		// Velocity vector
		const vLen = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
		if (vLen > 1) {
			const vScale = Math.min(150, vLen * 0.8);
			const vx = (ship.vx / vLen) * vScale;
			const vy = (ship.vy / vLen) * vScale;
			// Line
			ctx.strokeStyle = 'rgba(255,180,220,0.4)';
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.moveTo(cx, cy);
			ctx.lineTo(cx + vx, cy + vy);
			ctx.stroke();
			// Arrowhead
			const aLen = 8;
			const aAngle = Math.atan2(vy, vx);
			ctx.fillStyle = 'rgba(255,180,220,0.5)';
			ctx.beginPath();
			ctx.moveTo(cx + vx, cy + vy);
			ctx.lineTo(cx + vx - Math.cos(aAngle - 0.4) * aLen, cy + vy - Math.sin(aAngle - 0.4) * aLen);
			ctx.lineTo(cx + vx - Math.cos(aAngle + 0.4) * aLen, cy + vy - Math.sin(aAngle + 0.4) * aLen);
			ctx.closePath();
			ctx.fill();
		}

		ctx.restore(); // end camera transform

		drawUi((canvas, cx, cy) => {
			// Interstellar HUD, below the speed and map/seed lines
			const vel = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
			ctx.font = 'bold 14px "Courier New", monospace';
			ctx.fillStyle = 'rgba(180,200,220,0.8)';
			ctx.textAlign = 'left';
			ctx.fillText('Interstellar Space', 16, 80);
			ctx.font = '12px "Courier New", monospace';
			if (universe.nearStar) {
				const dx = universe.nearStar.x - ship.x;
				const dy = universe.nearStar.y - ship.y;
				const dist = Math.sqrt(dx * dx + dy * dy);
				ctx.fillText(`Nearest: ${universe.nearStar.name} (${Math.floor(dist)})`, 16, 98);
				if (dist < universe.nearStar.radius + INTERSTELLAR_STAR_VISIT_RANGE && vel < INTERSTELLAR_STAR_VISIT_MAX_VEL) {
					const pulse = 0.6 + Math.sin(gameTime * 4) * 0.2;
					ctx.fillStyle = `rgba(180,220,255,${pulse})`;
					ctx.font = '13px "Courier New", monospace';
					ctx.textAlign = 'center';
					ctx.fillText(`[F] Visit ${universe.nearStar.name}`, cx, cy - 50);
					ctx.textAlign = 'start';
				}
			}

			// System label
			ctx.font = '11px "Courier New", monospace';
			ctx.fillStyle = 'rgba(180,200,220,0.5)';
			ctx.textAlign = 'center';
			ctx.fillText('RAMSCOOP ACTIVE', cx, canvas.height - 20);
			ctx.textAlign = 'start';

			renderInventory(ctx, canvas, ship, gameTime);
		});
	} else {
		// Normal local draw
		renderNebulae(ctx, cx, cy, clouds, ship);
		renderStars(ctx, cx, cy, starLayers, ship);

		const visibleObjects = getVisibleObjects(canvas, ship);
		renderRefuelLines(ctx, cx, cy, ship, gameTime);
		renderSpaceObjects(ctx, cx, cy, visibleObjects, ship, gameTime);

		// System boundary circle
		let boundaryWarning = 0;
		const sysLayout = getCurrentSystemLayout();
		if (sysLayout) {
			const bx = cx - ship.x;
			const by = cy - ship.y;
			const bRadius = sysLayout.radius;
			const distFromCenter = Math.sqrt(ship.x * ship.x + ship.y * ship.y);
			// Only render if boundary is on screen 
			if (distFromCenter > bRadius - viewHalfExtent(canvas, z)) {
				const alpha = Math.min(0.4, (distFromCenter / bRadius) * 0.4);
				ctx.strokeStyle = `rgba(100,140,200,${alpha})`;
				ctx.lineWidth = 2;
				ctx.setLineDash([20, 15]);
				ctx.beginPath();
				ctx.arc(bx, by, bRadius, 0, Math.PI * 2);
				ctx.stroke();
				ctx.setLineDash([]);
			}
			// Warning overlay when near/beyond boundary
			if (distFromCenter > bRadius * 0.9) {
				boundaryWarning = Math.min(0.3, (distFromCenter - bRadius * 0.9) / (bRadius * 0.2));
			}
		}

		if (ship.dead) {
			if (ship.deathCause === 'VESSEL DESTROYED') {
				renderExplosion(ctx, cx, cy, explosionParts, ship, gameTime);
			} else {
				renderShip(ctx, cx, cy, ship, thrusters);
			}
			renderGameOver(ctx, cx, cy, ship);
		} else {
			renderExplosion(ctx, cx, cy, explosionParts, ship, gameTime);
			renderTrajectory(ctx, cx, cy, ship, visibleObjects);
			renderOrbitalVector(ctx, cx, cy, ship, visibleObjects);
			if (ship.dockedWithRamjet) {
				renderStarship(ctx, cx, cy, { angle: ship.angle, x: ship.x, y: ship.y, name: '', thrusting: thrusters.mainDrive, showDockedShip: false }, gameTime);
			}
			renderDamageFlash(ctx, cx, cy, ship, z);
			renderShip(ctx, cx, cy, ship, thrusters);
			renderDamageTint(ctx, cx, cy, ship, gameTime);
		}

		ctx.restore(); // end camera transform

		if (boundaryWarning > 0) {
			ctx.fillStyle = `rgba(200,50,50,${boundaryWarning})`;
			ctx.fillRect(0, 0, canvas.width, canvas.height);
		}

		drawUi((canvas, cx, cy, ui) => {
			renderScienceCounter(ctx, cx, cy, ship, gameTime, z / ui);

			renderMinimap(ctx, canvas, visibleObjects, ship, generateChunk);
			renderStationArrows(ctx, canvas, getSystemStations(), ship, z / ui);
			renderHealthBar(ctx, canvas, ship);
			renderFuelBar(ctx, canvas, ship);
			renderLifeSupportBar(ctx, canvas, ship);
			renderScienceIndicator(ctx, canvas, ship, visibleObjects, gameTime);
			renderInteractPrompt(ctx, cx, cy, ship, gameTime);
			renderInteractMenu(ctx, canvas, ship, gameTime);
			renderInventory(ctx, canvas, ship, gameTime);
			renderStationCoreHUD(ctx, canvas, ship, gameTime);

			// Show system label if not home
			if (universe.currentSystemLabel && universe.currentSystemLabel !== 'Home') {
				ctx.font = '12px "Courier New", monospace';
				ctx.fillStyle = 'rgba(180,200,220,0.6)';
				ctx.textAlign = 'center';
				ctx.fillText(`System: ${universe.currentSystemLabel}`, cx, 20);
				ctx.textAlign = 'start';
			}
		});
	}

	// Debug: chunk borders
	if (showChunkBorders) {
		const chunkSz = universe.mode === 'interstellar' ? INTERSTELLAR_CHUNK_SIZE : CHUNK_SIZE;
		const half = viewHalfExtent(canvas, z);
		const minCX = Math.floor((ship.x - half) / chunkSz);
		const maxCX = Math.floor((ship.x + half) / chunkSz);
		const minCY = Math.floor((ship.y - half) / chunkSz);
		const maxCY = Math.floor((ship.y + half) / chunkSz);
		ctx.save();
		applyCamera(ctx, cx, cy, z);
		ctx.strokeStyle = 'rgba(255,255,0,0.15)';
		ctx.lineWidth = 1 / z;
		ctx.font = '9px "Courier New", monospace';
		ctx.fillStyle = 'rgba(255,255,0,0.25)';
		ctx.textAlign = 'left';
		ctx.beginPath();
		for (let ccx = minCX; ccx <= maxCX + 1; ccx++) {
			const sx = cx + ccx * chunkSz - ship.x;
			ctx.moveTo(sx, cy - half);
			ctx.lineTo(sx, cy + half);
		}
		for (let ccy = minCY; ccy <= maxCY + 1; ccy++) {
			const sy = cy + ccy * chunkSz - ship.y;
			ctx.moveTo(cx - half, sy);
			ctx.lineTo(cx + half, sy);
		}
		ctx.stroke();
		for (let ccx = minCX; ccx <= maxCX; ccx++) {
			for (let ccy = minCY; ccy <= maxCY; ccy++) {
				ctx.fillText(`${ccx},${ccy}`, cx + ccx * chunkSz - ship.x + 4, cy + ccy * chunkSz - ship.y + 12);
			}
		}
		ctx.restore();
	}

	// Autosave notification
	if (autosaveNotifyTime > 0) {
		const alpha = Math.min(1, autosaveNotifyTime);
		drawUi((canvas) => {
			ctx.font = '11px "Courier New", monospace';
			ctx.textAlign = 'right';
			ctx.fillStyle = `rgba(180,200,220,${alpha * 0.5})`;
			ctx.fillText(autosaveNotice, canvas.width - 16, canvas.height - 16);
			ctx.textAlign = 'start';
		});
		autosaveNotifyTime -= 1 / 60; // approximate frame-based decay
	}
}

// --- Game over ---

let gameOverShown = false;
let deathButtonsShown = false;

function syncGameOver() {
	// Matches the old canvas panel's timing: fade in after 0.8s, buttons at 1.5s
	const show = ship.dead && ship.deathTime > 0.8;
	if (show !== gameOverShown) {
		gameOverShown = show;
		gameOverEl.classList.toggle('hidden', !show);
		if (show) {
			deathCauseEl.textContent = ship.deathCause;
			deathStatus.textContent = '';
			deathLoadBtn.disabled = !hasSave(saveKey);
			deathLoadBtn.title = deathLoadBtn.disabled ? 'No save for this game' : '';
		}
	}
	if (show) gameOverEl.style.opacity = Math.min(1, (ship.deathTime - 0.8) / 0.5);

	const showButtons = show && ship.deathTime > 1.5;
	if (showButtons !== deathButtonsShown) {
		deathButtonsShown = showButtons;
		deathButtons.classList.toggle('hidden', !showButtons);
	}
	// Respawn starts out selected, and is again if the selection is lost, such as to the pause menu
	if (showButtons && !isMenuVisible() && !deathButtons.contains(document.activeElement)) deathRespawnBtn.focus();
}

/** Select the next or previous game over button. */
function moveDeathFocus(step) {
	const buttons = [...deathButtons.querySelectorAll('button')].filter(b => !b.disabled);
	const i = buttons.indexOf(document.activeElement);
	buttons[(i + step + buttons.length) % buttons.length].focus();
}

const DEATH_KEYS = {
	KeyW: () => moveDeathFocus(-1),
	KeyA: () => moveDeathFocus(-1),
	ArrowUp: () => moveDeathFocus(-1),
	ArrowLeft: () => moveDeathFocus(-1),
	KeyS: () => moveDeathFocus(1),
	KeyD: () => moveDeathFocus(1),
	ArrowDown: () => moveDeathFocus(1),
	ArrowRight: () => moveDeathFocus(1),
	Enter: () => document.activeElement.click(),
	NumpadEnter: () => document.activeElement.click(),
	Space: () => document.activeElement.click(),
};

// Capture phase, so these keys don't reach the flight controls
window.addEventListener('keydown', (e) => {
	if (!deathButtonsShown || isMenuVisible() || !deathButtons.contains(document.activeElement)) return;
	if (!DEATH_KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
	e.preventDefault();
	e.stopPropagation();
	// Repeats are ignored: the pilot may still be holding a flight key from before the crash
	if (!e.repeat) DEATH_KEYS[e.code]();
}, true);

deathRespawnBtn.addEventListener('click', () => {
	requestRespawn();
	// Drop focus so Space (main drive) doesn't re-click the button
	deathRespawnBtn.blur();
});

deathLoadBtn.addEventListener('click', async () => {
	deathLoadBtn.blur();
	if (busy) return;
	const error = await loadGame(saveKey);
	if (error) {
		deathStatus.textContent = 'Load failed.';
		deathStatus.style.color = 'rgba(255,100,100,0.8)';
	}
});

let lastFrame = 0;

function loop(now) {
	requestAnimationFrame(loop);
	const frameTime = Math.min((now - lastFrame) / 1000, 0.05);
	lastFrame = now;

	if (!inGame) {
		syncGameOver();
		consumeWheelDelta();
		for (const k in justPressed) delete justPressed[k];
		drawTitleBackground(now);
		return;
	}

	// Check for rename request
	if (ship.renameStationPending) {
		ship.renameStationPending = false;
		showRenameDialog();
	}

	update(now, canvas, speedEl);
	syncGameOver();

	// update() asks for the pause menu on Escape
	if (menuOpen && !isMenuVisible()) openMenu('pause');

	updateCamera(frameTime);
	draw();
}

init();

// ── Debug flags ──
let showChunkBorders = false;

// ── Cheat Commands (available in browser dev console as window.cheat.*) ──

window.cheat = {
	refuel() {
		ship.fuel = shipFuelMax(ship);
		return 'Fuel filled.';
	},
	refillO2() {
		ship.lifeSupport = shipO2Max(ship);
		return 'O2 filled.';
	},
	repair() {
		ship.hp = ship.maxHp;
		return `Hull repaired to ${ship.maxHp}.`;
	},
	fillAll() {
		ship.fuel = shipFuelMax(ship);
		ship.lifeSupport = shipO2Max(ship);
		ship.hp = ship.maxHp;
		return 'Fuel, O2, and Hull filled.';
	},
	addMinerals(amount = 50) {
		ship.minerals += amount;
		return `Added ${amount} minerals. Total: ${Math.floor(ship.minerals)}`;
	},
	addScience(planetName = 'Cheat', amount = 50) {
		const key = `cheat_${planetName}`;
		if (!ship.science[key]) {
			ship.science[key] = { amount: 0, planetName, planetX: ship.x + RESEARCH_DIST_SCALE, planetY: ship.y, planetColor: 'rgb(180,140,255)' };
		}
		ship.science[key].amount += amount;
		return `Added ${amount} science for "${planetName}". Total: ${Math.floor(ship.science[key].amount)}`;
	},
	addStationCore() {
		ship.hasStationCore = true;
		return 'Station Core added to inventory.';
	},
	addComponent(name) {
		const valid = ['Structure', 'Collector', 'Engine', 'Shielding'];
		if (!name) {
			valid.forEach(c => { ship.starshipComponents[c] = true; });
			return 'All ramjet components added: ' + valid.join(', ');
		}
		if (!valid.includes(name)) return `Invalid component. Valid: ${valid.join(', ')}`;
		ship.starshipComponents[name] = true;
		return `${name} component added.`;
	},
	spawnRamjet() {
		const ramjet = generateStarship(ship.x + 150, ship.y, ship.angle);
		addObjectToWorld(ramjet);
		universe.starshipPlaced = true;
		universe.starshipX = ramjet.x;
		universe.starshipY = ramjet.y;
		universe.starshipAngle = ramjet.angle;
		return `Ramjet spawned at (${Math.round(ramjet.x)}, ${Math.round(ramjet.y)}).`;
	},
	godMode(on) {
		if (on === undefined) on = !godMode;
		setGodMode(on);
		return `God mode: ${on ? 'ON' : 'OFF'}`;
	},
	levelStation(level = 5) {
		if (!ship.nearStation || ship.nearStation.type !== 'station') return 'Not near a station.';
		const st = ship.nearStation;
		st.level = level;
		return `${st.name} set to level ${level}.`;
	},
	tp(x, y) {
		ship.x = x; ship.y = y;
		ship.vx = 0; ship.vy = 0;
		return `Teleported to (${x}, ${y}).`;
	},
	setZoom(z) {
		setZoom(z);
		return `Zoom set to ${zoom.toFixed(2)}`;
	},
	chunks(on) {
		if (on === undefined) showChunkBorders = !showChunkBorders;
		else showChunkBorders = !!on;
		return `Chunk borders: ${showChunkBorders ? 'ON' : 'OFF'}`;
	},
	clearAllSaves() {
		localStorage.clear();
		location.reload();
		return 'All saves cleared. Reloading...';
	},
	help() {
		return [
			'cheat.refuel()          — Fill fuel',
			'cheat.refillO2()        — Fill O2',
			'cheat.repair()          — Repair hull',
			'cheat.fillAll()         — Fill fuel, O2, hull',
			'cheat.addMinerals(n)    — Add n minerals (default 50)',
			'cheat.addScience(name,n)— Add n science (default 50)',
			'cheat.addStationCore()  — Add station core',
			'cheat.addComponent(name)— Add ramjet part (or all if no name)',
			'cheat.spawnRamjet()     — Spawn ramjet near ship',
			'cheat.godMode(bool)     — Toggle god mode',
			'cheat.levelStation(n)   — Set nearest station to level n',
			'cheat.tp(x, y)          — Teleport to coordinates',
			'cheat.setZoom(z)        — Set camera zoom',
			'cheat.chunks()          — Toggle chunk borders',
			'cheat.clearAllSaves()   — Delete all saves and reload',
			'cheat.help()            — Show this list',
		].join('\n');
	},
};

console.log('Console commands:\n' + window.cheat.help());
