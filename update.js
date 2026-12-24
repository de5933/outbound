import {
	RCS_FORCE, RCS_TORQUE, MAIN_DRIVE_FORCE, AUTO_FLIP_MAX_SPIN,
	GRAVITY_RANGE_MULT, MAX_GRAVITY_RANGE, CHUNK_SIZE,
	RCS_FUEL_RATE, ROTATION_FUEL_RATE, MAIN_DRIVE_FUEL_RATE,
	REFUEL_RATE, REFUEL_RANGE, INTERACT_RANGE,
	LIFE_SUPPORT_DRAIN, LIFE_SUPPORT_NO_FUEL_MULT,
	PLANET_DPS_BASE, PLANET_DPS_DEPTH, PLANET_DRAG_BASE, PLANET_DRAG_DEPTH,
	IMPACT_SAFE_SPEED, IMPACT_REF_SPEED, DEBRIS_IMPACT_DPS, ASTEROID_IMPACT_DPS,
	STATION_HULL_REPAIR_LV, STATION_REMOTE_REFUEL_LV, STATION_REMOTE_O2_LV,
	SCIENCE_COLLECT_RATE, MINERAL_COLLECT_RATE, MINERAL_COLLECT_RANGE,
	MINERAL_DEBRIS_RATE, MINERAL_DEBRIS_RANGE, MINERAL_PICKUP_RANGE,
	CARGO_SEARCH_RANGE, CARGO_GEN_INTERVAL,
	STATION_CORE_MIN_DIST, STATION_CORE_PLANET_CLEARANCE,
	SYSTEM_BOUNDARY_GRAVITY, SYSTEM_BOUNDARY_FADE,
	INTERSTELLAR_THRUST, INTERSTELLAR_ROTATION_SPEED,
	INTERSTELLAR_STAR_VISIT_RANGE, INTERSTELLAR_STAR_VISIT_MAX_VEL,
	formatDistance,
} from './constants.js';
import { keys, justPressed, clearJustPressed, consumeWheelDelta, consumePinch } from './input.js';
import { readPointer } from './pointer-controls.js';
import { readWidget } from './flight-widget.js';
import { handleTaps } from './tap-zones.js';
import { MINERAL_COLOR, readable } from './icons.js';
import {
	ship, stationCollecting, thrusters, resetThrusters, explosionParts, menuOpen, setMenuOpen, godMode, idealRocketMode,
	advanceGameTime, gameTime, spawnExplosion, universe, zoom, setZoom, resetShipTo,
	setHoveredStation,
} from './state.js';
import {
	objectsNear, gravityAt, addObjectToWorld, mulberry32, starsNear, switchToSystem, switchToInterstellar,
	getCurrentSystemLayout, getSystemSpawn, placeStarship, removeStarships, takeFromPickup,
} from './world.js';
import {
	stationDockRange, getStationMenuItems, executeMenuItem, getScienceEntries, giveScience, generateStation, generateStationCargo,
	shipMass, pickUpCargo, shipCargoFree, levelReqs, tryLevelUp, getUpgradeBonus, getStationScienceEntries,
	collectStationScience, stationMaxDockSpeed, stationDrawSize, stationMineralCap, getHoldItems,
	shipFuelMax, shipO2Max, shipMaxHp,
} from './objects/station.js';

// Stands in for the ramjet as the nearest dockable object while the ship is carrying it
const ATTACHED_RAMJET = { type: 'starship' };

// Interstellar stars are smaller than this, so a search this much past the visit range finds every star in range
const INTERSTELLAR_STAR_MAX_RADIUS = 20;

// True while a star system is being entered from interstellar space
let enteringSystem = false;

// Set by the game-over Respawn button; consumed on the next death-state update
let respawnRequested = false;

export function requestRespawn() {
	respawnRequested = true;
}

/** Damage per second from touching rocks at a given speed, where `dps` applies at the reference speed. */
function impactDps(dps, speed) {
	if (godMode || speed <= IMPACT_SAFE_SPEED) return 0;
	return dps * (speed / IMPACT_REF_SPEED) ** 2;
}

/** Check if a number key (1-9) was just pressed. Returns the number (1-based) or -1. */
function checkNumberKey() {
	for (let n = 1; n <= 9; n++) {
		if (justPressed[`Digit${n}`]) return n;
	}
	return -1;
}

function showMessage(text, seconds = 3) {
	ship.deployMessage = text;
	ship.deployMessageTime = seconds;
}

function die(cause) {
	ship.dead = true;
	ship.deathTime = 0;
	ship.deathCause = cause;
	resetThrusters();
}

// ── Menus ──────────────────────────────────────────────────

/** Move a selection with W/S or the arrow keys, wrapping round a list of `count` rows. */
function stepSelection(index, count) {
	if (count <= 0) return 0;
	index = Math.max(0, Math.min(index, count - 1));
	if (justPressed['KeyW'] || justPressed['ArrowUp']) index--;
	if (justPressed['KeyS'] || justPressed['ArrowDown']) index++;
	return (index + count) % count;
}

/**
 * Navigate a station menu where only selectable items can be chosen, with W/S or a number key for
 * the nth selectable item. Returns the item activated this frame, or null.
 */
