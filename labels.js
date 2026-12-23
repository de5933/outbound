// Map labels. Objects queue theirs while they're drawn, then renderLabels() draws them all over the finished map.
import { drawUpright } from './camera.js';

const LABEL_COLOR = '#fff';
const OUTLINE_COLOR = '#000';
const OUTLINE_WIDTH = 3; // half of it shows, outside the shape's edge

const queue = [];

/** Draw a label above an object once the rest of the map is done. Same arguments as drawUpright, which calls `draw`. */
export function queueLabel(sx, sy, above, draw) {
	queue.push({ sx, sy, above, draw });
}

/** Draw the queued labels. Call once per frame, in camera space, after everything else on the map. */
export function renderLabels(ctx) {
	for (const { sx, sy, above, draw } of queue) drawUpright(ctx, sx, sy, above, () => draw(ctx));
	queue.length = 0;
}

/** Text with a black outline, in the current font and alignment. */
export function drawOutlinedText(ctx, text, x, y, color = LABEL_COLOR) {
	ctx.lineJoin = 'round'; // miters would spike out of sharp corners
	ctx.lineWidth = OUTLINE_WIDTH;
	ctx.strokeStyle = OUTLINE_COLOR;
	ctx.strokeText(text, x, y);
	ctx.fillStyle = color;
	ctx.fillText(text, x, y);
}

/** Small pie chart with a black outline, filled clockwise from the top. `progress` is from 0 to 1. */
export function drawPie(ctx, x, y, radius, progress, color, emptyColor) {
	const top = -Math.PI / 2;
	ctx.beginPath();
	ctx.arc(x, y, radius, 0, Math.PI * 2);
	ctx.lineWidth = OUTLINE_WIDTH;
	ctx.strokeStyle = OUTLINE_COLOR;
	ctx.stroke();
	ctx.fillStyle = emptyColor;
	ctx.fill();
	if (progress <= 0) return;
	ctx.beginPath();
	ctx.moveTo(x, y);
	ctx.arc(x, y, radius, top, top + Math.min(1, progress) * Math.PI * 2);
	ctx.closePath();
	ctx.fillStyle = color;
	ctx.fill();
}
