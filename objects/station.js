import {
	STATION_LEVEL_REQS, STATION_VOLUNTEER_AMOUNT, STATION_CORE_MIN_LEVEL, FONT_FAMILY, INTERACT_RANGE,
	FUEL_MAX, LIFE_SUPPORT_MAX,
	CARGO_CAPACITY, CARGO_BASE_PER_DEST, CARGO_LEVEL_MULT,
	CARGO_MAX_DESTS_BASE, CARGO_MAX_DESTS_PER_LV,
	CARGO_DELIVERY_DIST_SCALE, CARGO_DELIVERY_BASE_RESEARCH, CARGO_DELIVERY_BASE_MIN,
	STATION_HULL_REPAIR_LV, STATION_REMOTE_REFUEL_LV, STATION_REMOTE_O2_LV,
	STATION_MINERAL_CAP_BASE, STATION_MINERAL_CAP_PER_LV,
	SHIP_UPGRADES,
	STARSHIP_COMPONENT_MIN_LEVEL, STARSHIP_COMPONENT_TYPES,
	STARSHIP_COMPONENT_COST_RESEARCH, STARSHIP_COMPONENT_COST_MIN,
	RESEARCH_DIST_SCALE, RESEARCH_INTERSTELLAR_DIST, formatAmount,
	SHIP_DRY_MASS, FUEL_MASS, CARGO_MASS, RAMJET_MASS, SHIP_MAX_HP,
} from '../constants.js';
import { universe, hoveredStation } from '../state.js';
import { drawOutlinedText, drawPie, queueLabel } from '../labels.js';
import { drawAtom, drawGem, shade, MINERAL_COLOR, RESEARCH_COLOR } from '../icons.js';
import { drawRangeCircle } from './range-circle.js';

// Loaded before any station is generated, so every station gets a real name
const STATION_PREFIXES = await fetch('station-prefixes.json')
	.then(r => r.json())
	.catch(() => ['Outpost']);

const STATION_SUFFIXES = ['Outpost', 'Beacon', 'Relay', 'Array', 'Platform'];

// Greek letters used as designators to guarantee uniqueness
const DESIGNATORS = [
	'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta',
	'Iota', 'Kappa', 'Lambda', 'Sigma', 'Tau', 'Omega', 'Rho', 'Phi',
];

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const LEVEL_COLOR = 'rgb(90,230,110)';
const PIE_EMPTY_COLOR = 'rgb(20,25,33)';

/** A station level as shown to the player. */
export function levelNumeral(level) {
	return ROMAN_NUMERALS[level - 1] || String(level);
}

/** Get the research and minerals required to reach the next level. Returns [research, minerals] or null if max. */
export function levelReqs(level) {
	const idx = level - 1; // level 1 needs index 0 to reach level 2
	if (idx < 0 || idx >= STATION_LEVEL_REQS.length) return null;
	return STATION_LEVEL_REQS[idx];
}

/** Check if a station can level up, and if so, do it. Returns true if level changed. */
export function tryLevelUp(station) {
	const reqs = levelReqs(station.level);
	if (!reqs) return false;
	const [resNeeded, minNeeded] = reqs;
	if (station.storedResearch >= resNeeded && station.storedMinerals >= minNeeded) {
		station.storedResearch -= resNeeded;
		station.storedMinerals -= minNeeded;
		station.level++;
		// Award a station core on each level-up at or above the core threshold
		if (station.level >= STATION_CORE_MIN_LEVEL) {
			station.coresAvailable = (station.coresAvailable || 0) + 1;
		}
		// Check for further level-ups with remaining resources
		tryLevelUp(station);
		return true;
	}
	return false;
}

// ── Station name registry ──────────────────────────────────
// Maps station IDs to their current display name. Updated whenever a station
// is generated, renamed, or leveled up. Used to resolve cargo destination names.
const stationNameRegistry = {};

/** Register or update a station's name in the registry. */
export function registerStationName(station) {
	stationNameRegistry[station.id] = station.name;
}

/** Look up a station's current name by ID. Falls back to the provided default. */
export function lookupStationName(id, fallback) {
	return stationNameRegistry[id] || fallback || id;
}

/** The id of a station at this position: unique, as stations are kept apart. */
export function stationId(x, y) {
	return `st_${Math.round(x)}_${Math.round(y)}`;
}

function simpleHash(str) {
	let h = 0;
	for (let i = 0; i < str.length; i++) {
		h = ((h << 5) - h + str.charCodeAt(i)) | 0;
	}
	return Math.abs(h);
}

/** Population scales with level — gives the station personality. */
export function stationPopulation(station) {
	const base = simpleHash(station.basePrefix) % 40 + 10;
	return Math.floor(base * Math.pow(1.8, station.level - 1));
}

/** Maximum approach speed allowed to dock at this station. Scales as level^2.5. */
export function stationMaxDockSpeed(station) {
	return Math.pow(station.level, 2.5);
}

// ── Cargo ──────────────────────────────────────────────────

/** Total cargo hold usage (minerals + cargo items). */
export function shipCargoUsed(ship) {
	let total = Math.floor(ship.minerals);
	for (const c of ship.cargo) total += Math.floor(c.amount);
	return total;
}