function navigateMenu(items, indexKey) {
	const selectable = items.flatMap((item, i) => (item.selectable ? [i] : []));
	if (!selectable.length) return null;
	const pos = stepSelection(Math.max(0, selectable.indexOf(ship[indexKey])), selectable.length);
	ship[indexKey] = selectable[pos];
	const num = checkNumberKey();
	if (num > 0 && num <= selectable.length) return items[selectable[num - 1]];
	return justPressed['Space'] ? items[ship[indexKey]] : null;
}

/**
 * Navigate the station menu's grid of buttons with WASD or the arrow keys. Every button can be selected, so the
 * selection stays put when one runs out, but only selectable ones return an item when activated.
 */
function navigateStationGrid(items) {
	const current = items[ship.menuIndex] || items[0];
	// Remembered while on the wide buttons, to come back to
	if (current.col !== undefined) ship.menuColumn = current.col;
	const row = stepSelection(current.row, items[items.length - 1].row + 1);
	if (current.col !== undefined) {
		if (justPressed['KeyA'] || justPressed['ArrowLeft']) ship.menuColumn = 0;
		if (justPressed['KeyD'] || justPressed['ArrowRight']) ship.menuColumn = 1;
	}
	ship.menuIndex = items.findIndex(item => item.row === row && (item.col === undefined || item.col === ship.menuColumn));
	const item = items[ship.menuIndex];
	return justPressed['Space'] && item.selectable ? item : null;
}

/** Navigate a sub-menu listing an "All" row, then one row per entry. Space hands `take` 'all' or the entry. */
function navigateListMenu(indexKey, entries, take) {
	ship[indexKey] = stepSelection(ship[indexKey], entries.length + 1);
	if (justPressed['Space']) take(ship[indexKey] === 0 ? 'all' : entries[ship[indexKey] - 1]);
}

function closeListMenus() {
	ship.collectScienceMenuOpen = false;
	ship.collectScienceMenuIndex = 0;
	ship.scienceMenuOpen = false;
	ship.scienceMenuIndex = 0;
	ship.cargoMenuOpen = false;
	ship.cargoMenuIndex = 0;
}

function undock() {
	ship.interacting = false;
	ship.interactStation = null;
	ship.stationSubMenu = null;
	ship.subMenuIndex = 0;
	closeListMenus();
}

/** Handle input in the docked station menu and whichever sub-menu is open. */
function updateStationMenu() {
	const station = ship.interactStation;
	if (ship.collectScienceMenuOpen) {
		navigateListMenu('collectScienceMenuIndex', getStationScienceEntries(station).map(e => e.key),
			key => collectStationScience(station, ship, key));
		if (!getStationScienceEntries(station).length) closeListMenus();
	} else if (ship.cargoMenuOpen) {
		navigateListMenu('cargoMenuIndex', station.availableCargo.map((c, i) => i),
			index => pickUpCargo(ship, station, index));
		if (!station.availableCargo.length || shipCargoFree(ship) <= 0) closeListMenus();
	} else if (ship.scienceMenuOpen) {
		navigateListMenu('scienceMenuIndex', getScienceEntries(ship, station).map(e => e.key),
			key => giveScience(ship, station, key));
		if (!getScienceEntries(ship, station).length) closeListMenus();
	} else if (ship.stationSubMenu) {
		const category = getStationMenuItems(station, ship).find(m => m.id === ship.stationSubMenu);
		const item = category && navigateMenu(category.items, 'subMenuIndex');
		if (item) executeMenuItem(item.id, station, ship);
	} else {
		const item = navigateStationGrid(getStationMenuItems(station, ship));
		if (item && item.isCategory) {
			ship.stationSubMenu = item.id;
			ship.subMenuIndex = 0;
		} else if (item && item.id === 'undock') {
			undock();
			keys['Space'] = false; // or the press would go on to fire the main drive
		} else if (item) {
			executeMenuItem(item.id, station, ship);
		}
	}
}

/** Escape and Tab go back one level in station menus; otherwise Escape pauses. Returns true if the key was used. */
function handleBackKey() {
	if (!justPressed['Escape'] && !justPressed['Tab']) return false;
	if (ship.collectScienceMenuOpen || ship.scienceMenuOpen || ship.cargoMenuOpen) {
		closeListMenus();
	} else if (ship.stationSubMenu) {
		ship.stationSubMenu = null;
		ship.subMenuIndex = 0;
	} else if (ship.interacting) {
		undock();
	} else if (justPressed['Escape']) {
		setMenuOpen(true); // menu.js takes over the keys
	} else {
		return false;
	}
	return true;
}

// ── Inventory ──────────────────────────────────────────────

function closeInventory() {
	ship.inventoryOpen = false;
	ship.inventoryIndex = 0;
	ship.deployConfirm = false;
}

function toggleInventory() {
	if (ship.inventoryOpen) closeInventory();
	else if (!menuOpen && !ship.dead && !ship.interacting) {
		ship.inventoryOpen = true;
		ship.inventoryIndex = 0;
	}
}

