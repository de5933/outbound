// The flight controls around the ship: a ring to turn it by, the circle inside split into two buttons, main drive in
// the front half and brake in the rear, and the auto flip button behind the ring. The buttons are DOM elements, so the
// main drive can be held by one finger while another turns the ring. The ring is a press on the canvas, so stations
// under it can still be clicked.
import {
	SHIP_LENGTH, RAMJET_LENGTH, WIDGET_RADIUS, WIDGET_BUTTON_SIZE, WIDGET_RING_GAP, WIDGET_RING_WIDTH, WIDGET_IDLE_TIME,
	WIDGET_SNAP_ANGLE, REAIM_DISTANCE,
} from './constants.js';
import { bindHoldButton, keys, pointer, pointerIdleTime, tapKey } from './input.js';
import { ship, universe, zoom, rotateWithShip, menuOpen, hoveredStation, fittedUiScale } from './state.js';
import { cameraRotation } from './camera.js';
import { isOverStation } from './pointer-controls.js';

const widget = document.getElementById('flight-widget');
const flipBtn = document.getElementById('flip-btn');
const killVelocityBtn = document.getElementById('kill-velocity-btn');
const thrustBtn = document.getElementById('thrust-btn');

// The halves cover a lot of space, so let the canvas have what isn't meant for them: hovering, other mouse buttons,
// and presses on stations. The canvas captures the pointer on a press, so it gets the rest of it too.
const canvas = document.getElementById('gameCanvas');
for (const half of [thrustBtn, killVelocityBtn]) {
	const forward = (e) => canvas.dispatchEvent(new PointerEvent(e.type, e));
	half.addEventListener('pointerdown', (e) => {
		if (e.button === 0 && !isOverStation(canvas, { x: e.clientX, y: e.clientY })) return;
		e.stopImmediatePropagation(); // keep it from the listeners below
		forward(e);
	});
	half.addEventListener('pointermove', (e) => {
		if (!half.hasPointerCapture(e.pointerId)) forward(e);
	});
	half.addEventListener('pointerleave', forward);
}

/** The press on the main drive button, or null: whether it has been `seen` by a frame and `released` since. */
let thrustPress = null;

function setThrustPress(press) {
	thrustPress = press;
	thrustBtn.classList.toggle('pressed', press !== null && !press.released);
}

let thrustPointerId = null;
thrustBtn.addEventListener('pointerdown', (e) => {
	if (e.button !== 0 || (thrustPress && !thrustPress.released)) return;
	thrustPointerId = e.pointerId;
	thrustBtn.setPointerCapture(thrustPointerId);
	setThrustPress({ seen: false, released: false });
});
// Also follows pointerup and pointercancel
thrustBtn.addEventListener('lostpointercapture', (e) => {
	if (thrustPress && e.pointerId === thrustPointerId) setThrustPress({ ...thrustPress, released: true });
});
bindHoldButton(killVelocityBtn, 'KeyZ');
flipBtn.addEventListener('pointerdown', (e) => {
	if (e.button === 0) tapKey('KeyR');
});
widget.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', () => setThrustPress(null));

/** Distance from the ship to the icons in the circle, in screen pixels. Grows with the ship when zoomed in. */
function widgetRadius(canvas) {
	const ui = fittedUiScale(canvas);
	const length = ship.dockedWithRamjet || universe.mode === 'interstellar' ? RAMJET_LENGTH : SHIP_LENGTH;
	const aroundShip = (length / 2 + 10) * zoom + (WIDGET_BUTTON_SIZE / 2 + 2) * ui;
	// Leave room for the ring and the prompts above it
	const most = Math.min(canvas.width, canvas.height) / 2 - (70 + WIDGET_RING_GAP + WIDGET_RING_WIDTH) * ui;
	return Math.max(WIDGET_RADIUS * ui, Math.min(aroundShip, most));
}

/** Distances from the ship to the inside and outside of the ring, in screen pixels. */
function ringEdges(canvas) {
	const ui = fittedUiScale(canvas);
	const inner = widgetRadius(canvas) + (WIDGET_BUTTON_SIZE / 2 + WIDGET_RING_GAP) * ui;
	return { inner, outer: inner + WIDGET_RING_WIDTH * ui };
}

/** Auto flip has to be bought, and doesn't work in interstellar space. */
function canFlip() {
	return ship.upgrades.autoflip > 0 && universe.mode !== 'interstellar';
}

/** How far the widget reaches from the ship, in UI-scaled pixels, for placing prompts clear of it. */
export function widgetReach(canvas) {
	const ui = fittedUiScale(canvas);
	const ring = ringEdges(canvas).outer / ui;
	const withFlip = ring + WIDGET_RING_GAP + WIDGET_BUTTON_SIZE;
	// On a phone held sideways there is no room for prompts beyond the flip button
	return canFlip() && canvas.height / 2 / ui - withFlip >= 70 ? withFlip : ring;
}

/** Whether a screen position is on the ring, while the widget is showing. */
export function isOnRing(canvas, { x, y }) {
	if (widget.classList.contains('hidden') || widget.classList.contains('idle')) return false;
	const { inner, outer } = ringEdges(canvas);
	const dist = Math.hypot(x - canvas.width / 2, y - canvas.height / 2);
	return dist >= inner && dist <= outer;
}