/** Current ship mass. Fuel and cargo only have mass in ideal rocket mode. */
export function shipMass(ship, idealRocket) {
	let mass = SHIP_DRY_MASS;
	if (ship.dockedWithRamjet) mass += RAMJET_MASS;
	if (idealRocket) mass += ship.fuel * FUEL_MASS + shipCargoUsed(ship) * CARGO_MASS;
	return mass;
}

/** Effective fuel max including upgrades. */
export function shipFuelMax(ship) {
	return FUEL_MAX + getUpgradeBonus(ship, 'fuel');
}

/** Effective O2 max including upgrades. */
export function shipO2Max(ship) {
	return LIFE_SUPPORT_MAX + getUpgradeBonus(ship, 'o2');
}

/** Effective hull strength including upgrades. */
export function shipMaxHp(ship) {
	return SHIP_MAX_HP + getUpgradeBonus(ship, 'hull');
}

/** Effective cargo capacity including upgrades. */
export function shipCargoCapacity(ship) {
	return Math.floor(CARGO_CAPACITY + getUpgradeBonus(ship, 'cargo'));
}

/** Remaining cargo capacity. */
export function shipCargoFree(ship) {
	return Math.max(0, shipCargoCapacity(ship) - shipCargoUsed(ship));
}

/**
 * Rows of the inventory's hold section, in order: what the ship carries, then what can be done with
 * the ramjet. Each has a type, and a label and amount to show.
 */
export function getHoldItems(ship) {
	const items = [];
	if (ship.minerals > 0) items.push({ type: 'minerals', label: 'Minerals', amount: ship.minerals });
	ship.cargo.forEach((c, index) => items.push({ type: 'cargo', index, label: `Cargo \u2192 ${lookupStationName(c.destId, c.destName)}`, amount: c.amount }));
	if (ship.hasStationCore) items.push({ type: 'core', label: 'Station Core', amount: 1 });
	const comps = STARSHIP_COMPONENT_TYPES.filter(c => ship.starshipComponents[c]);
	for (const c of comps) items.push({ type: 'component', label: `Ramjet: ${c}`, amount: 1 });
	if (comps.length === STARSHIP_COMPONENT_TYPES.length) items.push({ type: 'assemble', label: 'Assemble Starship', amount: 0 });
	if (ship.dockedWithRamjet) {
		items.push({ type: 'launch-interstellar', label: 'Enter Interstellar Space', amount: 0 });
		items.push({ type: 'salvage-ramjet', label: 'Salvage Ramjet', amount: 0 });
	}
	return items;
}

/** Generate cargo for a station based on nearby stations. Called from update.js. */
export function generateStationCargo(station, nearbyStations, gameTime) {
	if (!station.availableCargo) station.availableCargo = [];
	station.lastCargoGenTime = gameTime;

	const level = station.level || 1;
	const maxDests = CARGO_MAX_DESTS_BASE + (level - 1) * CARGO_MAX_DESTS_PER_LV;

	// Filter out self, sort by distance for variety
	const candidates = nearbyStations
		.filter(s => s.id !== station.id)
		.sort((a, b) => {
			const da = (a.x - station.x) ** 2 + (a.y - station.y) ** 2;
			const db = (b.x - station.x) ** 2 + (b.y - station.y) ** 2;
			return da - db;
		});

	if (!candidates.length) return;

	// Pick destinations — mix of near and far
	const dests = candidates.slice(0, Math.min(maxDests, candidates.length));

	for (const dest of dests) {
		// Skip if cargo for this destination already exists
		if (station.availableCargo.some(c => c.destId === dest.id)) continue;
		const amount = CARGO_BASE_PER_DEST + level * CARGO_LEVEL_MULT;
		station.availableCargo.push({
			destId: dest.id,
			destName: dest.name,
			destX: dest.x,
			destY: dest.y,
			amount,
		});
	}
}

/** How much cargo on the ship is destined for this station. */
function deliverableAmount(ship, station) {
	let total = 0;
	for (const c of ship.cargo) {
		if (c.destId === station.id) total += c.amount;
	}
	return total;
}

/** Deliver all cargo destined for this station. Returns { research, minerals } awarded. */
function deliverCargo(ship, station) {
	let totalRes = 0;
	let totalMin = 0;
	const remaining = [];
	for (const c of ship.cargo) {
		if (c.destId === station.id) {
			// Distance is from origin station to destination
			const dist = Math.sqrt((c.originX - station.x) ** 2 + (c.originY - station.y) ** 2);
			const distMult = 1 + dist / CARGO_DELIVERY_DIST_SCALE;
			const res = Math.floor(CARGO_DELIVERY_BASE_RESEARCH * c.amount * distMult * (0.8 + Math.random() * 0.4));
			const min = Math.floor(CARGO_DELIVERY_BASE_MIN * c.amount * distMult * (0.8 + Math.random() * 0.4));
			totalRes += res;
			totalMin += min;
		} else {
			remaining.push(c);
		}
	}
	ship.cargo = remaining;
	station.storedResearch += totalRes;
	station.storedMinerals += totalMin;
	tryLevelUp(station);
	return { research: totalRes, minerals: totalMin };
}