function updateInventory() {
	if (ship.deployConfirm) {
		if (justPressed['KeyY']) {
			ship.deployConfirm = false;
			deployStationCore();
		} else if (justPressed['KeyN'] || justPressed['Escape'] || justPressed['Tab']) {
			ship.deployConfirm = false;
		}
		return;
	}
	if (justPressed['Escape'] || justPressed['Tab']) {
		closeInventory();
		return;
	}

	const items = getHoldItems(ship);
	ship.inventoryIndex = stepSelection(ship.inventoryIndex, items.length);
	const sel = items[ship.inventoryIndex];
	if (!sel) return;
	const use = justPressed['Space'];
	const jettison = justPressed['Delete'] || justPressed['Backspace'];

	if (sel.type === 'minerals' || sel.type === 'cargo') {
		// Space and Delete both jettison
		if (!use && !jettison) return;
		if (sel.type === 'minerals') ship.minerals = 0;
		else ship.cargo.splice(sel.index, 1);
	} else if (sel.type === 'core') {
		if (use) ship.deployConfirm = true;
		else if (jettison) ship.hasStationCore = false;
	} else if (use && sel.type === 'assemble') {
		if (universe.starshipPlaced) {
			showMessage('You already have a starship');
		} else {
			placeStarship(ship.x + 100, ship.y, ship.angle);
			for (const c in ship.starshipComponents) ship.starshipComponents[c] = false;
			showMessage('Bussard Ramjet assembled!');
		}
		closeInventory();
	} else if (use && sel.type === 'launch-interstellar') {
		closeInventory();
		launchInterstellar();
	} else if (use && sel.type === 'salvage-ramjet') {
		if (ship.hasStationCore) {
			showMessage('Already carrying a Station Core');
		} else {
			ship.dockedWithRamjet = false;
			ship.hasStationCore = true;
			universe.starshipPlaced = false;
			removeStarships();
			showMessage('Starship salvaged for Station Core');
		}
		closeInventory();
	}
}

/** Why a station can't be deployed at the ship's position, or the asteroid it would be built on, if any. */
function checkDeploySite() {
	let asteroid = null;
	let asteroidDist = Infinity;
	for (const obj of objectsNear(ship.x, ship.y, STATION_CORE_MIN_DIST)) {
		const dist = Math.hypot(obj.x - ship.x, obj.y - ship.y);
		if (obj.type === 'planet' && dist < obj.radius + STATION_CORE_PLANET_CLEARANCE) {
			return { reason: 'Too close to a planet!' };
		}
		if (obj.type === 'station' && dist < STATION_CORE_MIN_DIST) {
			return { reason: `Too close to ${obj.name}! (min ${formatDistance(STATION_CORE_MIN_DIST)})` };
		}
		if (obj.type === 'asteroid' && dist < obj.radius && dist < asteroidDist) {
			asteroid = obj;
			asteroidDist = dist;
		}
	}
	return { asteroid };
}

/** Build a new Level 1 station at the ship's position from the core it carries. */
function deployStationCore() {
	const { reason, asteroid } = checkDeploySite();
	if (reason) {
		showMessage(reason);
		return;
	}
	const rng = mulberry32(Math.floor(ship.x * 73856 + ship.y * 19349 + Date.now()));
	const station = generateStation(rng, ship.x, ship.y, Math.random() * Math.PI * 2);
	station.isDynamic = true;
	// A station built on an asteroid mines it
	if (asteroid) {
		station.onAsteroid = { x: asteroid.x, y: asteroid.y, radius: asteroid.radius };
		station.minedMinerals = 0;
	}
	addObjectToWorld(station);
	ship.hasStationCore = false;
	showMessage(asteroid ? 'Asteroid station deployed!' : 'Station Core deployed!');
}

// ── Docking ────────────────────────────────────────────────

/** F: dock or undock, or attach or detach the ramjet. */
function toggleDock() {
	const target = ship.nearStation;
	if (ship.interacting) {
		undock();
	} else if (target && target.type === 'starship') {
		if (ship.dockedWithRamjet) {
			// Detach — leave the ramjet here
			ship.dockedWithRamjet = false;
			placeStarship(ship.x, ship.y, ship.angle);
			showMessage('Ramjet detached', 2);
		} else {
			// Attach — the ship carries the ramjet, so it is no longer an object in the world
			ship.dockedWithRamjet = true;
			removeStarships();
			showMessage('Ramjet attached', 2);
		}
	} else if (target) {
		dockWith(target);
	}
}

/** Dock with a station in range, unless the ship is too fast. */
function dockWith(station) {
	const maxDock = stationMaxDockSpeed(station);
	if (Math.hypot(ship.vx, ship.vy) > maxDock) {
		showMessage(`Slow down: max ${Math.round(maxDock)} m/s`, 2);
		return;
	}
	ship.interacting = true;
	ship.interactStation = station;
	ship.menuIndex = Math.max(0, getStationMenuItems(station, ship).findIndex(item => item.selectable));
	ship.deployConfirm = false;
	// Halt all movement — momentum is dumped on docking
	ship.vx = 0;
	ship.vy = 0;
	ship.angularVel = 0;
	ship.autoFlipping = false;
	ship.steering = false;
}

/** While docked: stay put, refuel and resupply. */
function updateDocked(dt, nearby) {
	const station = ship.interactStation;
	resetThrusters();
	if (Math.hypot(station.x - ship.x, station.y - ship.y) > stationDrawSize(station) + INTERACT_RANGE + 20) {
		undock();
	}
	const fuelMax = shipFuelMax(ship);
	ship.refueling = true;
	ship.refuelStations = ship.interacting && ship.fuel < fuelMax ? [station] : [];
	ship.fuel = Math.min(fuelMax, ship.fuel + REFUEL_RATE * dt);
	ship.lifeSupport = shipO2Max(ship);
	if (station.level >= STATION_HULL_REPAIR_LV) ship.hp = ship.maxHp;
	// Stations keep collecting while the ship is docked
	collectResources(dt, nearby, false);
	advanceGameTime(dt);
}

