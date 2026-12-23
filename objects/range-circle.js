/** Faint circle showing how far an object's effect reaches, brighter while the ship is inside it. */
export function drawRangeCircle(ctx, sx, sy, obj, ship, range, color) {
	const inRange = Math.hypot(obj.x - ship.x, obj.y - ship.y) < range;
	ctx.strokeStyle = color;
	ctx.globalAlpha = inRange ? 0.25 : 0.12;
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.arc(sx, sy, range, 0, Math.PI * 2);
	ctx.stroke();
	ctx.globalAlpha = 1;
}