/** Pick up one of a station's cargo offers by index, or all of them, up to the free hold space. Returns the amount picked up. */
export function pickUpCargo(ship, station, index = 'all') {
	const offers = station.availableCargo || [];
	let free = shipCargoFree(ship);
	let picked = 0;
	for (const c of index === 'all' ? offers : [offers[index]]) {
		if (!c || free <= 0) continue;
		const take = Math.min(c.amount, free);
		ship.cargo.push({
			destId: c.destId,
			destName: c.destName,
			destX: c.destX,
			destY: c.destY,
			originId: station.id,
			originName: station.name,
			originX: station.x,
			originY: station.y,
			amount: take,
		});
		c.amount -= take;
		free -= take;
		picked += take;
	}
	station.availableCargo = offers.filter(c => c.amount > 0);
	return picked;
}

// ── Ship Upgrades ──────────────────────────────────────────

/** Cost of the next install of an upgrade, given current install count. */
function upgradeCost(upgDef, currentCount) {
	return Math.ceil(upgDef.baseCost * Math.pow(upgDef.costMult, currentCount));
}

/** Effect gained from the nth install (0-indexed). */
function upgradeEffect(upgDef, installIndex) {
	return upgDef.baseEffect * Math.pow(upgDef.effectDecay, installIndex);
}

/** Total effect from all installs of an upgrade. */
function upgradeTotalEffect(upgDef, count) {
	let total = 0;
	for (let i = 0; i < count; i++) total += upgradeEffect(upgDef, i);
	return total;
}

/** Max installs allowed at a given station level. */
function upgradeMaxInstalls(upgDef, stationLevel) {
	if (stationLevel < upgDef.minLevel) return 0;
	return Math.min(9, upgDef.maxPerLv * stationLevel);
}

/** Build upgrade sub-items for the station menu. */
function getUpgradeItems(station, ship) {
	const level = station.level || 1;
	return SHIP_UPGRADES.map(u => {
		const count = ship.upgrades[u.id] || 0;
		const max = upgradeMaxInstalls(u, level);
		const cost = upgradeCost(u, count);
		const canAfford = (station.storedMinerals || 0) >= cost;

		let status;
		if (level < u.minLevel) {
			status = `Lv ${levelNumeral(u.minLevel)}`;
		} else if (count >= max) {
			status = `${count}/${max} Max`;
		} else {
			status = `${count}/${max}`;
		}

		return {
			id: `upgrade-${u.id}`,
			name: u.name,
			status,
			active: level >= u.minLevel,
			costs: { minerals: cost },
			showCosts: level >= u.minLevel && count < max,
			selectable: level >= u.minLevel && count < max && canAfford,
		};
	});
}

/** Get the total bonus for a specific upgrade on the ship. */
export function getUpgradeBonus(ship, upgradeId) {
	const u = SHIP_UPGRADES.find(u => u.id === upgradeId);
	if (!u) return 0;
	return upgradeTotalEffect(u, ship.upgrades[upgradeId] || 0);
}

/** Install an upgrade on the ship. Returns true if successful. */
function installUpgrade(upgradeId, station, ship) {
	const u = SHIP_UPGRADES.find(u => u.id === upgradeId);
	if (!u) return false;
	const count = ship.upgrades[u.id] || 0;
	const max = upgradeMaxInstalls(u, station.level || 1);
	const cost = upgradeCost(u, count);
	if (count >= max || (station.storedMinerals || 0) < cost) return false;
	station.storedMinerals -= cost;
	ship.upgrades[u.id] = count + 1;
	return true;
}

/**
 * Build the menu for a docked station: a grid of buttons, each with its `row`. The first rows have two buttons,
 * at `col` 0 (give from the ship) and 1 (take from the station); the ones below have one that spans both columns.
 * Categories (with an `items` array) open a sub-menu when activated; other items are direct actions.
 */
