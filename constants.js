// Ship
export const SHIP_LENGTH = 55;
export const SHIP_WIDTH = 16;
export const SHIP_MAX_HP = 100;

// Physics
export const SHIP_DRY_MASS = 1;          // ship mass without fuel or cargo (unit mass)
export const FUEL_MASS = 0.02;           // mass per unit of fuel (ideal rocket mode): a standard full tank is 2x the dry ship
export const CARGO_MASS = 0.01;          // mass per unit of cargo or minerals (ideal rocket mode)
export const RCS_FORCE = 120;
export const RCS_TORQUE = 5;
export const MAIN_DRIVE_FORCE = 400;
export const AUTO_FLIP_MAX_SPIN = 3; // rad/s, fastest auto flip will turn the ship

// Mouse and touch, in screen pixels
export const STATION_HIT_RADIUS = 22; // presses this close to a station are on it, even when it is drawn smaller
export const REAIM_DISTANCE = 6; // with "Rotate with Ship", how far the pointer has to move to steer a new way

// Flight widget: the ring and buttons around the ship. Sizes are before UI scale.
export const WIDGET_RADIUS = 62; // smallest distance from the ship to the icons inside the ring
export const WIDGET_BUTTON_SIZE = 44;
export const WIDGET_RING_GAP = 4; // between the ring and what is next to it
export const WIDGET_RING_WIDTH = 32;
export const WIDGET_SNAP_ANGLE = Math.PI / 12; // grabbing the ring this close to one of its ticks grabs the tick
export const WIDGET_IDLE_TIME = 10; // seconds without mouse or touch until it fades out

// Gravity
export const GRAVITY_STRENGTH = 512;
export const GRAVITY_RANGE_MULT = 8;
export const MAX_GRAVITY_RANGE = 180 * GRAVITY_RANGE_MULT; // gravity range of the largest planet

// Planet damage & drag
export const PLANET_DPS_BASE = 60;
export const PLANET_DPS_DEPTH = 512;
export const PLANET_DRAG_BASE = 2;
export const PLANET_DRAG_DEPTH = 12;

// Debris & asteroid impact damage — grows with the square of speed, so drifting slowly through is harmless
export const IMPACT_SAFE_SPEED = 30; // no damage at or below this speed
export const IMPACT_REF_SPEED = 200; // speed at which the rates below apply
export const DEBRIS_IMPACT_DPS = 8; // per piece touched
export const ASTEROID_IMPACT_DPS = 40;

// Fuel
export const FUEL_MAX = 100;
export const RCS_FUEL_RATE = 4; // fuel/s per RCS thruster pair
export const ROTATION_FUEL_RATE = 3; // fuel/s for rotation
export const MAIN_DRIVE_FUEL_RATE = 12; // fuel/s for main drive
export const REFUEL_RATE = 20; // fuel/s when near a station
export const REFUEL_RANGE = 60; // distance to station center for refueling

// Interaction
export const INTERACT_RANGE = 60; // distance to station center for interaction

// Life support
export const LIFE_SUPPORT_MAX = 100;
export const LIFE_SUPPORT_DRAIN = 0.75; // per second
export const LIFE_SUPPORT_NO_FUEL_MULT = 20; // O2 drain multiplier when fuel is empty
export const LIFE_SUPPORT_WARN = 0.25; // fraction of max O2 at which the low life support warning shows
export const LIFE_SUPPORT_CRITICAL = 0.1; // fraction of max O2 at which the warning turns critical

// World generation
export const CHUNK_SIZE = 2000;
export const STAR_FIELD = 4000;
export const GALAXY_PARALLAX = 0.02; // fraction of the ship's movement
export const GALAXY_SIZE = 2.5; // width of the whole panorama, relative to the longer side of the window
export const GALAXY_TILT = -0.45; // angle of the band, in radians
export const GALAXY_BRIGHTNESS = 0.2; // dimmed, so the map and HUD stand out

// Station leveling — requires both research AND minerals to level up.
// Minerals are quicker to gather than research, so more of them are needed.
// Each entry is [researchNeeded, mineralsNeeded] for level 2, 3, 4, ...
export const STATION_LEVEL_REQS = [
	[30, 50], // Lv 1 → 2
	[80, 120], // Lv 2 → 3
	[180, 250], // Lv 3 → 4
	[350, 500], // Lv 4 → 5
	[600, 800], // Lv 5 → 6
	[900, 1200], // Lv 6 → 7
	[1400, 1800], // Lv 7 → 8
	[2000, 2500], // Lv 8 → 9
	[3000, 3500], // Lv 9 → 10
];
export const STATION_VOLUNTEER_AMOUNT = 2; // research + minerals gained per volunteer action
export const STATION_HULL_REPAIR_LV = 2; // level required for hull repair
export const STATION_REMOTE_REFUEL_LV = 3; // level required for proximity refueling
export const STATION_REMOTE_O2_LV = 4; // level required for proximity life support

