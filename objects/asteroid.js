import { drawUpright } from '../camera.js';
import { drawGem, MINERAL_COLOR } from '../icons.js';
import { zoom } from '../state.js';

const MINERAL_ICON_SIZE = 12; // on screen, unless the asteroid itself looks smaller

export function renderAsteroid(ctx, sx, sy, obj, gameTime) {
	ctx.save();
	ctx.translate(sx, sy);
	ctx.rotate(obj.angle + gameTime * obj.spin);
	ctx.fillStyle = obj.color;
	ctx.beginPath();
	ctx.moveTo(obj.verts[0].x, obj.verts[0].y);
	for (let i = 1; i < obj.verts.length; i++) {
		ctx.lineTo(obj.verts[i].x, obj.verts[i].y);
	}
	ctx.closePath();
	ctx.fill();
	ctx.strokeStyle = 'rgba(255,255,255,0.08)';
	ctx.lineWidth = 1;
	ctx.stroke();
	ctx.restore();

	// Asteroids give minerals: a gem on top, kept upright and no bigger than the rock looks
	const iconSize = Math.min(MINERAL_ICON_SIZE, obj.radius * (zoom || 1));
	if (iconSize >= 5) drawUpright(ctx, sx, sy, 0, () => drawGem(ctx, 0, 0, iconSize, MINERAL_COLOR, 0.85));
}

/** A lumpy outline around a circle of this radius. */
export function asteroidVerts(rng, radius) {
	const verts = [];
	const n = 7 + Math.floor(rng() * 5);
	for (let j = 0; j < n; j++) {
		const a = (j / n) * Math.PI * 2;
		const r = radius * (0.7 + rng() * 0.5);
		verts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
	}
	return verts;
}

export function generateAsteroid(rng, wx, wy, angle) {
	const radius = 15 + rng() * 40;
	const verts = asteroidVerts(rng, radius);
	const shade = Math.floor(40 + rng() * 50);
	return {
		type: 'asteroid',
		x: wx,
		y: wy,
		angle,
		radius,
		verts,
		color: `rgb(${shade + 20},${shade + 10},${shade})`,
		spin: (rng() - 0.5) * 0.3,
	};
}