export function getStationMenuItems(station, ship) {
	const level = station.level || 1;
	const deliverable = deliverableAmount(ship, station);
	const cargoOffers = station.availableCargo || [];
	const hasFreeSpace = shipCargoFree(ship) >= 1;
	const pairs = [
		[
			{ id: 'give-science', ...giveScienceLabel(ship, station), icon: 'science', selectable: hasScienceToGive(ship, station) },
			{ id: 'collect-science', name: `Take ${formatAmount(stationScienceAmount(station))} Science`, icon: 'science', selectable: getStationScienceEntries(station).length > 0 },
		],
		[
			{ id: 'give-minerals', name: `Give ${formatAmount(ship.minerals)} Minerals`, icon: 'minerals', selectable: ship.minerals >= 1 },
			getMineralPickup(station, ship),
		],
		[
			{ id: 'deliver-cargo', name: `Give ${formatAmount(deliverable)} Cargo`, icon: 'cargo', selectable: deliverable > 0 },
			{
				id: 'pick-up-cargo', icon: 'cargo',
				...takeLabel(ship, 'Cargo', cargoOffers.reduce((sum, c) => sum + c.amount, 0), `to ${cargoOffers.length} station${cargoOffers.length === 1 ? '' : 's'}`),
				selectable: cargoOffers.length > 0 && hasFreeSpace,
			},
		],
	];

	// All 4 starship components are available, but once one is bought the station is spent
	const compItems = STARSHIP_COMPONENT_TYPES.map(compType => {
		const carried = ship.starshipComponents[compType];
		const costMet = station.storedResearch >= STARSHIP_COMPONENT_COST_RESEARCH && station.storedMinerals >= STARSHIP_COMPONENT_COST_MIN;
		const forSale = level >= STARSHIP_COMPONENT_MIN_LEVEL && !station.componentSold;
		let status = '';
		if (level < STARSHIP_COMPONENT_MIN_LEVEL) status = `Lv ${levelNumeral(STARSHIP_COMPONENT_MIN_LEVEL)}`;
		else if (station.componentSold) status = 'Sold Out';
		else if (carried) status = 'Carried';
		return {
			id: `build-component-${compType}`,
			name: compType,
			status,
			active: forSale,
			selectable: forSale && !carried && costMet,
			costs: { research: STARSHIP_COMPONENT_COST_RESEARCH, minerals: STARSHIP_COMPONENT_COST_MIN },
			showCosts: forSale && !carried,
		};
	});

	const coreLocked = level < STATION_CORE_MIN_LEVEL;
	const hasCore = (station.coresAvailable || 0) > 0;
	const wide = [
		{ id: 'cat-upgrades', name: 'Upgrade Ship', icon: 'upgrade', selectable: true, isCategory: true, items: getUpgradeItems(station, ship) },
		{
			id: 'get-core', name: 'Get Station Core', icon: 'core', locked: coreLocked,
			status: coreLocked ? `Lv ${levelNumeral(STATION_CORE_MIN_LEVEL)}` : ship.hasStationCore ? 'Carried' : hasCore ? 'Available' : 'Claimed',
			selectable: !coreLocked && !ship.hasStationCore && hasCore,
		},
		{ id: 'volunteer', name: 'Volunteer Work', icon: 'volunteer', status: `+${STATION_VOLUNTEER_AMOUNT}`, showResourceIcons: true, selectable: true },
		{
			id: 'cat-ramjet', name: 'Ramjet Parts', icon: 'ramjet', locked: level < STARSHIP_COMPONENT_MIN_LEVEL,
			status: level < STARSHIP_COMPONENT_MIN_LEVEL ? `Lv ${levelNumeral(STARSHIP_COMPONENT_MIN_LEVEL)}` : '',
			selectable: level >= STARSHIP_COMPONENT_MIN_LEVEL, isCategory: true, items: compItems,
		},
		{ id: 'cat-services', name: 'Services', icon: 'services', selectable: true, isCategory: true, items: getServiceItems(level) },
	];
	if (station.isDynamic) wide.push({ id: 'rename', name: 'Rename Station', icon: 'rename', selectable: true });
	wide.push({ id: 'undock', name: 'Undock', icon: 'undock', shortcut: '[F]', selectable: true });

	return [
		...pairs.flatMap((pair, row) => pair.map((item, col) => ({ ...item, row, col }))),
		...wide.map((item, i) => ({ ...item, row: pairs.length + i })),
	];
}

/** Name and status of a button to take something into the hold: how much would fit, and what limits it or else `note`. */
function takeLabel(ship, what, amount, note = '') {
	const free = shipCargoFree(ship);
	const available = Math.floor(amount);
	let status = note;
	if (available < 1) status = '';
	else if (free < 1) status = 'Hold Full';
	else if (free < available) status = `of ${formatAmount(available)}, hold limit`;
	// With a full hold, show what is being missed
	return { name: `Take ${formatAmount(free < 1 ? available : Math.min(available, free))} ${what}`, status };
}

/**
 * The button to take minerals from a station. Asteroid stations also mine a surplus, so there it opens a sub-menu
 * to choose between that and the station's level progress.
 */
function getMineralPickup(station, ship) {
	const hasFreeSpace = shipCargoFree(ship) >= 1;
	const canTakeStored = station.storedMinerals >= 1 && hasFreeSpace;
	if (!station.onAsteroid) {
		return { id: 'collect-minerals', ...takeLabel(ship, 'Minerals', station.storedMinerals), icon: 'minerals', selectable: canTakeStored };
	}
	const canTakeSurplus = hasMinedMinerals(station) && hasFreeSpace;
	return {
		id: 'cat-minerals',
		title: 'Take Minerals',
		...(hasMinedMinerals(station)
			? takeLabel(ship, 'Minerals', station.minedMinerals, 'mined surplus')
			: takeLabel(ship, 'Minerals', station.storedMinerals, 'level progress')),
		icon: 'minerals',
		selectable: canTakeSurplus || canTakeStored,
		isCategory: true,
		items: [
			// Listed first, as taking it costs no level progress
			{ id: 'collect-surplus', name: 'Mined Surplus', status: minedMineralsSummary(station), active: hasMinedMinerals(station), selectable: canTakeSurplus },
			{ id: 'collect-minerals', name: 'Level Progress', status: storedMineralsSummary(station, ship), active: station.storedMinerals >= 1, selectable: canTakeStored },
		],
	};
}

