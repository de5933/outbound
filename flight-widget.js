// The ring of flight buttons around the ship: main drive ahead, rotation on both sides, auto flip behind.
// The buttons are DOM elements, so each can be held by its own finger while others are used.
import {
	SHIP_LENGTH, RAMJET_LENGTH, WIDGET_RADIUS, WIDGET_BUTTON_SIZE, WIDGET_IDLE_TIME,
	DRAG_DISTANCE, REAIM_DISTANCE, TAP_TURN_TIME,
} from './constants.js';
import { pointerIdleTime, tapKey } from './input.js';
import { ship, universe, zoom, rotateWithShip, menuOpen, fittedUiScale } from './state.js';
import { cameraRotation } from './camera.js';

const widget = document.getElementById('flight-widget');
const flipBtn = document.getElementById('flip-btn');
const buttons = {
	thrust: document.getElementById('thrust-btn'),
	left: document.getElementById('turn-left-btn'),
	right: document.getElementById('turn-right-btn'),
};

/**
 * Presses on the buttons, or null: { x, y } where the pointer is now, { startX, startY } where it went down, the
 * `time` it has been acted on for, `released` once it has ended, and `dragged` once it has moved off to steer.
 */
const presses = { thrust: null, left: null, right: null };

function setPress(name, press) {
	presses[name] = press;
	buttons[name].classList.toggle('pressed', press !== null && !press.released);
}

function cancelPresses() {
	for (const name in presses) setPress(name, null);
}

for (const [name, button] of Object.entries(buttons)) {
	let pointerId = null;
	button.addEventListener('pointerdown', (e) => {
		if (e.button !== 0 || (presses[name] && !presses[name].released)) return;
		pointerId = e.pointerId;
		button.setPointerCapture(pointerId);
		setPress(name, {
			x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: 0, released: false, dragged: false,
		});
	});
	button.addEventListener('pointermove', (e) => {
		const press = presses[name];
		if (!press || press.released || e.pointerId !== pointerId) return;
		press.x = e.clientX;
		press.y = e.clientY;
		if (name !== 'thrust' && Math.hypot(press.x - press.startX, press.y - press.startY) > DRAG_DISTANCE) press.dragged = true;
	});
	// Also follows pointerup and pointercancel
	button.addEventListener('lostpointercapture', (e) => {
		if (presses[name] && e.pointerId === pointerId) setPress(name, { ...presses[name], released: true });
	});
}
flipBtn.addEventListener('pointerdown', (e) => {
	if (e.button === 0) tapKey('KeyR');
});
widget.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', cancelPresses);

/** Distance from the ship to the middle of the buttons, in screen pixels. Grows with the ship when zoomed in. */
function widgetRadius(canvas) {
	const ui = fittedUiScale(canvas);
	const length = ship.dockedWithRamjet || universe.mode === 'interstellar' ? RAMJET_LENGTH : SHIP_LENGTH;
	const aroundShip = (length / 2 + 10) * zoom + (WIDGET_BUTTON_SIZE / 2 + 2) * ui;
	// Leave room for the prompts above it
	const most = Math.min(canvas.width, canvas.height) / 2 - 70 * ui;
	return Math.max(WIDGET_RADIUS * ui, Math.min(aroundShip, most));
}

/** How far the widget reaches from the ship, in UI-scaled pixels, for placing prompts clear of it. */
export function widgetReach(canvas) {
	return widgetRadius(canvas) / fittedUiScale(canvas) + WIDGET_BUTTON_SIZE / 2;
}

/**
 * The heading that lines a dragged button up with the pointer, for the button on the ship's left (`side` -1) or
 * right (1). It only changes when the pointer moves: with "Rotate with Ship" the view turns under a still pointer,
 * and following that would never end.
 */
function dragHeading(canvas, press, side) {
	const moved = press.aimedAt ? Math.hypot(press.x - press.aimedAt.x, press.y - press.aimedAt.y) : Infinity;
	if (moved > (rotateWithShip ? REAIM_DISTANCE : 0)) {
		const x = press.x - canvas.width / 2;
		const y = press.y - canvas.height / 2;
		// Too close to the ship's center to tell a direction: keep the last one
		if (Math.hypot(x, y) >= 4) press.heading = Math.atan2(y, x) - cameraRotation() - side * Math.PI / 2;
		press.aimedAt = { x: press.x, y: press.y };
	}
	return press.heading ?? null;
}

/**
 * What the buttons ask for this frame:
 * - `thrust`: whether to fire the main drive
 * - `turn`: -1 to add spin counterclockwise, 1 clockwise, 0 for neither
 * - `heading`: direction to turn the ship to, or null
 */
export function readWidget(canvas, dt) {
	const controls = { thrust: false, turn: 0, heading: null };
	for (const name in presses) {
		const press = presses[name];
		if (!press) continue;
		const side = name === 'left' ? -1 : 1;
		if (press.dragged) {
			if (!press.released) controls.heading = dragHeading(canvas, press, side);
		} else if (name === 'thrust') {
			// A tap can be over within a frame, but still counts for one
			if (!press.released || press.time === 0) controls.thrust = true;
		} else if (!press.released || press.time < TAP_TURN_TIME) {
			controls.turn += side;
		}
		press.time += dt;
		if (press.released && (press.dragged || name === 'thrust' || press.time >= TAP_TURN_TIME)) setPress(name, null);
	}
	return controls;
}

/** Line the widget up with the ship, and draw a line from a dragged button to the pointer. Call once per frame. */
export function renderWidget(ctx, canvas) {
	const usable = !ship.dead && !ship.interacting && !ship.inventoryOpen && !menuOpen;
	widget.classList.toggle('hidden', !usable);
	if (!usable) {
		cancelPresses();
		return;
	}
	widget.classList.toggle('idle', pointerIdleTime() > WIDGET_IDLE_TIME);
	// Auto flip doesn't work in interstellar space
	flipBtn.classList.toggle('hidden', !(ship.upgrades.autoflip > 0) || universe.mode === 'interstellar');
	flipBtn.classList.toggle('pressed', ship.autoFlipping);

	const radius = widgetRadius(canvas);
	const size = WIDGET_BUTTON_SIZE * fittedUiScale(canvas);
	const forward = ship.angle + cameraRotation(); // on screen
	widget.style.setProperty('--radius', `${radius}px`);
	widget.style.setProperty('--size', `${size}px`);
	widget.style.transform = `rotate(${forward + Math.PI / 2}rad)`;

	for (const [name, side] of [['left', -1], ['right', 1]]) {
		const press = presses[name];
		if (!press || !press.dragged || press.released) continue;
		const angle = forward + side * Math.PI / 2;
		ctx.strokeStyle = 'rgba(80,180,255,0.7)';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(canvas.width / 2 + Math.cos(angle) * radius, canvas.height / 2 + Math.sin(angle) * radius);
		ctx.lineTo(press.x, press.y);
		ctx.stroke();
	}
}