// ── Respawn ────────────────────────────────────────────────

function updateDead(dt) {
	ship.deathTime += dt;
	advanceGameTime(dt);
	if (ship.deathCause === 'VESSEL DESTROYED') {
		for (let i = explosionParts.length - 1; i >= 0; i--) {
			const p = explosionParts[i];
			p.x += p.vx * dt;
			p.y += p.vy * dt;
			p.vx *= 0.98;
			p.vy *= 0.98;
			p.life -= dt;
			if (p.life <= 0) explosionParts.splice(i, 1);
		}
	} else {
		// Life support death — the ship keeps drifting
		ship.x += ship.vx * dt;
		ship.y += ship.vy * dt;
		ship.angle += ship.angularVel * dt;
	}
	if (respawnRequested || (ship.deathTime > 1.5 && keys['KeyR'])) {
		respawnRequested = false;
		respawn();
	}
}

/** Start again at the system's spawn point with full tanks and an empty hold. Upgrades and ramjet parts are kept. */
function respawn() {
	const { upgrades, starshipComponents, dockedWithRamjet } = ship;
	const spawn = getSystemSpawn();
	resetShipTo(spawn.x, spawn.y, spawn.angle);
	Object.assign(ship, { upgrades, starshipComponents, dockedWithRamjet });
	ship.maxHp = shipMaxHp(ship);
	ship.hp = ship.maxHp;
	ship.fuel = shipFuelMax(ship);
	ship.lifeSupport = shipO2Max(ship);
}

// ── Main update ────────────────────────────────────────────

export function update(dt, canvas) {
	ship.maxHp = shipMaxHp(ship);
	setHoveredStation(null);

	handleTaps();

	// Zoom — +/- keys, mouse wheel and pinching
	setZoom(zoom * consumePinch());
	const wheel = consumeWheelDelta();
	if (wheel < 0 || justPressed['Equal'] || justPressed['NumpadAdd']) setZoom(zoom * 1.15);
	if (wheel > 0 || justPressed['Minus'] || justPressed['NumpadSubtract']) setZoom(zoom / 1.15);

	if (enteringSystem) {
		clearJustPressed();
		return;
	}
	if (justPressed['KeyT']) {
		toggleInventory();
		clearJustPressed();
		return;
	}
	if (ship.inventoryOpen) {
		// In interstellar space the inventory can only be looked at
		if (universe.mode === 'local') updateInventory();
		else if (justPressed['Escape'] || justPressed['Tab']) closeInventory();
		clearJustPressed();
		return;
	}
	if (handleBackKey() || menuOpen) {
		clearJustPressed();
		return;
	}
	if (universe.mode === 'interstellar') {
		updateInterstellar(dt, canvas);
		return;
	}
	if (ship.dead) {
		clearJustPressed();
		updateDead(dt);
		return;
	}

	if (justPressed['KeyF']) toggleDock();
	if (ship.interacting) updateStationMenu();
	const autoFlipPressed = justPressed['KeyR'];
	const nearby = objectsNearShip(canvas);
	let controls = null;
	if (!ship.interacting) {
		controls = { ...readPointer(canvas, nearby), ...readWidget(canvas) };
		setHoveredStation(controls.hovered);
		if (controls.dock) dockWith(controls.dock);
	}
	clearJustPressed();

	if (ship.deployMessageTime > 0) {
		ship.deployMessageTime -= dt;
		if (ship.deployMessageTime <= 0) {
			ship.deployMessage = '';
			ship.deployMessageTime = 0;
		}
	}

	if (ship.interacting) {
		updateDocked(dt, nearby);
		return;
	}

	fly(dt, autoFlipPressed, controls);

	// God mode — restore fuel, hp, and life support
	if (godMode) {
		ship.fuel = shipFuelMax(ship);
		ship.hp = ship.maxHp;
		ship.lifeSupport = shipO2Max(ship);
	}

	// Gravity from nearby planets — range proportional to planet size
	const gravity = gravityAt(ship.x, ship.y, nearby.filter(obj => obj.type === 'planet'));
	ship.vx += gravity.ax * dt;
	ship.vy += gravity.ay * dt;

	// System boundary gravity — pulls ship back toward center beyond the edge
	const sysLayout = getCurrentSystemLayout();
	if (sysLayout) {
		const distFromCenter = Math.hypot(ship.x, ship.y);
		if (distFromCenter > sysLayout.radius) {
			const overshoot = distFromCenter - sysLayout.radius;
			const strength = SYSTEM_BOUNDARY_GRAVITY * Math.min(1, overshoot / SYSTEM_BOUNDARY_FADE);
			ship.vx -= (ship.x / distFromCenter) * strength * dt;
			ship.vy -= (ship.y / distFromCenter) * strength * dt;
		}
	}

	// Integrate position
	ship.x += ship.vx * dt;
	ship.y += ship.vy * dt;
	ship.angle += ship.angularVel * dt;
	advanceGameTime(dt);

	// The ramjet moves with the ship while attached
	if (ship.dockedWithRamjet) {
		universe.starshipX = ship.x;
		universe.starshipY = ship.y;
		universe.starshipAngle = ship.angle;
	}

	// Station proximity: docking, remote refuel and resupply
	const fuelMax = shipFuelMax(ship);
	let o2Supplied = false;
	ship.refueling = false;
	ship.refuelStations = [];
	ship.nearStation = null;
	let nearestDist = Infinity;
	const stations = [];
	for (const obj of nearby) {
		if (obj.type !== 'station' && obj.type !== 'starship') continue;
		const dist = Math.hypot(obj.x - ship.x, obj.y - ship.y);
		const size = obj.type === 'station' ? stationDrawSize(obj) : obj.size;
		const dockRange = obj.type === 'station' ? stationDockRange(obj) : size + INTERACT_RANGE;
		if (dist < dockRange && dist < nearestDist) {
			nearestDist = dist;
			ship.nearStation = obj;
		}
		if (obj.type !== 'station') continue;
		stations.push(obj);
		if (dist >= size + REFUEL_RANGE) continue;
		if (obj.level >= STATION_REMOTE_REFUEL_LV) {
			ship.refueling = true;
			if (ship.fuel < fuelMax) ship.refuelStations.push(obj);
			ship.fuel = Math.min(fuelMax, ship.fuel + REFUEL_RATE * dt);
		}
		if (obj.level >= STATION_REMOTE_O2_LV) o2Supplied = true;
	}
	if (ship.dockedWithRamjet) ship.nearStation = ATTACHED_RAMJET;

	// Cargo generation — stations periodically generate cargo for other stations in a wider range
	for (const st of stations) {
		if (gameTime - st.lastCargoGenTime > CARGO_GEN_INTERVAL) {
			const destinations = objectsNear(st.x, st.y, CARGO_SEARCH_RANGE).filter(obj => obj.type === 'station');
			generateStationCargo(st, destinations, gameTime);
		}
	}

	collectResources(dt, nearby, true);
	collectPickups(nearby);

	// Life support — drains over time, refilled by stations that supply oxygen
	if (o2Supplied) {
		ship.lifeSupport = shipO2Max(ship);
	} else {
		const drainMult = ship.fuel <= 0 ? LIFE_SUPPORT_NO_FUEL_MULT : 1;
		ship.lifeSupport = Math.max(0, ship.lifeSupport - LIFE_SUPPORT_DRAIN * drainMult * dt);
	}
	if (ship.lifeSupport <= 0) {
		die('LIFE SUPPORT FAILURE');
		return;
	}

	applyDamage(dt, nearby);
	if (ship.hp <= 0) {
		die('VESSEL DESTROYED');
		spawnExplosion();
	}
}