/** What the station does for the ship by itself, for information. */
function getServiceItems(level) {
	return [
		['Refuel', 1, 'Docked'],
		['O\u2082 Resupply', 1, 'Docked'],
		['Hull Repair', STATION_HULL_REPAIR_LV, 'Docked'],
		['Remote Refuel', STATION_REMOTE_REFUEL_LV, 'Active'],
		['Remote O\u2082', STATION_REMOTE_O2_LV, 'Active'],
	].map(([name, minLevel, status]) => {
		const active = level >= minLevel;
		return { name, status: active ? status : `Lv ${levelNumeral(minLevel)}`, active, selectable: false };
	});
}

/** How much science a station has gathered from nearby planets, in whole units. */
function stationScienceAmount(station) {
	return getStationScienceEntries(station).reduce((sum, { entry }) => sum + Math.floor(entry.amount), 0);
}

/** Get collectible science entries from a station. Returns [{ key, entry }]. */
export function getStationScienceEntries(station) {
	const entries = [];
	if (!station.science) return entries;
	for (const key in station.science) {
		const entry = station.science[key];
		if (entry.amount >= 1) {
			entries.push({ key, entry });
		}
	}
	entries.sort((a, b) => b.entry.amount - a.entry.amount);
	return entries;
}

/** Move the whole units of one science entry, or of all of them, from a station to the ship. Returns the amount moved. */
export function collectStationScience(station, ship, key = 'all') {
	let collected = 0;
	for (const k of key === 'all' ? Object.keys(station.science) : [key]) {
		const entry = station.science[k];
		const take = entry ? Math.floor(entry.amount) : 0;
		if (take <= 0) continue;
		if (!ship.science[k]) ship.science[k] = { ...entry, amount: 0 };
		ship.science[k].amount += take;
		entry.amount -= take;
		collected += take;
	}
	return collected;
}

/** Check if ship has any science to give to a specific station. */
function hasScienceToGive(ship, station) {
	for (const key in ship.science) {
		if (ship.science[key].amount > 0 && !stationCollectsScience(station, key)) return true;
	}
	return false;
}

/** Check if a station already collects science for a given planet key. */
function stationCollectsScience(station, key) {
	return station.science && key in station.science;
}

/** Research this station makes from each unit of science: proportional to how far away its planet is. */
export function researchPerScience(station, entry) {
	const elsewhere = entry.systemSeed != null && entry.systemSeed !== universe.currentSystemSeed;
	const dist = elsewhere
		? RESEARCH_INTERSTELLAR_DIST
		: Math.hypot(entry.planetX - station.x, entry.planetY - station.y);
	return dist / RESEARCH_DIST_SCALE;
}

/** Name and status of the button to give a station science: how much, and the research it would make. */
function giveScienceLabel(ship, station) {
	let amount = 0;
	let research = 0;
	for (const { entry } of getScienceEntries(ship, station)) {
		amount += entry.amount;
		research += entry.amount * researchPerScience(station, entry);
	}
	return { name: `Give ${formatAmount(amount)} Science`, status: amount > 0 ? `+${formatAmount(research)} research` : '' };
}

/** How many minerals an asteroid station mines beyond its level progress before it stops. */
export function stationMineralCap(station) {
	return STATION_MINERAL_CAP_BASE + station.level * STATION_MINERAL_CAP_PER_LV;
}

/** Check if an asteroid station has mined minerals available for pickup. */
function hasMinedMinerals(station) {
	return station.onAsteroid && (station.minedMinerals || 0) >= 1;
}

/** Summary of mined minerals available at an asteroid station. */
function minedMineralsSummary(station) {
	if (!hasMinedMinerals(station)) return 'None';
	return `${Math.floor(station.minedMinerals)}/${stationMineralCap(station)}`;
}

/** Short summary of the minerals in a station's level progress. */
function storedMineralsSummary(station, ship) {
	if (station.storedMinerals < 1) return 'None';
	if (shipCargoFree(ship) < 1) return 'Hold Full';
	return `${Math.floor(station.storedMinerals)} units`;
}

/**
 * Move as many whole minerals as fit from a station to the ship: from its mined surplus ('minedMinerals')
 * or from its level progress ('storedMinerals'). Returns the amount moved.
 */
function collectStationMinerals(station, ship, source) {
	const take = Math.floor(Math.min(station[source] || 0, shipCargoFree(ship)));
	if (take <= 0) return 0;
	ship.minerals += take;
	station[source] -= take;
	return take;
}

/** Get science entries for the sub-menu. Returns [{ key, entry }].
 *  Excludes science the station already collects from nearby planets. */
export function getScienceEntries(ship, station) {
	const entries = [];
	for (const key in ship.science) {
		const entry = ship.science[key];
		if (entry.amount > 0 && !stationCollectsScience(station, key)) {
			entries.push({ key, entry });
		}
	}
	entries.sort((a, b) => b.entry.amount - a.entry.amount);
	return entries;
}

/** Give science from a specific entry (or all) to a station, which turns it into research.
 *  Skips science the station already collects from nearby planets. Returns the research made. */
export function giveScience(ship, station, key) {
	let research = 0;
	if (key === 'all') {
		for (const k in ship.science) {
			const entry = ship.science[k];
			if (entry.amount > 0 && !stationCollectsScience(station, k)) {
				research += entry.amount * researchPerScience(station, entry);
				entry.amount = 0;
			}
		}
	} else {
		const entry = ship.science[key];
		if (!entry || entry.amount <= 0 || stationCollectsScience(station, key)) return 0;
		research = entry.amount * researchPerScience(station, entry);
		entry.amount = 0;
	}
	station.storedResearch += research;
	tryLevelUp(station);
	return research;
}

