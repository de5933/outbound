// Clickable areas of the HUD and in-game menus, which are drawn on the canvas. Drawing code adds its zones
// again every frame; update() then checks presses against the zones that were last on screen.
import { pointer, tapKey } from './input.js';

// [{ left, top, right, bottom, action }] in canvas pixels, topmost last. `background` ones don't look clickable.
const zones = [];

export function clearTapZones() {
	zones.length = 0;
}

/** Run `action` when this rectangle, in the context's current coordinates, is clicked or tapped. Not for rotated contexts. */
export function addTapZone(ctx, x, y, w, h, action) {
	const m = ctx.getTransform();
	zones.push({
		left: m.a * x + m.e, top: m.d * y + m.f,
		right: m.a * (x + w) + m.e, bottom: m.d * (y + h) + m.f,
		action,
	});
}

/** For the window on top: clicking or tapping outside this rectangle goes back, like Tab. Replaces the zones it covers. */
export function setWindowZones(ctx, x, y, w, h) {
	clearTapZones();
	zones.push({
		left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity,
		action: () => { if (zoneAt(pointer)?.outside) tapKey('Tab'); }, // not if dragged onto the window
		background: true, outside: true,
	});
	addTapZone(ctx, x, y, w, h, () => {});
	zones[zones.length - 1].background = true;
}

function zoneAt({ x, y }) {
	return zones.findLast(z => x >= z.left && x < z.right && y >= z.top && y < z.bottom) || null;
}

export function isOverTapZone() {
	const zone = pointer.over && !pointer.primary ? zoneAt(pointer) : null;
	return zone !== null && !zone.background;
}

/** Give a press that started on a zone to it, so it doesn't fly the ship, and act if it also ended there. */
export function handleTaps() {
	const press = pointer.primary;
	if (!press || (press.mode && press.mode !== 'zone')) return;
	if (!press.mode) {
		press.zone = zoneAt(press);
		if (!press.zone) return;
		press.mode = 'zone';
	}
	const { left, top, right, bottom, action } = press.zone;
	const inside = pointer.x >= left && pointer.x < right && pointer.y >= top && pointer.y < bottom;
	if (press.released && inside) action();
}