/** Thrusters, rotation and auto flip, from the keys held and the controls read from the pointer and the flight widget. */
function fly(dt, autoFlipPressed, controls) {
	const mass = shipMass(ship, idealRocketMode);
	const rcs = (RCS_FORCE + getUpgradeBonus(ship, 'rcs')) / mass;
	const drive = (MAIN_DRIVE_FORCE + getUpgradeBonus(ship, 'engine')) / mass;
	const torque = RCS_TORQUE / mass;
	const cos = Math.cos(ship.angle);
	const sin = Math.sin(ship.angle);
	const hasFuel = godMode || ship.fuel > 0;

	resetThrusters();

	const rcsBurn = (ax, ay, flag) => {
		ship.vx += ax * rcs * dt;
		ship.vy += ay * rcs * dt;
		ship.fuel -= RCS_FUEL_RATE * dt;
		thrusters[flag] = true;
	};
	const killRotation = () => {
		if (Math.abs(ship.angularVel) <= 0.001) return;
		ship.angularVel -= Math.sign(ship.angularVel) * Math.min(torque * dt, Math.abs(ship.angularVel));
		ship.fuel -= ROTATION_FUEL_RATE * dt;
		if (ship.angularVel > 0.001) thrusters.rotateCCW = true;
		else if (ship.angularVel < -0.001) thrusters.rotateCW = true;
	};

	// Manual rotation overrides steering by pointer
	const turnLeft = keys['KeyQ'];
	const turnRight = keys['KeyE'];
	const killVelocity = keys['KeyZ'] || controls.killVelocity;
	const manualRotation = turnLeft || turnRight || keys['KeyX'] || killVelocity;
	if (manualRotation || !hasFuel) ship.steering = false;
	else ship.fuel -= ROTATION_FUEL_RATE * steer(controls.heading, dt, torque) * dt;

	if (hasFuel) {
		if (controls.rcs !== null) {
			// Forward and sideways thrusters share the push, each burning fuel for its part
			const forward = Math.cos(controls.rcs - ship.angle);
			const starboard = Math.sin(controls.rcs - ship.angle);
			ship.vx += Math.cos(controls.rcs) * rcs * dt;
			ship.vy += Math.sin(controls.rcs) * rcs * dt;
			ship.fuel -= RCS_FUEL_RATE * (Math.abs(forward) + Math.abs(starboard)) * dt;
			if (forward > 0.1) thrusters.rearFwd = true;
			if (forward < -0.1) thrusters.frontBrk = true;
			if (starboard > 0.1) thrusters.leftR = true;
			if (starboard < -0.1) thrusters.rightL = true;
		}
		if (keys['KeyW']) rcsBurn(cos, sin, 'rearFwd');
		if (keys['KeyS']) rcsBurn(-cos, -sin, 'frontBrk');
		if (keys['KeyA']) rcsBurn(sin, -cos, 'rightL');
		if (keys['KeyD']) rcsBurn(-sin, cos, 'leftR');
		if (turnLeft) {
			ship.angularVel -= torque * dt;
			ship.fuel -= ROTATION_FUEL_RATE * dt;
			thrusters.rotateCCW = true;
		}
		if (turnRight) {
			ship.angularVel += torque * dt;
			ship.fuel -= ROTATION_FUEL_RATE * dt;
			thrusters.rotateCW = true;
		}
		// X = kill rotation only (preserve velocity)
		if (keys['KeyX']) killRotation();
		// Z or middle-click = kill rotation and velocity
		if (killVelocity) {
			const speed = Math.hypot(ship.vx, ship.vy);
			if (speed > 0) {
				const reduction = Math.min(rcs * dt, speed);
				ship.vx -= (ship.vx / speed) * reduction;
				ship.vy -= (ship.vy / speed) * reduction;
				ship.fuel -= RCS_FUEL_RATE * dt;
				const localVx = ship.vx * cos + ship.vy * sin;
				const localVy = -ship.vx * sin + ship.vy * cos;
				if (localVx > 1) thrusters.frontBrk = true;
				if (localVx < -1) thrusters.rearFwd = true;
				if (localVy > 1) thrusters.rightL = true;
				if (localVy < -1) thrusters.leftR = true;
			}
			killRotation();
		}
		// SPACE = main drive
		if (keys['Space'] || controls.thrust) {
			ship.vx += cos * drive * dt;
			ship.vy += sin * drive * dt;
			ship.fuel -= MAIN_DRIVE_FUEL_RATE * dt;
			thrusters.mainDrive = true;
		}
	}

	// R = toggle auto-flip (rotate to point opposite of velocity)
	if (autoFlipPressed && ship.upgrades.autoflip > 0) {
		ship.autoFlipping = !ship.autoFlipping;
		ship.autoFlipTarget = null;
	}
	// Manual rotation and steering cancel auto-flip
	if (manualRotation || ship.steering || !hasFuel) ship.autoFlipping = false;
	if (ship.autoFlipping) autoFlip(dt, torque);

	ship.fuel = Math.max(0, ship.fuel);
}