// Science
export const SCIENCE_COLLECT_RATE = 5; // max units/s at planet surface

// Research — made from science at a station: research = science * distance to its planet / this
export const RESEARCH_DIST_SCALE = 2000;
export const RESEARCH_INTERSTELLAR_DIST = 24000; // distance used for science from another star system

// Minerals
export const MINERAL_COLLECT_RATE = 3; // max units/s at asteroid surface
export const MINERAL_COLLECT_RANGE = 80; // distance from asteroid center to collect
export const MINERAL_DEBRIS_RATE = 6; // max units/s from debris fields (2x asteroids)
export const MINERAL_DEBRIS_RANGE = 100; // distance from debris center to collect
export const STATION_MINERAL_CAP_BASE = 30; // base overflow mineral cap for asteroid stations
export const STATION_MINERAL_CAP_PER_LV = 20; // additional overflow cap per level

// Mineral pickups — loose minerals floating between planets
export const MINERAL_PICKUP_MAX_PER_CHUNK = 3; // most pickups a chunk can hold
export const MINERAL_PICKUP_MIN_AMOUNT = 3;
export const MINERAL_PICKUP_MAX_AMOUNT = 10;
export const MINERAL_PICKUP_RANGE = 45; // distance from the ship's center at which a pickup is collected
export const MINERAL_PICKUP_RESPAWN = 600; // seconds before a collected pickup comes back
export const MINERAL_PICKUP_PRESET_MARGIN = 2000; // preset maps get pickups this far past their farthest object

// Cargo
export const CARGO_CAPACITY = 100; // ship max hold (minerals + cargo combined)
export const CARGO_SEARCH_RANGE = 8000; // range to find destination stations for cargo gen
export const CARGO_GEN_INTERVAL = 60; // seconds between cargo regeneration
export const CARGO_BASE_PER_DEST = 5; // base cargo amount per destination at level 1
export const CARGO_LEVEL_MULT = 3; // additional cargo per station level
export const CARGO_MAX_DESTS_BASE = 1; // max destinations at level 1
export const CARGO_MAX_DESTS_PER_LV = 1; // additional destinations per level
export const CARGO_DELIVERY_DIST_SCALE = 3000; // distance for 1x bonus on delivery reward
export const CARGO_DELIVERY_BASE_RESEARCH = 5; // base research reward per delivery
export const CARGO_DELIVERY_BASE_MIN = 5; // base minerals reward per delivery

// Station Core
export const STATION_CORE_MIN_LEVEL = 5; // station level required to obtain a core
export const STATION_CORE_MIN_DIST = 500; // minimum distance from other stations to deploy
export const STATION_CORE_PLANET_CLEARANCE = 50; // extra clearance beyond planet/asteroid radius

// Ship Upgrades — each can be installed multiple times with diminishing returns
// baseCost: mineral cost for 1st install; costMult: cost multiplier per additional install
// baseEffect: effect of 1st install; effectDecay: multiplier on effect per additional install
// minLevel: station level required; maxPerLv: max installs = maxPerLv * stationLevel (capped at 9)
export const SHIP_UPGRADES = [
	{
		id: 'hull',
		name: 'Hull Plating',
		baseCost: 15,
		costMult: 1.5,
		baseEffect: 25,
		effectDecay: 0.7,
		minLevel: 2,
		maxPerLv: 1,
	},
	{
		id: 'cargo',
		name: 'Cargo Bay',
		baseCost: 20,
		costMult: 1.5,
		baseEffect: 20,
		effectDecay: 0.7,
		minLevel: 2,
		maxPerLv: 1,
	},
	{
		id: 'mining',
		name: 'Mining Laser',
		baseCost: 15,
		costMult: 1.5,
		baseEffect: 0.5, // fraction added to the ship's mineral harvesting rate
		effectDecay: 0.7,
		minLevel: 2,
		maxPerLv: 1,
	},
	{
		id: 'fuel',
		name: 'Fuel Tank',
		baseCost: 12,
		costMult: 1.4,
		baseEffect: 25,
		effectDecay: 0.7,
		minLevel: 2,
		maxPerLv: 1,
	},
	{
		id: 'o2',
		name: 'Life Support',
		baseCost: 12,
		costMult: 1.4,
		baseEffect: 25,
		effectDecay: 0.7,
		minLevel: 3,
		maxPerLv: 1,
	},
	{
		id: 'engine',
		name: 'Engine Boost',
		baseCost: 25,
		costMult: 1.8,
		baseEffect: 80,
		effectDecay: 0.65,
		minLevel: 3,
		maxPerLv: 1,
	},
	{
		id: 'rcs',
		name: 'RCS Thrusters',
		baseCost: 20,
		costMult: 1.6,
		baseEffect: 24,
		effectDecay: 0.65,
		minLevel: 3,
		maxPerLv: 1,
	},
	{
		id: 'autoflip',
		name: 'Auto Flip',
		baseCost: 60,
		costMult: 1,
		baseEffect: 1,
		effectDecay: 1,
		minLevel: 3,
		maxPerLv: 1,
	},
];

