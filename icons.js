// Resource icons. Each is centered on (x, y) and fits a size x size box, so they can be swapped freely.

export const MINERAL_COLOR = 'rgb(230,150,50)';
export const RESEARCH_COLOR = 'rgb(100,180,255)';
const SCIENCE_COLOR = 'rgb(180,140,255)';
export const CARGO_COLOR = 'rgb(176,132,84)';
const CORE_COLOR = 'rgb(90,230,220)';
const GLASS_COLOR = 'rgb(205,220,235)';

/** Mix an rgb() color toward white (amount > 0) or black (amount < 0). */
export function shade(color, amount) {
	const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(color);
	if (!m) return color;
	const target = amount > 0 ? 255 : 0;
	const t = Math.abs(amount);
	const [r, g, b] = m.slice(1, 4).map(v => Math.round(v * (1 - t) + target * t));
	return `rgb(${r},${g},${b})`;
}

/** Lighten dark colors so they stand out on the dark background; leaves the hue alone. */
export function readable(color) {
	const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(color);
	if (!m) return color;
	const rgb = m.slice(1, 4).map(Number);
	const max = Math.max(...rgb, 1);
	const scale = Math.max(1, 220 / max);
	return `rgb(${rgb.map(v => Math.round(v * scale)).join(',')})`;
}

function tracePolygon(ctx, points) {
	ctx.beginPath();
	points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
	ctx.closePath();
}

/** Set up a unit box: drawing code uses coordinates from -0.5 to 0.5. */
function withIcon(ctx, x, y, size, alpha, draw) {
	ctx.save();
	ctx.globalAlpha = alpha;
	ctx.translate(x, y);
	ctx.scale(size, size);
	ctx.lineJoin = 'round';
	ctx.lineCap = 'round';
	// About 1px at every size the HUD uses
	ctx.lineWidth = Math.max(1, size * 0.075) / size;
	draw();
	ctx.restore();
}

/** Science: a conical flask with liquid in the source planet's color. */
export function drawFlask(ctx, x, y, size, color, alpha) {
	const liquid = readable(color || SCIENCE_COLOR);
	withIcon(ctx, x, y, size, alpha, () => {
		// Body corners at the liquid's surface, a little below the neck
		tracePolygon(ctx, [[-0.21, 0.02], [0.21, 0.02], [0.4, 0.45], [-0.4, 0.45]]);
		ctx.fillStyle = liquid;
		ctx.fill();
		ctx.strokeStyle = GLASS_COLOR;
		tracePolygon(ctx, [[-0.13, -0.45], [0.13, -0.45], [0.13, -0.16], [0.4, 0.45], [-0.4, 0.45], [-0.13, -0.16]]);
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(-0.22, -0.45);
		ctx.lineTo(0.22, -0.45);
		ctx.stroke();
	});
}

/** Minerals: a cut gem, shaded by facet. */
export function drawGem(ctx, x, y, size, color, alpha) {
	const top = -0.38;
	const girdle = -0.1;
	const tip = 0.45;
	withIcon(ctx, x, y, size, alpha, () => {
		const facets = [
			[[[-0.26, top], [0.26, top], [0.17, girdle], [-0.17, girdle]], 0.5],
			[[[-0.26, top], [-0.17, girdle], [-0.48, girdle]], 0.25],
			[[[0.26, top], [0.48, girdle], [0.17, girdle]], 0],
			[[[-0.48, girdle], [-0.17, girdle], [0, tip]], 0.1],
			[[[-0.17, girdle], [0.17, girdle], [0, tip]], 0],
			[[[0.17, girdle], [0.48, girdle], [0, tip]], -0.3],
		];
		// Base coat hides the seams between facets
		tracePolygon(ctx, [[-0.26, top], [0.26, top], [0.48, girdle], [0, tip], [-0.48, girdle]]);
		ctx.fillStyle = color;
		ctx.fill();
		for (const [points, tone] of facets) {
			tracePolygon(ctx, points);
			ctx.fillStyle = shade(color, tone);
			ctx.fill();
		}
	});
}

