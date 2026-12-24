// Mouse and touch on open space: turns presses on the canvas into RCS thrust and docking.
// The ring and buttons around the ship are in flight-widget.js.
import { STATION_HIT_RADIUS } from './constants.js';
import { pointer } from './input.js';
import { ship, universe, zoom } from './state.js';
import { cameraRotation, worldToScreenOffset } from './camera.js';
import { isOnRing } from './flight-widget.js';
import { objectsNear } from './world.js';
import { stationDockRange, stationDrawSize } from './objects/station.js';

/** Offset of a screen position from the ship, which is always at the center of the canvas. */
function offsetFromShip(canvas, { x, y }) {
	return { x: x - canvas.width / 2, y: y - canvas.height / 2 };
}

/** Direction in the world of an offset on screen, or null too close to the ship's center to tell. */
function worldAngle({ x, y }) {
	return Math.hypot(x, y) < 4 ? null : Math.atan2(y, x) - cameraRotation();
}

function canDock(station) {
	// While the ramjet is attached the ship can only detach it
	return !ship.dockedWithRamjet && Math.hypot(station.x - ship.x, station.y - ship.y) < stationDockRange(station);
}

/** The station at an offset on screen that the ship is close enough to dock with, if any. */
function dockableStationAt(offset, nearby) {
	return nearby.find(obj => {
		if (obj.type !== 'station' || !canDock(obj)) return false;
		const at = worldToScreenOffset(obj.x, obj.y, zoom);
		return Math.hypot(at.x - offset.x, at.y - offset.y) < Math.max(STATION_HIT_RADIUS, stationDrawSize(obj) * zoom);
	}) || null;
}

/** Whether a press at a screen position would be on a station that the ship can dock with. */
export function isOverStation(canvas, position) {
	if (universe.mode === 'interstellar') return false;
	return dockableStationAt(offsetFromShip(canvas, position), objectsNear(ship.x, ship.y, 1000)) !== null;
}

/**
 * What the pointer asks for this frame, given the objects near the ship:
 * - `rcs`: direction to fire the RCS thrusters in, or null
 * - `killVelocity`: whether to stop all movement and rotation, like Z
 * - `dock`: station that was clicked, or null
 * - `hovered`: station that a click would dock with, or null
 */
export function readPointer(canvas, nearby) {
	const controls = { rcs: null, killVelocity: false, dock: null, hovered: null };
	const offset = offsetFromShip(canvas, pointer);
	const { primary, middle } = pointer;
	// A finger is no longer over the canvas once lifted, but its tap still counts
	const under = pointer.over || primary ? dockableStationAt(offset, nearby) : null;

	if (primary) {
		// A press keeps the meaning it started with. A tap can be over within a frame, but still counts for one.
		const isNew = !primary.mode;
		if (isNew) {
			primary.station = dockableStationAt(offsetFromShip(canvas, primary), nearby);
			primary.mode = primary.station ? 'station' : isOnRing(canvas, primary) ? 'ring' : 'rcs';
		}
		if (primary.mode === 'rcs') {
			if (isNew || !primary.released) controls.rcs = worldAngle(offset);
		} else if (primary.mode === 'station' && primary.station === under) {
			if (!primary.released) controls.hovered = under;
			else if (canDock(under)) controls.dock = under;
		}
	} else {
		controls.hovered = under;
	}

	if (middle) {
		controls.killVelocity = !middle.seen || !middle.released;
		middle.seen = true;
	}
	return controls;
}
