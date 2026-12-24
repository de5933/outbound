export const keys = {};
export const justPressed = {};
let wheelDelta = 0;

/**
 * The mouse, or the first finger down. `primary` (left button or touch) and `middle` are null or a press:
 * { x, y } where it started, plus `released` once it has ended. pointer-controls.js adds to them.
 */
export const pointer = { x: 0, y: 0, over: false, primary: null, middle: null };
const BUTTONS = { primary: 1, middle: 4 }; // their bits in PointerEvent.buttons
let pressId = null; // pointerId of the presses

/** True on phones and tablets: in-game menus get bigger rows, and buttons instead of key hints. */
export const touchUi = matchMedia('(pointer: coarse)').matches;

const touches = new Map(); // fingers on the canvas: pointerId -> { x, y }
let pinching = false; // from the second finger down until all are lifted
let pinchScale = 1;

export function clearJustPressed() {
	for (const k in justPressed) delete justPressed[k];
	for (const name in BUTTONS) if (pointer[name]?.released) pointer[name] = null;
}

/** Act as if a key was pressed and let go. */
export function tapKey(code) {
	justPressed[code] = true;
}

/** How much two fingers spread since the last call: above 1 is apart, below 1 together. */
export function consumePinch() {
	const s = pinchScale;
	pinchScale = 1;
	return s;
}

export function consumeWheelDelta() {
	const d = wheelDelta;
	wheelDelta = 0;
	return d;
}

window.addEventListener('keydown', (e) => {
	// Don't intercept input when typing in form fields
	if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
		// Still track Escape so the menu can close
		if (e.code === 'Escape') {
			if (!keys[e.code]) justPressed[e.code] = true;
			keys[e.code] = true;
		}
		return;
	}
	if (!keys[e.code]) justPressed[e.code] = true;
	keys[e.code] = true;
	e.preventDefault();
});

window.addEventListener('keyup', (e) => {
	keys[e.code] = false;
});

// ── Pointer ────────────────────────────────────────────────

const canvas = document.getElementById('gameCanvas');

const isHeld = (press) => press !== null && !press.released;

/** Start or end a press to match whether its button is down. */
function syncPress(name, down, e) {
	const press = pointer[name];
	if (!down) {
		if (press) press.released = true;
	} else if (!isHeld(press) && e.button !== -1) {
		// button is -1 for plain movement: a button already down then was pressed somewhere else
		pointer[name] = { x: e.clientX, y: e.clientY, released: false };
	}
}

function fingerDistance() {
	const [a, b] = [...touches.values()];
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Two fingers zoom instead of flying. Returns true if the event was part of a pinch. */
function trackPinch(e) {
	if (e.pointerType !== 'touch') return false;
	const known = touches.has(e.pointerId);
	if (e.type === 'pointerup' || e.type === 'pointercancel') {
		const wasPinching = pinching;
		touches.delete(e.pointerId);
		if (!touches.size) pinching = false;
		return wasPinching;
	}
	if (e.type !== 'pointerdown' && !known) return pinching;
	const before = known && touches.size === 2 ? fingerDistance() : 0;
	touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (touches.size > 1 && !pinching) {
		pinching = true;
		cancelPresses();
	}
	if (before > 0) pinchScale *= fingerDistance() / before;
	return pinching;
}

function onPointer(e) {
	if (trackPinch(e)) return;
	// Other fingers are ignored while one is down
	if (e.pointerId !== pressId && Object.keys(BUTTONS).some(name => isHeld(pointer[name]))) return;
	pressId = e.pointerId;
	pointer.x = e.clientX;
	pointer.y = e.clientY;
	pointer.over = true;
	// With a mouse button already down, others change in pointermove events
	for (const name in BUTTONS) syncPress(name, (e.buttons & BUTTONS[name]) !== 0, e);
}

function cancelPresses() {
	for (const name in BUTTONS) pointer[name] = null;
}

canvas.addEventListener('pointerdown', (e) => {
	canvas.setPointerCapture(e.pointerId); // so letting go outside the window is noticed
	onPointer(e);
});
canvas.addEventListener('pointermove', onPointer);
canvas.addEventListener('pointerup', onPointer);
canvas.addEventListener('pointercancel', (e) => {
	trackPinch(e);
	if (e.pointerId === pressId) cancelPresses();
});
canvas.addEventListener('pointerleave', (e) => {
	if (e.pointerId === pressId) pointer.over = false;
});
canvas.addEventListener('mousedown', (e) => {
	if (e.button === 1) e.preventDefault(); // no autoscroll on middle-click
	if (e.button === 2) tapKey('Tab'); // back
});
// Right-click goes back. Text fields keep the browser's menu, for pasting.
window.addEventListener('contextmenu', (e) => {
	if (!isTextField(e.target)) e.preventDefault();
});
window.addEventListener('blur', () => {
	cancelPresses();
	touches.clear();
	pinching = false;
});

// ── Pointer activity, anywhere on the page ─────────────────

const pointersDown = new Set(); // pointerIds
let lastPointerTime = performance.now();
let lastX = null;
let lastY = null;

function notePointer(e) {
	if (e.type === 'pointerdown') pointersDown.add(e.pointerId);
	if (e.type === 'pointerup' || e.type === 'pointercancel') pointersDown.delete(e.pointerId);
	// Browsers can report a move when something on the page moved under a still mouse
	if (e.type === 'pointermove' && e.clientX === lastX && e.clientY === lastY) return;
	lastX = e.clientX;
	lastY = e.clientY;
	lastPointerTime = performance.now();
}
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
	window.addEventListener(type, notePointer, { capture: true, passive: true });
}
window.addEventListener('blur', () => pointersDown.clear());
// Flying by keyboard counts as having left the pointer. Space doesn't: it goes well with steering by mouse.
window.addEventListener('keydown', (e) => {
	if (e.code !== 'Space' && !e.repeat) lastPointerTime = -Infinity;
}, { capture: true });

/** Seconds since the mouse or a finger last did anything, not counting the wheel. 0 while one is held down, Infinity after a key press. */
export function pointerIdleTime() {
	if (pointersDown.size) lastPointerTime = performance.now();
	return (performance.now() - lastPointerTime) / 1000;
}

function isTextField(el) {
	return el.tagName === 'INPUT';
}

/** Call `back` on a right-click anywhere on a page overlay, or a click or tap on it outside its windows. */
export function onOverlayBack(overlay, windowSelector, back) {
	let down = null; // where the press started, and ended: selecting text can end outside
	let up = null;
	const isOutside = (el) => el !== null && !el.closest(windowSelector);
	overlay.addEventListener('mousedown', (e) => {
		down = e.target;
		up = null;
		if (e.button === 2 && !isTextField(e.target)) back();
	});
	overlay.addEventListener('mouseup', (e) => { up = e.target; });
	overlay.addEventListener('click', (e) => {
		if (isOutside(e.target) && isOutside(down) && isOutside(up)) back();
	});
}

/** Make an on-screen button act as a key for as long as it is held. */
export function bindHoldButton(button, code) {
	const release = () => { keys[code] = false; };
	button.addEventListener('pointerdown', (e) => {
		button.setPointerCapture(e.pointerId);
		keys[code] = true;
	});
	button.addEventListener('lostpointercapture', release);
	window.addEventListener('blur', release);
}

window.addEventListener('wheel', (e) => {
	wheelDelta += e.deltaY;
	e.preventDefault();
}, { passive: false });