/** Give all minerals from ship to station. */
function giveMinerals(ship, station) {
	const amount = Math.floor(ship.minerals);
	if (amount <= 0) return 0;
	ship.minerals -= amount;
	station.storedMinerals += amount;
	tryLevelUp(station);
	return amount;
}

/** Execute a menu item action. Returns true if an action was performed. */
export function executeMenuItem(itemId, station, ship) {
	switch (itemId) {
		case 'volunteer':
			station.storedResearch += STATION_VOLUNTEER_AMOUNT;
			station.storedMinerals += STATION_VOLUNTEER_AMOUNT;
			tryLevelUp(station);
			return true;
		case 'collect-science':
			if (getStationScienceEntries(station).length === 1) return collectStationScience(station, ship) > 0;
			ship.collectScienceMenuOpen = true;
			ship.collectScienceMenuIndex = 0;
			return true;
		case 'collect-surplus':
			return collectStationMinerals(station, ship, 'minedMinerals') > 0;
		case 'collect-minerals':
			return collectStationMinerals(station, ship, 'storedMinerals') > 0;
		case 'give-science':
			if (getScienceEntries(ship, station).length === 1) return giveScience(ship, station, 'all') > 0;
			ship.scienceMenuOpen = true;
			ship.scienceMenuIndex = 0;
			return true;
		case 'give-minerals':
			giveMinerals(ship, station);
			return true;
		case 'deliver-cargo':
			deliverCargo(ship, station);
			return true;
		case 'pick-up-cargo':
			ship.cargoMenuOpen = true;
			ship.cargoMenuIndex = 0;
			return true;
		case 'get-core':
			if (station.level >= STATION_CORE_MIN_LEVEL && !ship.hasStationCore && (station.coresAvailable || 0) > 0) {
				ship.hasStationCore = true;
				station.coresAvailable--;
				return true;
			}
			return false;
		case 'rename':
			ship.renameStationPending = true;
			return true;
		default:
			// Handle build-component-{Type} items
			if (itemId.startsWith('build-component-')) {
				const compType = itemId.slice('build-component-'.length);
				if (!ship.starshipComponents[compType]
					&& !station.componentSold
					&& station.storedResearch >= STARSHIP_COMPONENT_COST_RESEARCH
					&& station.storedMinerals >= STARSHIP_COMPONENT_COST_MIN) {
					station.storedResearch -= STARSHIP_COMPONENT_COST_RESEARCH;
					station.storedMinerals -= STARSHIP_COMPONENT_COST_MIN;
					ship.starshipComponents[compType] = true;
					station.componentSold = true;
					return true;
				}
				return false;
			}
			// Handle upgrade-* items
			if (itemId.startsWith('upgrade-')) {
				return installUpgrade(itemId.slice('upgrade-'.length), station, ship);
			}
			return false;
	}
}

// ── Rendering ──────────────────────────────────────────────

/** Size a station is drawn at; it grows with level. */
export function stationDrawSize(station) {
	return station.baseSize * (1 + ((station.level || 1) - 1) * 0.08);
}

/** How close to a station's center the ship has to be to dock. */
export function stationDockRange(station) {
	return stationDrawSize(station) + INTERACT_RANGE;
}

/** Pulsing light behind a station, to show it can be clicked. */
function drawHoverGlow(ctx, sx, sy, size, gameTime) {
	const radius = size * 1.7;
	const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius);
	glow.addColorStop(0, 'rgba(120,210,255,0.9)');
	glow.addColorStop(0.45, 'rgba(90,190,255,0.5)');
	glow.addColorStop(1, 'rgba(80,180,255,0)');
	ctx.globalAlpha = 0.85 + Math.sin(gameTime * 5) * 0.15;
	ctx.fillStyle = glow;
	ctx.beginPath();
	ctx.arc(sx, sy, radius, 0, Math.PI * 2);
	ctx.fill();
	ctx.globalAlpha = 1;
}