/** Research: an atom, three orbits around a nucleus. */
export function drawAtom(ctx, x, y, size, color, alpha) {
	withIcon(ctx, x, y, size, alpha, () => {
		ctx.strokeStyle = color;
		ctx.fillStyle = color;
		ctx.lineWidth = Math.max(0.8, size * 0.055) / size;
		for (let i = 0; i < 3; i++) {
			ctx.beginPath();
			ctx.ellipse(0, 0, 0.47, 0.18, (i * Math.PI) / 3, 0, Math.PI * 2);
			ctx.stroke();
		}
		ctx.beginPath();
		ctx.arc(0, 0, 0.09, 0, Math.PI * 2);
		ctx.fill();
	});
}

/** Cargo: a strapped crate. */
export function drawCargoBox(ctx, x, y, size, alpha) {
	withIcon(ctx, x, y, size, alpha, () => {
		ctx.fillStyle = CARGO_COLOR;
		ctx.fillRect(-0.44, -0.4, 0.88, 0.8);
		ctx.fillStyle = shade(CARGO_COLOR, -0.35);
		ctx.fillRect(-0.09, -0.4, 0.18, 0.8);
		ctx.strokeStyle = shade(CARGO_COLOR, 0.45);
		ctx.strokeRect(-0.44, -0.4, 0.88, 0.8);
	});
}

/** Station core: a glowing hub inside a ring, like the middle of a station. */
export function drawStationCore(ctx, x, y, size, alpha) {
	withIcon(ctx, x, y, size, alpha, () => {
		ctx.strokeStyle = GLASS_COLOR;
		ctx.beginPath();
		ctx.arc(0, 0, 0.42, 0, Math.PI * 2);
		for (let i = 0; i < 4; i++) {
			const a = Math.PI / 4 + (i * Math.PI) / 2;
			ctx.moveTo(Math.cos(a) * 0.2, Math.sin(a) * 0.2);
			ctx.lineTo(Math.cos(a) * 0.42, Math.sin(a) * 0.42);
		}
		ctx.stroke();
		ctx.fillStyle = CORE_COLOR;
		ctx.beginPath();
		ctx.arc(0, 0, 0.2, 0, Math.PI * 2);
		ctx.fill();
	});
}

/** Draw an icon made of lines in one color, on the same unit square as the others. */
function drawLines(ctx, x, y, size, alpha, trace) {
	withIcon(ctx, x, y, size, alpha, () => {
		ctx.strokeStyle = GLASS_COLOR;
		ctx.lineWidth = Math.max(1, size * 0.09) / size;
		ctx.beginPath();
		trace();
		ctx.stroke();
	});
}

function traceLine(ctx, points) {
	points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

/** Upgrades: two chevrons pointing up. */
export function drawUpgrade(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		traceLine(ctx, [[-0.36, 0], [0, -0.36], [0.36, 0]]);
		traceLine(ctx, [[-0.36, 0.36], [0, 0], [0.36, 0.36]]);
	});
}

/** Volunteer work: a person. */
export function drawPerson(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		ctx.arc(0, -0.2, 0.19, 0, Math.PI * 2);
		ctx.moveTo(-0.38, 0.42);
		ctx.bezierCurveTo(-0.38, 0.02, 0.38, 0.02, 0.38, 0.42);
	});
}

/** Ramjet: a wide scoop feeding a narrow engine. */
export function drawRamjet(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		traceLine(ctx, [[-0.42, -0.4], [0.42, -0.4], [0.11, -0.02], [0.11, 0.2], [0.24, 0.42], [-0.24, 0.42], [-0.11, 0.2], [-0.11, -0.02], [-0.42, -0.4]]);
	});
}

/** Services: a wrench. */
export function drawWrench(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		// The jaw is open to the upper right, with the handle to the lower left
		ctx.arc(0.18, -0.18, 0.24, 0, Math.PI * 1.5);
		traceLine(ctx, [[0.01, -0.01], [-0.38, 0.38]]);
	});
}

/** Rename: a pencil. */
export function drawPencil(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		traceLine(ctx, [[-0.4, 0.4], [-0.32, 0.1], [0.2, -0.42], [0.42, -0.2], [-0.1, 0.32], [-0.4, 0.4]]);
	});
}

/** Undock: an arrow leaving through an open doorway. */
export function drawExit(ctx, x, y, size, alpha) {
	drawLines(ctx, x, y, size, alpha, () => {
		traceLine(ctx, [[-0.02, -0.4], [-0.4, -0.4], [-0.4, 0.4], [-0.02, 0.4]]);
		traceLine(ctx, [[-0.12, 0], [0.44, 0]]);
		traceLine(ctx, [[0.22, -0.22], [0.44, 0], [0.22, 0.22]]);
	});
}
