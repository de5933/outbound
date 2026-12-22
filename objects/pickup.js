import {
	MINERAL_PICKUP_MAX_PER_CHUNK, MINERAL_PICKUP_MIN_AMOUNT, MINERAL_PICKUP_MAX_AMOUNT,
} from '../constants.js';
import { drawGem, MINERAL_COLOR } from '../icons.js';

/**
 * Loose minerals for one chunk. `place(x, y)` says whether a spot is open space; spots that aren't are skipped.
 * `idPrefix` makes each pickup's id unique across systems, so collecting one is remembered for that system only.
 */
export function generateMineralPickups(rng, cx, cy, chunkSize, idPrefix, place) {
	const pickups = [];
	const count = Math.floor(rng() * (MINERAL_PICKUP_MAX_PER_CHUNK + 1));
	for (let i = 0; i < count; i++) {
		const x = cx * chunkSize + rng() * chunkSize;
		const y = cy * chunkSize + rng() * chunkSize;
		const amount = MINERAL_PICKUP_MIN_AMOUNT
			+ Math.floor(rng() * (MINERAL_PICKUP_MAX_AMOUNT - MINERAL_PICKUP_MIN_AMOUNT + 1));
		const phase = rng() * Math.PI * 2;
		if (!place(x, y)) continue;
		pickups.push({
			type: 'mineral-pickup',
			id: `${idPrefix}:${cx},${cy}:${i}`,
			x, y,
			amount,
			radius: 8 + amount, // bigger piles look bigger
			phase,
		});
	}
	return pickups;
}

/** A glowing gem that rocks gently. */
export function renderMineralPickup(ctx, sx, sy, obj, gameTime) {
	const pulse = 0.75 + Math.sin(gameTime * 3 + obj.phase) * 0.25;
	const glowR = obj.radius * 2.5;
	const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
	glow.addColorStop(0, `rgba(230,150,50,${0.35 * pulse})`);
	glow.addColorStop(1, 'rgba(230,150,50,0)');
	ctx.fillStyle = glow;
	ctx.fillRect(sx - glowR, sy - glowR, glowR * 2, glowR * 2);

	ctx.save();
	ctx.translate(sx, sy);
	ctx.rotate(Math.sin(gameTime * 0.8 + obj.phase) * 0.35);
	drawGem(ctx, 0, 0, obj.radius * 2, MINERAL_COLOR, 0.8 + pulse * 0.2);
	ctx.restore();
}