// Starship Components
export const STARSHIP_COMPONENT_MIN_LEVEL = 7;
export const STARSHIP_COMPONENT_TYPES = [
	'Structure',
	'Collector',
	'Engine',
	'Shielding',
];
export const STARSHIP_COMPONENT_COST_RESEARCH = 400;
export const STARSHIP_COMPONENT_COST_MIN = 500;

// Interstellar Physics
export const INTERSTELLAR_THRUST = 20;
export const INTERSTELLAR_ROTATION_SPEED = 1.5;
export const INTERSTELLAR_CHUNK_SIZE = 500;
export const INTERSTELLAR_STAR_DENSITY = 0.5; // probability of a star per chunk (0-1)
export const INTERSTELLAR_STAR_VISIT_RANGE = 300;
export const INTERSTELLAR_STAR_VISIT_MAX_VEL = 50;

// Bussard Ramjet
export const RAMJET_LENGTH = 120;
export const RAMJET_WIDTH = 35;
export const RAMJET_SCOOP_RADIUS = 60;
export const RAMJET_MASS = 2; // added to the ship's mass when hauling the ramjet (in every mode)

// Star System Structure
export const SYSTEM_RADIUS = 12000;             // radius of the system boundary circle
export const SYSTEM_BOUNDARY_GRAVITY = 800;     // gravity force beyond the boundary
export const SYSTEM_BOUNDARY_FADE = 2000;       // distance over which boundary gravity ramps up
export const SYSTEM_MAX_COMPANION_STARS = 2;    // max additional stars orbiting the primary
export const SYSTEM_COMPANION_MIN_DIST = 3000;  // min orbit radius for companion stars
export const SYSTEM_COMPANION_MAX_DIST = 6000;  // max orbit radius for companion stars

// Text color — base RGB used for all rendered text
export const FONT_FAMILY = 'Digiva, "Courier New", monospace'; // for canvas text; style.css loads the font and sets it for the menus
export const TEXT_COLOR = [180, 200, 220];

// Camera ("Rotate with Ship" mode)
export const CAMERA_SMOOTH_TIME = 0.3; // seconds the camera trails the ship's rotation by; higher is smoother
export const CAMERA_MAX_LAG = Math.PI / 3; // the ship never leans further than this from pointing up

// UI scale
export const UI_MIN_VIEW_WIDTH = 380; // the scale is held back in small windows so the UI has at least
export const UI_MIN_VIEW_HEIGHT = 420; // this much room, in unscaled pixels, and in-game menus fit

// HUD
export const MINIMAP_SIZE = 160;
export const MINIMAP_PADDING = 16;
export const MINIMAP_RANGE = 3000;
export const STATION_ARROW_SIZE = 6;           // half the length of the arrows pointing to off-screen stations
export const STATION_ARROW_MARGIN = 10;        // from the arrow's center to the screen edge; keeps clear of the HUD
export const STATION_ARROW_FADE_DIST = 12000;  // stations at least this far away get the dimmest arrow
export const HOLD_CELL_UNITS = 5; // hold space each cell of the HUD's hold grid stands for
export const HOLD_CELL_SIZE = 18;
export const HOLD_CELL_GAP = 2;
export const HOLD_COLUMNS = 10;
export const HB_WIDTH = 200;
export const HB_HEIGHT = 10;

/** World units are meters. Format a distance as "850 m" or "1.2 km". */
export function formatDistance(d) {
	return d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.floor(d)} m`;
}

/** Format a quantity as "999", "1.2K", "12K" or "3.4M". Rounds down, so it never shows more than there is. */
export function formatAmount(n) {
	let value = Math.floor(n);
	let suffix = '';
	for (const next of ['K', 'M', 'B', 'T']) {
		if (value < 1000) break;
		value /= 1000;
		suffix = next;
	}
	// One decimal below 10, where dropping it would lose the most
	return `${suffix && value < 10 ? Math.floor(value * 10) / 10 : Math.floor(value)}${suffix}`;
}