/** The same angle as a turn the short way round, from -PI to PI. */
function shortestTurn(angle) {
	const TAU = Math.PI * 2;
	return ((angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

/**
 * Change the ship's spin so that it turns by `error` and ends up spinning at `targetSpin`.
 * Returns the throttle used, from 0 to 1.
 */
function spinToward(error, targetSpin, dt, torque) {
	// The spin to have at this distance: the fastest that can still brake in time, easing
	// off in proportion to the error close to the target. The margin covers frame time.
	const gain = 6;
	const braking = torque * 0.85;
	const easeZone = braking / (gain * gain);
	const distance = Math.abs(error);
	const spin = distance < easeZone
		? gain * distance
		: Math.sqrt(2 * braking * (distance - easeZone / 2));
	const wanted = targetSpin + Math.sign(error) * Math.min(spin, AUTO_FLIP_MAX_SPIN);
	const maxChange = torque * dt;
	const change = Math.max(-maxChange, Math.min(maxChange, wanted - ship.angularVel));
	ship.angularVel += change;
	const throttle = maxChange > 0 ? Math.abs(change) / maxChange : 0;
	if (throttle > 0.1) {
		if (change > 0) thrusters.rotateCW = true; else thrusters.rotateCCW = true;
	}
	return throttle;
}

/**
 * Turn the ship to a heading. When the heading goes away, stop the turn wherever it got to.
 * Returns the turning throttle used, from 0 to 1.
 */
function steer(heading, dt, torque) {
	if (heading === null) {
		if (!ship.steering) return 0;
		const throttle = spinToward(0, 0, dt, torque);
		if (Math.abs(ship.angularVel) < 0.001) {
			ship.angularVel = 0;
			ship.steering = false;
		}
		return throttle;
	}
	ship.steering = true;
	const error = shortestTurn(heading - ship.angle);
	if (Math.abs(error) < 0.03 && Math.abs(ship.angularVel) < 0.2) {
		ship.angle += error;
		ship.angularVel = 0;
		return 0;
	}
	return spinToward(error, 0, dt, torque);
}

/** Turn the ship to face away from its direction of travel. */
function autoFlip(dt, torque) {
	if (Math.hypot(ship.vx, ship.vy) < 1) {
		ship.autoFlipping = false; // no direction of travel to point away from
		return;
	}
	// Shortest signed turn to the target, worked out afresh every frame so an overshoot is
	// corrected by turning back rather than by going round again
	const targetAngle = Math.atan2(-ship.vy, -ship.vx);
	const error = shortestTurn(targetAngle - ship.angle);
	// Gravity bends the path, so turn along with the target instead of trailing behind it
	const targetSpin = ship.autoFlipTarget == null || dt <= 0
		? 0
		: Math.max(-AUTO_FLIP_MAX_SPIN, Math.min(AUTO_FLIP_MAX_SPIN, shortestTurn(targetAngle - ship.autoFlipTarget) / dt));
	ship.autoFlipTarget = targetAngle;
	if (Math.abs(error) < 0.03 && Math.abs(ship.angularVel - targetSpin) < 0.2) {
		ship.angle += error;
		ship.angularVel = 0;
		ship.autoFlipping = false;
		return;
	}
	// Partial thrust burns proportionally less
	ship.fuel -= ROTATION_FUEL_RATE * spinToward(error, targetSpin, dt, torque) * dt;
}

/** Planets always hurt; debris and asteroids only when moving through them. */
function applyDamage(dt, nearby) {
	ship.insidePlanet = false;
	ship.insideDebris = false;
	const speed = Math.hypot(ship.vx, ship.vy);
	const debrisDps = impactDps(DEBRIS_IMPACT_DPS, speed);
	const asteroidDps = impactDps(ASTEROID_IMPACT_DPS, speed);
	const shipRadius = ship.length / 2;
	for (const obj of nearby) {
		if (obj.type === 'planet') {
			const dist = Math.hypot(obj.x - ship.x, obj.y - ship.y);
			if (dist >= obj.radius) continue;
			ship.insidePlanet = true;
			const depth = 1 - dist / obj.radius;
			ship.hp -= (PLANET_DPS_BASE + depth * PLANET_DPS_DEPTH) * dt;
			// Drag — stronger near center
			const drag = 1 - Math.min(1, (PLANET_DRAG_BASE + depth * PLANET_DRAG_DEPTH) * dt);
			ship.vx *= drag;
			ship.vy *= drag;
			ship.angularVel *= drag;
		} else if (obj.type === 'asteroid' && asteroidDps > 0) {
			if (Math.hypot(obj.x - ship.x, obj.y - ship.y) < obj.radius + ship.width / 2) {
				ship.insideDebris = true;
				ship.hp -= asteroidDps * dt;
			}
		} else if (obj.type === 'debris' && debrisDps > 0) {
			for (const p of obj.pieces) {
				if (Math.hypot(obj.x + p.ox - ship.x, obj.y + p.oy - ship.y) < p.r + shipRadius) {
					ship.insideDebris = true;
					ship.hp -= debrisDps * dt;
				}
			}
		}
	}
	ship.hp = Math.max(0, ship.hp);
}

// ── Interstellar Mode ──────────────────────────────────────

/** Put the ship, carrying the ramjet, into interstellar space where it last was there. */
function launchInterstellar() {
	ship.dockedWithRamjet = false;
	universe.starshipPlaced = false; // it leaves this system with the ship
	switchToInterstellar();
	stationCollecting.length = 0;
	ship.x = universe.interstellarX;
	ship.y = universe.interstellarY;
	ship.vx = universe.interstellarVx;
	ship.vy = universe.interstellarVy;
	ship.angle = universe.interstellarAngle;
	ship.angularVel = 0;
}

/** Arrive in a star's system at a safe spot, with the starship attached and full tanks. */
function visitStar(star) {
	// Save interstellar position
	universe.interstellarX = ship.x;
	universe.interstellarY = ship.y;
	universe.interstellarVx = ship.vx;
	universe.interstellarVy = ship.vy;
	universe.interstellarAngle = ship.angle;
	enteringSystem = true;
	switchToSystem(star.systemSeed || universe.homeSystemSeed, star.isHome ? 'Home' : star.name).then(() => {
		const spawn = getSystemSpawn();
		ship.dockedWithRamjet = true;
		universe.starshipPlaced = true;
		universe.starshipX = spawn.x;
		universe.starshipY = spawn.y;
		universe.starshipAngle = spawn.angle;
		ship.x = spawn.x;
		ship.y = spawn.y;
		ship.vx = 0;
		ship.vy = 0;
		ship.angle = spawn.angle;
		ship.angularVel = 0;
		ship.fuel = shipFuelMax(ship);
		ship.lifeSupport = shipO2Max(ship);
	}).catch((e) => {
		console.error('Could not enter the system:', e);
	}).finally(() => {
		enteringSystem = false;
	});
}

function updateInterstellar(dt, canvas) {
	// Nearest star in range, for the visit prompt
	universe.nearStar = null;
	let nearestDist = Infinity;
	for (const star of starsNear(ship.x, ship.y, INTERSTELLAR_STAR_VISIT_RANGE + INTERSTELLAR_STAR_MAX_RADIUS)) {
		const dist = Math.hypot(star.x - ship.x, star.y - ship.y);
		if (dist < INTERSTELLAR_STAR_VISIT_RANGE + star.radius && dist < nearestDist) {
			nearestDist = dist;
			universe.nearStar = star;
		}
	}

	// Visit star with [F]
	const visit = justPressed['KeyF'] && universe.nearStar && Math.hypot(ship.vx, ship.vy) < INTERSTELLAR_STAR_VISIT_MAX_VEL;
	const controls = readWidget(canvas);
	clearJustPressed();
	if (visit) {
		visitStar(universe.nearStar);
		return;
	}

	// Rotation and forward thrust only. No Z kill — the ramjet has no brakes in interstellar space,
	// so the player must turn round and thrust the other way to slow down.
	resetThrusters();
	const turnLeft = keys['KeyQ'];
	const turnRight = keys['KeyE'];
	if (turnLeft) {
		ship.angularVel -= INTERSTELLAR_ROTATION_SPEED * dt;
		thrusters.rotateCCW = true;
	}
	if (turnRight) {
		ship.angularVel += INTERSTELLAR_ROTATION_SPEED * dt;
		thrusters.rotateCW = true;
	}
	if (turnLeft || turnRight) ship.steering = false;
	else steer(controls.heading, dt, INTERSTELLAR_ROTATION_SPEED);
	if (keys['Space'] || controls.thrust) {
		ship.vx += Math.cos(ship.angle) * INTERSTELLAR_THRUST * dt;
		ship.vy += Math.sin(ship.angle) * INTERSTELLAR_THRUST * dt;
		thrusters.mainDrive = true;
	}

	ship.x += ship.vx * dt;
	ship.y += ship.vy * dt;
	ship.angle += ship.angularVel * dt;
	advanceGameTime(dt);
}

// ── Resources ──────────────────────────────────────────────

/** Objects in the chunks around the ship: the larger of screen range and gravity range, so stations
 *  are found before their effects become visible (prevents pop-in of gravity and science claiming). */
function objectsNearShip(canvas) {
	const z = Math.max(0.15, zoom || 1);
	return objectsNear(ship.x, ship.y, Math.max(canvas.width / 2 / z + 200, canvas.height / 2 / z + 200, MAX_GRAVITY_RANGE + CHUNK_SIZE));
}

/** Add science from a planet to a store of science (a ship's or a station's). */
function addScience(store, key, planet, systemSeed, amount) {
	if (!store[key]) {
		const planetName = planet.name || `UNK-${Math.abs((planet.x * 73 + planet.y * 37) | 0).toString(36).toUpperCase().slice(0, 4)}`;
		store[key] = { amount: 0, planetName, planetX: planet.x, planetY: planet.y, planetColor: planet.color1, systemSeed };
	}
	store[key].amount += amount;
}

/** Gather science and minerals for nearby stations and, unless it is docked, for the ship. */
function collectResources(dt, nearby, shipGathers) {
	const stations = nearby.filter(obj => obj.type === 'station');
	// Stars sit at the same coordinates in every system, so other systems' keys name theirs
	const systemSeed = universe.currentSystemSeed;
	const keySuffix = systemSeed === universe.homeSystemSeed ? '' : `@${systemSeed}`;
	// The Mining Laser upgrade speeds up the ship's harvesting, but not the stations'
	const miningMult = 1 + getUpgradeBonus(ship, 'mining');
	const shipGather = (rate, dist, range) => {
		if (!shipGathers || dist >= range) return;
		ship.mineralAccum += rate * miningMult * (1 - dist / range) * dt;
		ship.gatheringMinerals = true;
	};

	ship.gatheringScience = [];
	ship.gatheringMinerals = false;
	stationCollecting.length = 0;

	for (const obj of nearby) {
		const shipDist = Math.hypot(obj.x - ship.x, obj.y - ship.y);
		if (obj.type === 'planet') {
			// A station in the planet's gravity field gathers its science; otherwise the ship can
			const range = obj.radius * GRAVITY_RANGE_MULT;
			const key = `${obj.x},${obj.y}${keySuffix}`;
			const station = stations.find(st => Math.hypot(st.x - obj.x, st.y - obj.y) < range);
			if (station) {
				const proximity = 1 - Math.hypot(station.x - obj.x, station.y - obj.y) / range;
				addScience(station.science, key, obj, systemSeed, SCIENCE_COLLECT_RATE * proximity * dt);
				stationCollecting.push({ station, body: obj, color: readable(obj.color1) });
			} else if (shipGathers && shipDist < range && shipDist > 5) {
				addScience(ship.science, key, obj, systemSeed, SCIENCE_COLLECT_RATE * (1 - shipDist / range) * dt);
				ship.gatheringScience.push(key);
			}
		} else if (obj.type === 'asteroid') {
			const station = stations.find(st => st.onAsteroid
				&& Math.abs(st.onAsteroid.x - obj.x) < 1 && Math.abs(st.onAsteroid.y - obj.y) < 1);
			if (station) mineAsteroid(station, obj, dt);
			else shipGather(MINERAL_COLLECT_RATE, shipDist, obj.radius + MINERAL_COLLECT_RANGE);
		} else if (obj.type === 'debris') {
			shipGather(MINERAL_DEBRIS_RATE, shipDist, MINERAL_DEBRIS_RANGE);
		}
	}

	// Commit whole accumulated mineral units to inventory, capped by hold space.
	// What doesn't fit is lost. Keeping it would fill any space that frees up later.
	if (ship.mineralAccum >= 1) {
		const whole = Math.floor(ship.mineralAccum);
		ship.minerals += Math.min(whole, shipCargoFree(ship));
		ship.mineralAccum -= whole;
	}
}

/** Fly into loose minerals to scoop them up, as much as the hold has room for. */
function collectPickups(nearby) {
	for (const obj of nearby) {
		if (obj.type !== 'mineral-pickup') continue;
		if (Math.hypot(obj.x - ship.x, obj.y - ship.y) > MINERAL_PICKUP_RANGE + obj.radius) continue;
		const take = Math.min(obj.amount, Math.floor(shipCargoFree(ship)));
		if (take <= 0) {
			if (ship.deployMessageTime <= 0) showMessage('Hold full', 1.5);
			continue;
		}
		ship.minerals += take;
		takeFromPickup(obj, take);
		showMessage(`+${take} minerals`, 1.5);
	}
}

/** A station on an asteroid mines it: toward its next level first, then a surplus the player can collect. */
function mineAsteroid(station, asteroid, dt) {
	const amount = MINERAL_COLLECT_RATE * dt;
	const reqs = levelReqs(station.level);
	if (reqs && station.storedMinerals < reqs[1]) {
		station.storedMinerals += amount;
		tryLevelUp(station);
	} else {
		const cap = stationMineralCap(station);
		if ((station.minedMinerals || 0) >= cap) return;
		station.minedMinerals = Math.min(cap, (station.minedMinerals || 0) + amount);
	}
	stationCollecting.push({ station, body: asteroid, color: MINERAL_COLOR });
}
