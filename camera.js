// The camera follows the ship. With "Rotate with Ship" on, it also turns with it, smoothly if "Smooth Camera Rotation" is on.
import { CAMERA_SMOOTH_TIME, CAMERA_MAX_LAG } from './constants.js';
import { ship, rotateWithShip, smoothCamera, zoom, fittedUiScale } from './state.js';

// The heading that points up on screen. Trails ship.angle; null means catch up at once.
let heading = null;

/** Line the camera up with the ship at once, for when the ship was moved rather than turned. */
export function snapCamera() {
	heading = null;
}

/** Turn the camera toward the ship's heading. Call once per frame. */
export function updateCamera(dt) {
	if (!rotateWithShip || !smoothCamera || heading === null) {
		heading = ship.angle;
		return;
	}
	// How far the camera is behind, the short way round: auto flip can change ship.angle by a full turn
	const TAU = Math.PI * 2;
	const behind = ((ship.angle - heading + Math.PI) % TAU + TAU) % TAU - Math.PI;
	const lag = behind * Math.exp(-dt / CAMERA_SMOOTH_TIME);
	heading = ship.angle - Math.max(-CAMERA_MAX_LAG, Math.min(CAMERA_MAX_LAG, lag));
}

/** Rotation applied to the world: turns the camera's heading up in "Rotate with Ship" mode, otherwise none. */
export function cameraRotation() {
	return rotateWithShip ? -(heading ?? ship.angle) - Math.PI / 2 : 0;
}

/** Enter camera space: world drawing code then works as if unrotated and unzoomed, with the ship at (cx, cy). */
export function applyCamera(ctx, cx, cy, zoom) {
	ctx.translate(cx, cy);
	ctx.scale(zoom, zoom);
	ctx.rotate(cameraRotation());
	ctx.translate(-cx, -cy);
}

/** Offset on screen, in pixels from the screen center, of the world point (x, y). */
export function worldToScreenOffset(x, y, zoom) {
	const dx = (x - ship.x) * zoom;
	const dy = (y - ship.y) * zoom;
	const cos = Math.cos(cameraRotation());
	const sin = Math.sin(cameraRotation());
	return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

/** Half the size of the square around the ship that covers the screen at any camera rotation. */
export function viewHalfExtent(canvas, zoom) {
	return Math.hypot(canvas.width, canvas.height) / 2 / Math.max(0.15, zoom || 1);
}

/**
 * Run `draw` for a label or icon above an object at (sx, sy), kept upright and the same size at any zoom,
 * at the UI scale like the HUD.
 * The origin is `above` world units over (sx, sy), on screen, so it follows the object's top edge.
 * From there `draw` works in UI-scaled screen pixels: up is negative y.
 */
export function drawUpright(ctx, sx, sy, above, draw) {
	ctx.save();
	ctx.translate(sx, sy);
	ctx.rotate(-cameraRotation());
	ctx.translate(0, -above);
	const s = fittedUiScale(ctx.canvas) / (zoom || 1);
	ctx.scale(s, s);
	draw();
	ctx.restore();
}