export function renderStation(ctx, sx, sy, obj, ship, gameTime) {
	const level = obj.level || 1;
	const effectiveSize = stationDrawSize(obj);

	// Docking range indicator
	drawRangeCircle(ctx, sx, sy, obj, ship, stationDockRange(obj), '#fff');

	if (obj === hoveredStation) drawHoverGlow(ctx, sx, sy, effectiveSize, gameTime);

	const brightnessBoost = Math.min(60, (level - 1) * 12);
	const r = Math.min(255, obj.baseColor[0] + brightnessBoost);
	const g = Math.min(255, obj.baseColor[1] + brightnessBoost);
	const b = Math.min(255, obj.baseColor[2] + brightnessBoost);
	const stationColor = `rgb(${r},${g},${b})`;
	const stationDark = `rgba(${Math.floor(r * 0.5)},${Math.floor(g * 0.5)},${Math.floor(b * 0.5)},1)`;
	const windowColor = 'rgba(180,220,255,0.85)';

	// Pod dimensions — 2:1 aspect ratio like an aluminum can.
	const podLen = effectiveSize * 0.55;
	const podWid = effectiveSize * 0.26;

	// Draw a single pod centered at (0,0), long axis along local Y.
	function drawPod() {
		const halfL = podLen / 2;
		const halfW = podWid / 2;
		// Cylindrical gradient across the width — dark-light-dark suggests curvature.
		const grad = ctx.createLinearGradient(-halfW, 0, halfW, 0);
		const litR = Math.min(255, Math.round(r * 1.3 + 30));
		const litG = Math.min(255, Math.round(g * 1.3 + 30));
		const litB = Math.min(255, Math.round(b * 1.3 + 30));
		const shadowR = Math.round(r * 0.35);
		const shadowG = Math.round(g * 0.35);
		const shadowB = Math.round(b * 0.35);
		grad.addColorStop(0, `rgb(${shadowR},${shadowG},${shadowB})`);
		grad.addColorStop(0.35, `rgb(${litR},${litG},${litB})`);
		grad.addColorStop(0.7, stationColor);
		grad.addColorStop(1, `rgb(${shadowR},${shadowG},${shadowB})`);
		// Body
		ctx.fillStyle = grad;
		ctx.strokeStyle = stationDark;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(-halfW, -halfL + halfW);
		ctx.lineTo(-halfW, halfL - halfW);
		ctx.arc(0, halfL - halfW, halfW, Math.PI, 0, true); // bottom cap
		ctx.lineTo(halfW, -halfL + halfW);
		ctx.arc(0, -halfL + halfW, halfW, 0, Math.PI, true); // top cap
		ctx.closePath();
		ctx.fill();
		ctx.stroke();
		// End rims
		ctx.beginPath();
		ctx.moveTo(-halfW, -halfL + halfW);
		ctx.lineTo(halfW, -halfL + halfW);
		ctx.moveTo(-halfW, halfL - halfW);
		ctx.lineTo(halfW, halfL - halfW);
		ctx.stroke();
		// Window
		ctx.fillStyle = windowColor;
		ctx.beginPath();
		ctx.arc(0, 0, halfW * 0.45, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = stationDark;
		ctx.beginPath();
		ctx.arc(0, 0, halfW * 0.45, 0, Math.PI * 2);
		ctx.stroke();
	}

	// Draw a solar panel array extending in +X from origin.
	function drawSolarPanel(length, width) {
		ctx.fillStyle = 'rgba(40,60,120,0.9)';
		ctx.strokeStyle = stationDark;
		ctx.lineWidth = 1;
		ctx.fillRect(0, -width / 2, length, width);
		ctx.strokeRect(0, -width / 2, length, width);
		// Cell grid
		ctx.strokeStyle = 'rgba(100,140,200,0.5)';
		const cells = 4;
		for (let i = 1; i < cells; i++) {
			const x = (length / cells) * i;
			ctx.beginPath();
			ctx.moveTo(x, -width / 2);
			ctx.lineTo(x, width / 2);
			ctx.stroke();
		}
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.lineTo(length, 0);
		ctx.stroke();
		// Boom connecting to station
		ctx.strokeStyle = stationDark;
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(-podWid / 2, 0);
		ctx.lineTo(0, 0);
		ctx.stroke();
	}

	function drawSolarPanelsAround(cx, cy) {
		const panelLen = podLen * 1.1;
		const panelWid = podWid * 0.7;
		ctx.save();
		ctx.translate(cx, cy);
		// Right
		drawSolarPanel(panelLen, panelWid);
		// Left (mirror)
		ctx.save();
		ctx.scale(-1, 1);
		drawSolarPanel(panelLen, panelWid);
		ctx.restore();
		ctx.restore();
	}

	ctx.save();
	ctx.translate(sx, sy);
	// Lv 1-2 don't rotate; Lv 3+ rotate around the ring center.
	if (level >= 3) ctx.rotate(obj.angle + gameTime * obj.spin);
	else ctx.rotate(obj.angle);

	if (level === 1) {
		drawSolarPanelsAround(0, 0);
		drawPod();
	} else if (level === 2) {
		// Two pods stacked end-to-end along Y axis. Each pod gets its own panels.
		const offset = podLen / 2;
		drawSolarPanelsAround(0, -offset);
		drawSolarPanelsAround(0, offset);
		ctx.save(); ctx.translate(0, -offset); drawPod(); ctx.restore();
		ctx.save(); ctx.translate(0, offset); drawPod(); ctx.restore();
	} else {
		// Lv 3+: ring with `level` pods evenly spaced + central core.
		const ringR = effectiveSize * 0.75;
		// Ring
		ctx.strokeStyle = stationColor;
		ctx.lineWidth = Math.max(2, podWid * 0.35);
		ctx.beginPath();
		ctx.arc(0, 0, ringR, 0, Math.PI * 2);
		ctx.stroke();
		ctx.strokeStyle = stationDark;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.arc(0, 0, ringR, 0, Math.PI * 2);
		ctx.stroke();
		// Spokes from core to ring
		ctx.strokeStyle = stationColor;
		ctx.lineWidth = 1.5;
		const spokes = Math.min(level, 4);
		for (let s = 0; s < spokes; s++) {
			const sa = (s / spokes) * Math.PI * 2;
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(Math.cos(sa) * ringR, Math.sin(sa) * ringR);
			ctx.stroke();
		}
		// Central core
		ctx.fillStyle = stationColor;
		ctx.beginPath();
		ctx.arc(0, 0, effectiveSize * 0.22, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = stationDark;
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.arc(0, 0, effectiveSize * 0.22, 0, Math.PI * 2);
		ctx.stroke();
		// Core window
		ctx.fillStyle = windowColor;
		ctx.beginPath();
		ctx.arc(0, 0, effectiveSize * 0.08, 0, Math.PI * 2);
		ctx.fill();
		// Pods on the ring, oriented tangentially.
		for (let p = 0; p < level; p++) {
			const pa = (p / level) * Math.PI * 2;
			const px = Math.cos(pa) * ringR;
			const py = Math.sin(pa) * ringR;
			ctx.save();
			ctx.translate(px, py);
			ctx.rotate(pa + Math.PI / 2); // tangent to ring
			drawPod();
			ctx.restore();
		}
	}

	// Blinking lights — small navigation lights at the extents.
	const lightCount = Math.min(1 + Math.floor((level - 1) / 2), 4);
	for (let li = 0; li < lightCount; li++) {
		const phase = gameTime * 3 + obj.x + li * 2.1;
		if (Math.sin(phase) > 0.3) {
			let lx = 0, ly = 0;
			if (level >= 3) {
				const la = (li / lightCount) * Math.PI * 2;
				const lr = effectiveSize * 0.75;
				lx = Math.cos(la) * lr;
				ly = Math.sin(la) * lr;
			} else {
				ly = (li % 2 === 0 ? -1 : 1) * podLen * 0.5;
			}
			ctx.fillStyle = li % 2 === 0 ? '#f44' : '#4f4';
			ctx.beginPath();
			ctx.arc(lx, ly, 1.8, 0, Math.PI * 2);
			ctx.fill();
		}
	}

	ctx.restore();

	// Kept upright and zoom-independent, with the station's top edge at the origin.
	queueLabel(sx, sy, effectiveSize, (ctx) => drawStationLabel(ctx, obj));
}

/** One line: level on the left, name centered over the station, level-up progress on the right. */
function drawStationLabel(ctx, obj) {
	const { level } = obj;
	const textY = -10;
	const gap = 6;

	ctx.font = `11px ${FONT_FAMILY}`;
	ctx.textAlign = 'center';
	const nameHalf = ctx.measureText(obj.name).width / 2;
	drawOutlinedText(ctx, obj.name, 0, textY);

	if (level > 1) {
		ctx.font = `bold 12px ${FONT_FAMILY}`;
		ctx.textAlign = 'right';
		drawOutlinedText(ctx, levelNumeral(level), -nameHalf - gap, textY, LEVEL_COLOR);
	}

	// Research, then minerals, each an icon over a pie chart
	const reqs = levelReqs(level);
	if (!reqs) return;
	const [resNeeded, minNeeded] = reqs;
	const pieRadius = 10;
	const pieY = textY - 4; // the middle of the text
	const firstX = nameHalf + gap + pieRadius;
	const drawProgress = (x, progress, drawIcon, color) => {
		drawPie(ctx, x, pieY, pieRadius, progress, shade(color, -0.4), PIE_EMPTY_COLOR);
		drawIcon(ctx, x, pieY, 12, color, 1);
	};
	drawProgress(firstX, obj.storedResearch / resNeeded, drawAtom, RESEARCH_COLOR);
	drawProgress(firstX + pieRadius * 2 + 4, obj.storedMinerals / minNeeded, drawGem, MINERAL_COLOR);
}

// ── Generation ─────────────────────────────────────────────

export function generateStation(rng, wx, wy, angle) {
	const baseSize = 20 + rng() * 30;
	rng(); // formerly the arm count, which nothing uses; still taken so existing seeds keep their worlds

	// Position-based hash for deterministic unique naming
	const posHash = simpleHash(`${Math.round(wx)},${Math.round(wy)}`);
	const basePrefix = STATION_PREFIXES[posHash % STATION_PREFIXES.length];
	const suffix = STATION_SUFFIXES[(posHash >>> 8) % STATION_SUFFIXES.length];
	const designator = DESIGNATORS[(posHash >>> 16) % DESIGNATORS.length];

	const baseColorR = 120 + Math.floor(rng() * 60);
	const baseColorG = 120 + Math.floor(rng() * 60);
	const baseColorB = 130 + Math.floor(rng() * 60);

	const station = {
		type: 'station',
		id: stationId(wx, wy),
		x: wx,
		y: wy,
		baseSize,
		size: baseSize,
		angle,
		spin: (rng() - 0.5) * 0.15,
		baseColor: [baseColorR, baseColorG, baseColorB],
		color: `rgb(${baseColorR},${baseColorG},${baseColorB})`,
		basePrefix,
		name: `${basePrefix} ${suffix} ${designator}`,
		// Leveling — resource-based
		level: 1,
		storedResearch: 0,
		storedMinerals: 0,
		coresAvailable: 0,
		// Science — accumulated from nearby planets
		science: {},
		// Cargo
		availableCargo: [],
		lastCargoGenTime: -9999,
	};
	registerStationName(station);
	return station;
}