/** The press that is turning the ring, or null. */
function ringPress() {
	const press = pointer.primary;
	return press && press.mode === 'ring' && !press.released ? press : null;
}

/** Mouse cursor to show for the ring, or '' for the usual one. */
export function ringCursor(canvas) {
	if (ringPress()) return 'grabbing';
	return pointer.over && !pointer.primary && isOnRing(canvas, pointer) ? 'grab' : '';
}

/** Where the ring is grabbed, as an angle from the ship's nose: snaps to the ticks at the front, back and sides. */
function snapGrip(angle) {
	const tick = Math.round(angle / (Math.PI / 2)) * Math.PI / 2;
	return Math.abs(angle - tick) <= WIDGET_SNAP_ANGLE ? tick : angle;
}

/**
 * The heading that brings the grabbed spot of the ring to the pointer. It only changes when the pointer moves: with
 * "Rotate with Ship" the view turns under a still pointer, and following that would never end.
 */
function ringHeading(canvas, press) {
	const directionTo = ({ x, y }) => Math.atan2(y - canvas.height / 2, x - canvas.width / 2) - cameraRotation();
	if (press.grip === undefined) {
		press.grip = snapGrip(directionTo(press) - ship.angle);
		press.heading = ship.angle;
		press.aimedAt = { x: press.x, y: press.y };
	}
	const moved = Math.hypot(pointer.x - press.aimedAt.x, pointer.y - press.aimedAt.y);
	if (moved > (rotateWithShip ? REAIM_DISTANCE : 0)) {
		// Too close to the ship's center to tell a direction: keep the last one
		if (Math.hypot(pointer.x - canvas.width / 2, pointer.y - canvas.height / 2) >= 4) {
			press.heading = directionTo(pointer) - press.grip;
		}
		press.aimedAt = { x: pointer.x, y: pointer.y };
	}
	return press.heading;
}

/**
 * What the widget asks for this frame:
 * - `thrust`: whether to fire the main drive
 * - `heading`: direction to turn the ship to, or null
 */
export function readWidget(canvas) {
	// In a system, readPointer() has already decided what the press is for
	const { primary } = pointer;
	if (primary && !primary.mode) primary.mode = isOnRing(canvas, primary) ? 'ring' : 'none';
	const press = ringPress();
	const heading = press ? ringHeading(canvas, press) : null;

	// A tap can be over within a frame, but still counts for one
	const thrust = thrustPress !== null && (!thrustPress.released || !thrustPress.seen);
	if (thrustPress?.released) setThrustPress(null);
	else if (thrustPress) thrustPress.seen = true;
	return { thrust, heading };
}

/** Line the widget up with the ship, and draw a line from the grabbed spot of the ring to the pointer. Call once per frame. */
export function renderWidget(ctx, canvas) {
	const usable = !ship.dead && !ship.interacting && !ship.inventoryOpen && !menuOpen;
	widget.classList.toggle('hidden', !usable);
	if (!usable) {
		setThrustPress(null);
		return;
	}
	widget.classList.toggle('idle', pointerIdleTime() > WIDGET_IDLE_TIME);
	flipBtn.classList.toggle('hidden', !canFlip());
	flipBtn.classList.toggle('pressed', ship.autoFlipping);
	// The ramjet has no brakes in interstellar space
	killVelocityBtn.classList.toggle('hidden', universe.mode === 'interstellar');
	killVelocityBtn.classList.toggle('pressed', Boolean(keys['KeyZ']));

	const radius = widgetRadius(canvas);
	const size = WIDGET_BUTTON_SIZE * fittedUiScale(canvas);
	const forward = ship.angle + cameraRotation(); // on screen
	widget.style.setProperty('--radius', `${radius}px`);
	widget.style.setProperty('--size', `${size}px`);
	widget.style.transform = `rotate(${forward + Math.PI / 2}rad)`;

	const { inner, outer } = ringEdges(canvas);
	widget.classList.toggle('over-station', hoveredStation !== null);
	widget.style.setProperty('--ring-inner', `${inner}px`);
	widget.style.setProperty('--ring-outer', `${outer}px`);
	widget.style.setProperty('--flip-radius', `${outer + WIDGET_RING_GAP * fittedUiScale(canvas) + size / 2}px`);
	widget.style.setProperty('--ring-width', `${outer - inner}px`);
	const press = ringPress();
	widget.classList.toggle('turning', press !== null);
	widget.classList.toggle('ring-hover', !hoveredStation && ringCursor(canvas) === 'grab');
	if (press?.grip === undefined) return;

	const angle = forward + press.grip;
	const x = canvas.width / 2 + Math.cos(angle) * (inner + outer) / 2;
	const y = canvas.height / 2 + Math.sin(angle) * (inner + outer) / 2;
	ctx.strokeStyle = ctx.fillStyle = 'rgba(80,180,255,0.7)';
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.lineTo(pointer.x, pointer.y);
	ctx.stroke();
	ctx.beginPath();
	ctx.arc(x, y, (outer - inner) / 4, 0, Math.PI * 2);
	ctx.fill();
}
