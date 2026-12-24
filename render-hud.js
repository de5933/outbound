import {
	MINIMAP_SIZE, MINIMAP_PADDING, MINIMAP_RANGE,
	HB_WIDTH, HB_HEIGHT,
	HOLD_CELL_UNITS, HOLD_CELL_SIZE, HOLD_CELL_GAP, HOLD_COLUMNS,
	FONT_FAMILY, TEXT_COLOR, SHIP_LENGTH,
	STATION_ARROW_SIZE, STATION_ARROW_MARGIN, STATION_ARROW_FADE_DIST,
	LIFE_SUPPORT_DRAIN, LIFE_SUPPORT_NO_FUEL_MULT, LIFE_SUPPORT_WARN, LIFE_SUPPORT_CRITICAL,
	formatAmount, formatDistance,
} from './constants.js';
import { cameraRotation, worldToScreenOffset } from './camera.js';
import {
	drawAtom, drawCargoBox, drawExit, drawFlask, drawGem, drawPencil, drawPerson, drawRamjet, drawStationCore, drawUpgrade, drawWrench,
	CARGO_COLOR, MINERAL_COLOR, RESEARCH_COLOR,
} from './icons.js';
import { objectsNear } from './world.js';
import { universe, godMode } from './state.js';
import { tapKey, touchUi } from './input.js';
import { addTapZone, setWindowZones } from './tap-zones.js';
import {
	levelReqs, researchPerScience, stationPopulation, getStationMenuItems, getScienceEntries, getStationScienceEntries,
	shipCargoUsed, shipCargoCapacity, shipFuelMax, shipO2Max, lookupStationName, stationMaxDockSpeed, stationDrawSize,
	getHoldItems, levelNumeral, LEVEL_COLOR,
} from './objects/station.js';

// Rows of the in-game menus, tall enough on touch screens to hit with a finger
const MENU_ROW = touchUi ? 25 : 18;
const LIST_ROW = touchUi ? 26 : 20;

// The station menu's buttons
const STATION_GRID_TOP = 116;
const STATION_PAIR_HEIGHT = 34; // give and take
const STATION_WIDE_HEIGHT = touchUi ? 30 : 24;
const STATION_BUTTON_GAP = 5;
const STATION_WIDE_GAP = 6; // more, between the two kinds
const STATION_ICONS = {
	science: (ctx, x, y, alpha) => drawFlask(ctx, x, y, 20, null, alpha),
	minerals: (ctx, x, y, alpha) => drawGem(ctx, x, y, 20, MINERAL_COLOR, alpha),
	cargo: (ctx, x, y, alpha) => drawCargoBox(ctx, x, y, 18, alpha),
	upgrade: (ctx, x, y, alpha) => drawUpgrade(ctx, x, y, 15, alpha),
	core: (ctx, x, y, alpha) => drawStationCore(ctx, x, y, 17, alpha),
	volunteer: (ctx, x, y, alpha) => drawPerson(ctx, x, y, 16, alpha),
	ramjet: (ctx, x, y, alpha) => drawRamjet(ctx, x, y, 16, alpha),
	services: (ctx, x, y, alpha) => drawWrench(ctx, x, y, 17, alpha),
	rename: (ctx, x, y, alpha) => drawPencil(ctx, x, y, 15, alpha),
	undock: (ctx, x, y, alpha) => drawExit(ctx, x, y, 15, alpha),
};

const HINT_KEYS = { SPACE: 'Space', TAB: 'Tab', DEL: 'Delete', F: 'KeyF', T: 'KeyT', Y: 'KeyY', N: 'KeyN' };

/**
 * Centered key hints like '[SPACE] Open  [F] Undock', each of which can also be clicked. On touch screens they
 * are drawn as buttons without the keys. Uses the current font and color.
 */
export function drawKeyHints(ctx, text, cx, y) {
	const hints = text.split('  ').flatMap((part) => {
		const [, key, label] = part.match(/^\[(.+?)\] (.*)$/);
		const code = HINT_KEYS[key];
		if (touchUi && !code) return []; // W/S: rows are tapped instead
		return [{ code, label: touchUi ? label : part }];
	});
	const pad = touchUi ? 12 : 0;
	const gap = 8;
	const widths = hints.map(h => ctx.measureText(h.label).width + pad * 2);
	let x = cx - (widths.reduce((a, b) => a + b, 0) + gap * (hints.length - 1)) / 2;
	ctx.textAlign = 'left';
	hints.forEach(({ code, label }, i) => {
		if (touchUi) {
			ctx.strokeStyle = 'rgba(80,180,255,0.5)';
			ctx.lineWidth = 1;
			ctx.strokeRect(x, y - 19, widths[i], 28);
		}
		ctx.fillText(label, x + pad, y);
		const grow = touchUi ? 4 : 0;
		if (code) addTapZone(ctx, x - grow, y - 19 - grow, widths[i] + grow * 2, 28 + grow * 2, () => tapKey(code));
		x += widths[i] + gap;
	});
	ctx.textAlign = 'start';
}

/** Shrink what is drawn next around the middle of the screen, if a panel of this size wouldn't fit. */
function fitPanel(ctx, canvas, w, h) {
	const s = Math.min(1, (canvas.width - 8) / w, (canvas.height - 8) / h);
	ctx.translate(canvas.width / 2, canvas.height / 2);
	ctx.scale(s, s);
	ctx.translate(-canvas.width / 2, -canvas.height / 2);
}

/** Build an rgba() string from the global TEXT_COLOR with a given alpha. */
function textColor(alpha) {
	return `rgba(${TEXT_COLOR[0]},${TEXT_COLOR[1]},${TEXT_COLOR[2]},${alpha})`;
}

function renderMinimapBlip(ctx, px, py, obj, alpha, mmScale) {
	if (obj.type === 'asteroid') {
		ctx.fillStyle = `rgba(160,140,120,${alpha})`;
		ctx.beginPath();
		ctx.arc(px, py, Math.max(1, obj.radius * mmScale), 0, Math.PI * 2);
		ctx.fill();
	} else if (obj.type === 'planet') {
		ctx.fillStyle = obj.color1;
		ctx.globalAlpha = alpha;
		ctx.beginPath();
		ctx.arc(px, py, Math.max(2, obj.radius * mmScale), 0, Math.PI * 2);
		ctx.fill();
		ctx.globalAlpha = 1;
	} else if (obj.type === 'station') {
		const lvl = obj.level || 1;
		const blipSize = 2 + Math.min(lvl - 1, 4);  // grows from 2 to 6
		const bright = Math.min(1, 0.7 + (lvl - 1) * 0.06);
		ctx.fillStyle = `rgba(180,180,220,${alpha * bright})`;
		ctx.fillRect(px - blipSize / 2, py - blipSize / 2, blipSize, blipSize);
		// Level 3+ : tiny glow ring
		if (lvl >= 3) {
			ctx.strokeStyle = `rgba(100,180,255,${alpha * 0.3})`;
			ctx.lineWidth = 0.5;
			ctx.beginPath();
			ctx.arc(px, py, blipSize + 2, 0, Math.PI * 2);
			ctx.stroke();
		}
	} else if (obj.type === 'debris') {
		ctx.fillStyle = `rgba(120,110,100,${alpha * 0.6})`;
		ctx.fillRect(px - 1, py - 1, 2, 2);
	} else if (obj.type === 'mineral-pickup') {
		ctx.fillStyle = MINERAL_COLOR;
		ctx.globalAlpha = alpha;
		ctx.beginPath();
		ctx.arc(px, py, 1.5, 0, Math.PI * 2);
		ctx.fill();
		ctx.globalAlpha = 1;
	}
}

export function renderMinimap(ctx, canvas, visibleObjects, ship) {
	const mmX = canvas.width - MINIMAP_SIZE - MINIMAP_PADDING;
	const mmY = MINIMAP_PADDING;
	const mmScale = MINIMAP_SIZE / (MINIMAP_RANGE * 2);
	const mmCx = mmX + MINIMAP_SIZE / 2;
	const mmCy = mmY + MINIMAP_SIZE / 2;
	const mmR = MINIMAP_SIZE / 2;

	// Background
	ctx.fillStyle = 'rgba(0,0,0,0.6)';
	ctx.strokeStyle = 'rgba(80,180,255,0.3)';
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.arc(mmCx, mmCy, mmR, 0, Math.PI * 2);
	ctx.fill();
	ctx.stroke();

	// Clip to circle
	ctx.save();
	ctx.beginPath();
	ctx.arc(mmCx, mmCy, mmR - 1, 0, Math.PI * 2);
	ctx.clip();

	// Same orientation as the main view
	ctx.translate(mmCx, mmCy);
	ctx.rotate(cameraRotation());

	// Visible objects
	const visible = new Set(visibleObjects);
	for (const obj of visibleObjects) {
		const dx = (obj.x - ship.x) * mmScale;
		const dy = (obj.y - ship.y) * mmScale;
		if (dx * dx + dy * dy > mmR * mmR) continue;
		renderMinimapBlip(ctx, dx, dy, obj, 0.7, mmScale);
	}

	// Extended range objects
	for (const obj of objectsNear(ship.x, ship.y, MINIMAP_RANGE)) {
		if (visible.has(obj)) continue;
		const dx = (obj.x - ship.x) * mmScale;
		const dy = (obj.y - ship.y) * mmScale;
		if (dx * dx + dy * dy > mmR * mmR) continue;
		renderMinimapBlip(ctx, dx, dy, obj, 0.4, mmScale);
	}

	ctx.restore();

	// Ship indicator
	ctx.save();
	ctx.translate(mmCx, mmCy);
	ctx.rotate(ship.angle + cameraRotation());
	ctx.fillStyle = '#0f0';
	ctx.beginPath();
	ctx.moveTo(5, 0);
	ctx.lineTo(-3, -3);
	ctx.lineTo(-3, 3);
	ctx.closePath();
	ctx.fill();
	ctx.restore();

	// Velocity vector
	const vLen = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
	if (vLen > 5) {
		const vScale = Math.min(MINIMAP_SIZE / 3, vLen * mmScale * 8);
		ctx.save();
		ctx.translate(mmCx, mmCy);
		ctx.rotate(cameraRotation());
		ctx.strokeStyle = 'rgba(0,255,0,0.4)';
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.lineTo((ship.vx / vLen) * vScale, (ship.vy / vLen) * vScale);
		ctx.stroke();
		ctx.restore();
	}
}

/** Arrows on the screen edge pointing to the stations that are off screen; nearer ones are brighter. */
export function renderStationArrows(ctx, canvas, stations, ship, zoom) {
	if (ship.dead) return;
	const halfW = canvas.width / 2;
	const halfH = canvas.height / 2;
	const arrows = [];
	for (const station of stations) {
		const { x, y } = worldToScreenOffset(station.x, station.y, zoom);
		const r = stationDrawSize(station) * zoom;
		if (Math.abs(x) < halfW + r && Math.abs(y) < halfH + r) continue;
		arrows.push({ x, y, dist: Math.hypot(station.x - ship.x, station.y - ship.y) });
	}
	arrows.sort((a, b) => b.dist - a.dist); // nearest on top

	const s = STATION_ARROW_SIZE;
	for (const { x, y, dist } of arrows) {
		// Where the line from the screen center to the station meets the edge
		const t = Math.min(
			(halfW - STATION_ARROW_MARGIN) / Math.abs(x),
			(halfH - STATION_ARROW_MARGIN) / Math.abs(y),
		);
		ctx.save();
		ctx.translate(halfW + x * t, halfH + y * t);
		ctx.rotate(Math.atan2(y, x));
		ctx.fillStyle = `rgba(180,200,255,${0.95 - 0.6 * Math.min(1, dist / STATION_ARROW_FADE_DIST)})`;
		ctx.beginPath();
		ctx.moveTo(s, 0);
		ctx.lineTo(-s, -s * 0.8);
		ctx.lineTo(-s * 0.5, 0);
		ctx.lineTo(-s, s * 0.8);
		ctx.closePath();
		ctx.fill();
		ctx.restore();
	}
}

/** A labelled bar above the bottom center of the screen, `fromBottom` pixels up, filled to `ratio`. */
function renderStatusBar(ctx, canvas, fromBottom, ratio, color, label) {
	const x = (canvas.width - HB_WIDTH) / 2;
	const y = canvas.height - fromBottom;

	ctx.fillStyle = 'rgba(0,0,0,0.5)';
	ctx.fillRect(x - 1, y - 1, HB_WIDTH + 2, HB_HEIGHT + 2);

	ctx.fillStyle = color;
	ctx.fillRect(x, y, HB_WIDTH * Math.max(0, Math.min(1, ratio)), HB_HEIGHT);

	ctx.strokeStyle = 'rgba(255,255,255,0.3)';
	ctx.lineWidth = 1;
	ctx.strokeRect(x - 1, y - 1, HB_WIDTH + 2, HB_HEIGHT + 2);

	ctx.fillStyle = textColor(0.5);
	ctx.font = `9px ${FONT_FAMILY}`;
	ctx.textAlign = 'right';
	ctx.fillText(label, x - 5, y + HB_HEIGHT - 1);
	ctx.textAlign = 'start';
}

/** Hull, fuel and life support bars. */
export function renderStatusBars(ctx, canvas, ship) {
	renderStatusBar(ctx, canvas, 40, ship.hp / ship.maxHp, 'rgb(187, 62, 62)', 'HULL');
	renderStatusBar(ctx, canvas, 56, ship.fuel / shipFuelMax(ship), ship.refueling ? '#c8f' : '#a4f', 'FUEL');
	const o2 = ship.lifeSupport / shipO2Max(ship);
	renderStatusBar(ctx, canvas, 72, o2, o2 > 0.4 ? '#0c8' : o2 > 0.15 ? '#f80' : '#f44', 'O\u2082');
}

/** Warns, above the status bars, that oxygen is running low and how long is left; the screen edges glow red when it is critical. */
export function renderLifeSupportWarning(ctx, canvas, ship, gameTime) {
	if (ship.dead || ship.interacting || godMode) return;
	const ratio = ship.lifeSupport / shipO2Max(ship);
	if (ratio > LIFE_SUPPORT_WARN) return;
	const critical = ratio <= LIFE_SUPPORT_CRITICAL;
	const pulse = 0.5 + Math.sin(gameTime * (critical ? 8 : 4)) * 0.5;
	const noFuel = ship.fuel <= 0;
	const secondsLeft = Math.ceil(ship.lifeSupport / (LIFE_SUPPORT_DRAIN * (noFuel ? LIFE_SUPPORT_NO_FUEL_MULT : 1)));
	const timeLeft = secondsLeft >= 60
		? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
		: `${secondsLeft}s`;

	if (critical) {
		const r = Math.hypot(canvas.width, canvas.height) / 2;
		const vignette = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, r * 0.6, canvas.width / 2, canvas.height / 2, r);
		vignette.addColorStop(0, 'rgba(255,40,40,0)');
		vignette.addColorStop(1, `rgba(255,40,40,${0.12 + pulse * 0.18})`);
		ctx.fillStyle = vignette;
		ctx.fillRect(0, 0, canvas.width, canvas.height);
	}

	const y = canvas.height - 82;
	ctx.textAlign = 'center';
	ctx.font = `bold 13px ${FONT_FAMILY}`;
	ctx.fillStyle = critical ? `rgba(255,70,70,${0.6 + pulse * 0.4})` : `rgba(255,150,40,${0.6 + pulse * 0.3})`;
	ctx.fillText(`${critical ? 'LIFE SUPPORT CRITICAL' : 'LOW LIFE SUPPORT'}  ${timeLeft}`, canvas.width / 2, y);
	ctx.font = `11px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.7);
	ctx.fillText(noFuel ? 'Out of fuel: O\u2082 is draining fast' : 'Dock at a station to restock O\u2082', canvas.width / 2, y - 16);
	ctx.textAlign = 'start';
}

/**
 * What each cell of the hold grid contains: minerals first, then cargo, as [{ minerals, cargo }] in units.
 * Cargo starts in a cell of its own, unless there's only room if it shares the last mineral cell.
 */
function holdCells(ship) {
	const cells = Array.from({ length: Math.ceil(shipCargoCapacity(ship) / HOLD_CELL_UNITS) }, () => ({ minerals: 0, cargo: 0 }));
	const minerals = Math.floor(ship.minerals);
	const cargo = shipCargoUsed(ship) - minerals;
	const fill = (type, amount, start) => {
		for (let i = start; amount > 0 && i < cells.length; i++) {
			const units = Math.min(amount, HOLD_CELL_UNITS - cells[i].minerals);
			cells[i][type] = units;
			amount -= units;
		}
	};
	fill('minerals', minerals, 0);
	const ownCell = Math.ceil(minerals / HOLD_CELL_UNITS);
	const fits = ownCell + Math.ceil(cargo / HOLD_CELL_UNITS) <= cells.length;
	fill('cargo', cargo, fits ? ownCell : Math.floor(minerals / HOLD_CELL_UNITS));
	return cells;
}

/** One cell of the hold grid: the background fills up with the amount, under an icon of what's inside. */
function drawHoldCell(ctx, x, y, cell, mineralAlpha) {
	const size = HOLD_CELL_SIZE;
	ctx.fillStyle = 'rgba(10,15,30,0.6)';
	ctx.fillRect(x, y, size, size);

	const mineralH = (cell.minerals / HOLD_CELL_UNITS) * size;
	const cargoH = (cell.cargo / HOLD_CELL_UNITS) * size;
	ctx.globalAlpha = 0.35;
	ctx.fillStyle = MINERAL_COLOR;
	ctx.fillRect(x, y + size - mineralH, size, mineralH);
	ctx.fillStyle = CARGO_COLOR;
	ctx.fillRect(x, y + size - mineralH - cargoH, size, cargoH);
	ctx.globalAlpha = 1;

	ctx.strokeStyle = textColor(cell.minerals || cell.cargo ? 0.5 : 0.25);
	ctx.lineWidth = 1;
	ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

	const mid = size / 2;
	if (cell.minerals && cell.cargo) {
		drawCargoBox(ctx, x + mid - 3.5, y + mid - 3.5, 8, 0.9);
		drawGem(ctx, x + mid + 3.5, y + mid + 3.5, 8, MINERAL_COLOR, mineralAlpha);
	} else if (cell.minerals) {
		drawGem(ctx, x + mid, y + mid, 12, MINERAL_COLOR, mineralAlpha);
	} else if (cell.cargo) {
		drawCargoBox(ctx, x + mid, y + mid, 11, 0.9);
	}
}

/** What the ship carries, in the lower left. From the bottom up: the hold as a grid, a station core, then science. */
export function renderHold(ctx, canvas, ship, gameTime) {
	if (ship.dead) return;
	const x = 16;
	const lineH = 22;
	const pitch = HOLD_CELL_SIZE + HOLD_CELL_GAP;
	const pulse = 0.85 + Math.sin(gameTime * 3) * 0.15; // for what's being gathered right now

	// Sit level with the status bars, or above them if the window is too narrow for both
	const barsLeft = (canvas.width - HB_WIDTH) / 2 - 40; // with their labels
	const bottom = canvas.height - (x + HOLD_COLUMNS * pitch > barsLeft ? 88 : 24);

	const cells = holdCells(ship);
	const gridY = bottom - Math.ceil(cells.length / HOLD_COLUMNS) * pitch + HOLD_CELL_GAP;
	cells.forEach((cell, i) => {
		const column = i % HOLD_COLUMNS;
		const row = Math.floor(i / HOLD_COLUMNS);
		drawHoldCell(ctx, x + column * pitch, gridY + row * pitch, cell, ship.gatheringMinerals ? pulse : 0.9);
	});

	let y = gridY - 8;
	ctx.font = `bold 13px ${FONT_FAMILY}`;
	ctx.textAlign = 'left';
	const used = shipCargoUsed(ship);
	const capacity = shipCargoCapacity(ship);
	ctx.fillStyle = used / capacity > 0.9 ? 'rgba(255,100,100,0.9)' : textColor(0.9);
	ctx.fillText(`Hold ${used}/${capacity}`, x, y);
	addTapZone(ctx, x, y - 14, HOLD_COLUMNS * pitch, bottom - y + 14, () => tapKey('KeyT'));
	y -= lineH;

	if (ship.hasStationCore) {
		drawStationCore(ctx, x + 8, y - 4, 16, 0.95);
		ctx.fillStyle = textColor(0.9);
		ctx.fillText('Station Core', x + 22, y);
		y -= lineH;
	}

	const entries = Object.entries(ship.science).filter(([, e]) => e.amount > 0);
	if (!entries.length) return;
	y -= (entries.length - 1) * lineH;
	ctx.fillStyle = textColor(0.8);
	ctx.fillText('Science', x, y - lineH);
	for (const [key, entry] of entries) {
		const alpha = ship.gatheringScience?.includes(key) ? pulse : 0.8;
		drawFlask(ctx, x + 8, y - 4, 16, entry.planetColor, alpha);
		ctx.fillStyle = textColor(alpha);
		ctx.fillText(`${entry.planetName}  ${formatAmount(entry.amount)}`, x + 22, y);
		y += lineH;
	}
}

/** Drawn in screen space so the text keeps its size at any zoom. */
export function renderScienceCounter(ctx, cx, cy, ship, gameTime, zoom, reach) {
	const hasScience = ship.gatheringScience && ship.gatheringScience.length > 0;
	const hasMinerals = ship.gatheringMinerals;
	if ((!hasScience && !hasMinerals) || ship.dead) return;
	const pulse = 0.7 + Math.sin(gameTime * 3) * 0.3;
	ctx.save();
	const lineHeight = 24;
	const iconSize = 16;
	ctx.font = `bold 18px ${FONT_FAMILY}`;
	ctx.textAlign = 'center';
	// Text stays centered on the ship; each icon hangs off its line's left edge, so a long
	// planet name pushes the icon out instead of running into it
	const iconXFor = (text) => cx - ctx.measureText(text).width / 2 - 8 - iconSize / 2;
	const totalItems = (hasScience ? ship.gatheringScience.length : 0) + (hasMinerals ? 1 : 0);
	// Only the ship's on-screen size follows zoom. The nose cone tip sits 10 past half its
	// length (renderNoseCone), which clears the ship at any rotation. The cargo bar and its
	// label hang below the last text line, so lift past them too. The dock prompt sits between
	// the flight widget and the text.
	const shipTop = cy - Math.max((SHIP_LENGTH / 2 + 10) * zoom, reach + 22);
	const belowLastLine = hasMinerals ? 30 : 0;
	let y = shipTop - 16 - belowLastLine - (totalItems - 1) * lineHeight;
	if (y < 20 && cx - reach > 200) {
		// No room above the widget on a phone held sideways: put it to the left
		cx -= reach + 100;
		y = cy - 75;
	}

	if (hasScience) {
		for (const pKey of ship.gatheringScience) {
			const entry = ship.science[pKey];
			if (!entry) continue;
			const text = `${entry.planetName} Science ${formatAmount(entry.amount)}`;
			drawFlask(ctx, iconXFor(text), y - 6, iconSize, entry.planetColor, pulse);
			ctx.fillStyle = textColor(pulse);
			ctx.fillText(text, cx, y);
			y += lineHeight;
		}
	}

	if (hasMinerals) {
		const text = `Minerals ${Math.floor(ship.minerals)}`;
		drawGem(ctx, iconXFor(text), y - 6, iconSize, MINERAL_COLOR, pulse);
		ctx.fillStyle = `rgba(220,160,60,${pulse})`;
		ctx.fillText(text, cx, y);
		y += 12;

		// Cargo capacity bar
		const used = shipCargoUsed(ship);
		const pct = used / shipCargoCapacity(ship);
		const barW = 160;
		const barH = 6;
		const barX = cx - barW / 2;
		const barPulse = 0.6 + Math.sin(gameTime * 4) * 0.15;

		ctx.fillStyle = 'rgba(30,40,60,0.8)';
		ctx.fillRect(barX, y, barW, barH);

		const fillColor = pct > 0.9 ? `rgba(255,80,80,${barPulse})` : `rgba(220,160,60,${barPulse})`;
		ctx.fillStyle = fillColor;
		ctx.fillRect(barX, y, barW * pct, barH);

		ctx.strokeStyle = `rgba(220,160,60,${barPulse * 0.5})`;
		ctx.lineWidth = 0.5;
		ctx.strokeRect(barX, y, barW, barH);

		// Label
		ctx.font = `10px ${FONT_FAMILY}`;
		ctx.fillStyle = textColor(barPulse);
		ctx.fillText(`${Math.floor(used)}/${shipCargoCapacity(ship)}`, cx, y + barH + 12);

		y += 34;
	}

	ctx.restore();
}

export function renderGameOver(ctx, cx, cy, ship) {
	// Explosion flash (hull death only)
	if (ship.deathCause === 'VESSEL DESTROYED' && ship.deathTime < 0.3) {
		const flashAlpha = (1 - ship.deathTime / 0.3) * 0.5;
		const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 150);
		grad.addColorStop(0, `rgba(255,200,50,${flashAlpha})`);
		grad.addColorStop(0.5, `rgba(255,100,20,${flashAlpha * 0.5})`);
		grad.addColorStop(1, 'rgba(255,50,0,0)');
		ctx.fillStyle = grad;
		ctx.fillRect(cx - 150, cy - 150, 300, 300);
	}
}

export function renderInteractPrompt(ctx, cx, cy, ship, gameTime, reach) {
	if (ship.dead || ship.interacting) return;
	if (!ship.nearStation) return;
	// Above the flight widget, which reaches this far from the ship
	const y = cy - reach - 14;
	const pulse = 0.6 + Math.sin(gameTime * 4) * 0.2;
	ctx.fillStyle = textColor(pulse);
	ctx.font = `13px ${FONT_FAMILY}`;
	ctx.textAlign = 'center';
	if (ship.nearStation.type === 'starship') {
		drawKeyHints(ctx, ship.dockedWithRamjet ? '[F] Detach Ramjet' : '[F] Attach Ramjet', cx, y);
	} else {
		const maxDock = stationMaxDockSpeed(ship.nearStation);
		const speed = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
		const ok = speed <= maxDock;
		if (!ok) ctx.fillStyle = `rgba(255,140,140,${pulse})`;
		drawKeyHints(ctx, `[F] Dock — max ${Math.round(maxDock)} m/s`, cx, y);
	}
	ctx.textAlign = 'start';
}

export function renderInventory(ctx, canvas, ship, gameTime) {
	if (!ship.inventoryOpen) return;

	const menuW = 340;
	const sciEntries = Object.values(ship.science).filter(e => e.amount > 0);
	const holdItems = getHoldItems(ship);

	const sciLines = sciEntries.length ? sciEntries.length + 1 : 1;
	const holdLines = holdItems.length ? holdItems.length + 1 : 2;
	const totalLines = sciLines + holdLines + 1;
	const menuH = 86 + totalLines * LIST_ROW;
	const menuX = (canvas.width - menuW) / 2;
	const menuY = (canvas.height - menuH) / 2;

	ctx.save();
	fitPanel(ctx, canvas, menuW, menuH);
	drawMenuPanel(ctx, canvas, menuX, menuY, menuW, menuH);

	// Title
	ctx.fillStyle = textColor(1);
	ctx.font = `bold 18px ${FONT_FAMILY}`;
	ctx.textAlign = 'center';
	ctx.fillText('Inventory', menuX + menuW / 2, menuY + 30);
	ctx.textAlign = 'left';

	const leftCol = menuX + 24;
	let y = menuY + 56;

	// --- Science section ---
	ctx.font = `bold 13px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.6);
	ctx.fillText('Science', leftCol, y);
	y += LIST_ROW;

	ctx.font = `12px ${FONT_FAMILY}`;
	if (sciEntries.length) {
		for (const entry of sciEntries) {
			drawFlask(ctx, leftCol + 20, y - 4, 14, entry.planetColor, 0.9);
			ctx.fillStyle = textColor(0.8);
			ctx.fillText(`${entry.planetName}`, leftCol + 34, y);
			ctx.textAlign = 'right';
			ctx.fillText(`${formatAmount(entry.amount)}`, menuX + menuW - 24, y);
			ctx.textAlign = 'left';
			y += LIST_ROW;
		}
	} else {
		ctx.fillStyle = textColor(0.4);
		ctx.fillText('  None', leftCol, y);
		y += LIST_ROW;
	}

	// Divider
	ctx.strokeStyle = 'rgba(80,180,255,0.15)';
	ctx.lineWidth = 1;
	ctx.beginPath(); ctx.moveTo(menuX + 20, y - 12); ctx.lineTo(menuX + menuW - 20, y - 12); ctx.stroke();
	y += 6;

	// --- Hold section ---
	const used = shipCargoUsed(ship);
	ctx.font = `bold 13px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.6);
	ctx.fillText(`Hold (${Math.floor(used)}/${shipCargoCapacity(ship)})`, leftCol, y);
	y += LIST_ROW;

	ctx.font = `12px ${FONT_FAMILY}`;
	if (holdItems.length) {
		for (let i = 0; i < holdItems.length; i++) {
			const item = holdItems[i];
			const isSel = i === ship.inventoryIndex;
			// Only selects, as using an item can throw it away
			addTapZone(ctx, leftCol - 4, y - 4 - LIST_ROW / 2, menuW - 40, LIST_ROW, () => { ship.inventoryIndex = i; });

			if (isSel) {
				const rowH = 16;
				const pulse = 0.15 + Math.sin(gameTime * 4) * 0.05;
				ctx.fillStyle = `rgba(80,180,255,${pulse})`;
				ctx.fillRect(leftCol - 4, y - rowH + 4, menuW - 40, rowH);
				ctx.fillStyle = textColor(0.95);
			} else {
				ctx.fillStyle = textColor(0.7);
			}

			// Icon
			if (item.type === 'minerals') {
				drawGem(ctx, leftCol + 20, y - 4, 14, MINERAL_COLOR, isSel ? 1 : 0.8);
			} else if (item.type === 'cargo') {
				drawCargoBox(ctx, leftCol + 20, y - 4, 14, isSel ? 1 : 0.8);
			}

			// Columns: selection arrow, icon, label
			const hasIcon = item.type === 'minerals' || item.type === 'cargo';
			if (isSel) ctx.fillText('\u25B6', leftCol, y);
			ctx.fillText(item.label, leftCol + (hasIcon ? 34 : 14), y);
			ctx.textAlign = 'right';
			ctx.fillStyle = textColor(isSel ? 0.9 : 0.5);
			ctx.fillText(`${Math.floor(item.amount)}`, menuX + menuW - 24, y);
			ctx.textAlign = 'left';
			y += LIST_ROW;
		}
	} else {
		ctx.fillStyle = textColor(0.4);
		ctx.fillText('  Empty', leftCol, y);
		y += LIST_ROW;
	}

	// Deploy confirmation overlay
	if (ship.deployConfirm) {
		const dlgW = 280;
		const dlgH = 60;
		const dlgX = menuX + (menuW - dlgW) / 2;
		const dlgY = menuY + menuH - 90;

		ctx.fillStyle = 'rgba(10,15,30,0.95)';
		ctx.fillRect(dlgX, dlgY, dlgW, dlgH);
		ctx.strokeStyle = 'rgba(255,200,80,0.7)';
		ctx.lineWidth = 1;
		ctx.strokeRect(dlgX, dlgY, dlgW, dlgH);

		ctx.fillStyle = textColor(0.95);
		ctx.font = `bold 12px ${FONT_FAMILY}`;
		ctx.textAlign = 'center';
		ctx.fillText('Deploy Station Core here?', dlgX + dlgW / 2, dlgY + 22);
		ctx.font = `11px ${FONT_FAMILY}`;
		const pulse = 0.7 + Math.sin(gameTime * 4) * 0.2;
		ctx.fillStyle = textColor(pulse);
		setWindowZones(ctx, dlgX, dlgY, dlgW, dlgH);
		drawKeyHints(ctx, '[Y] Confirm  [N] Cancel', dlgX + dlgW / 2, dlgY + 44);
	}

	// Footer: what Space (or Delete) does to the selected row. In interstellar space nothing can be used.
	const sel = holdItems[ship.inventoryIndex];
	const action = universe.mode === 'local' && sel && INVENTORY_ACTIONS[sel.type];
	drawFooter(ctx, menuX, menuY, menuW, menuH, gameTime, action ? `${action}  [T] Close` : '[T] Close');
	ctx.restore();
}

const INVENTORY_ACTIONS = {
	minerals: '[SPACE] Jettison',
	cargo: '[SPACE] Jettison',
	core: '[SPACE] Deploy  [DEL] Jettison',
	assemble: '[SPACE] Assemble Starship',
	'launch-interstellar': '[SPACE] Launch',
	'salvage-ramjet': '[SPACE] Salvage',
};

export function renderStationCoreHUD(ctx, canvas, ship, gameTime, reach) {
	if (ship.dead) return;

	// Deploy message (success/failure feedback)
	if (ship.deployMessage && ship.deployMessageTime > 0) {
		const alpha = Math.min(1, ship.deployMessageTime);
		ctx.font = `bold 16px ${FONT_FAMILY}`;
		ctx.textAlign = 'center';
		ctx.fillStyle = textColor(alpha);
		ctx.fillText(ship.deployMessage, canvas.width / 2, canvas.height / 2 - reach - 64);
		ctx.textAlign = 'start';
	}
}

/** The pulsing line of key hints at the bottom of a menu panel. */
function drawFooter(ctx, menuX, menuY, menuW, menuH, gameTime, text) {
	ctx.fillStyle = textColor(0.5 + Math.sin(gameTime * 3) * 0.2);
	ctx.font = `13px ${FONT_FAMILY}`;
	drawKeyHints(ctx, text, menuX + menuW / 2, menuY + menuH - 18);
}

/** Helper: draw the standard menu panel frame (background, border, corner accents). */
function drawMenuPanel(ctx, canvas, menuX, menuY, menuW, menuH) {
	setWindowZones(ctx, menuX, menuY, menuW, menuH);
	// Dim the whole screen, however much the panel was shrunk to fit
	ctx.fillStyle = 'rgba(0,0,0,0.5)';
	ctx.fillRect(-canvas.width * 2, -canvas.height * 2, canvas.width * 5, canvas.height * 5);
	ctx.fillStyle = 'rgba(10,15,30,0.95)';
	ctx.fillRect(menuX, menuY, menuW, menuH);
	ctx.strokeStyle = 'rgba(80,180,255,0.6)';
	ctx.lineWidth = 1;
	ctx.strokeRect(menuX, menuY, menuW, menuH);
	const accentLen = 12;
	ctx.strokeStyle = 'rgba(80,180,255,0.9)';
	ctx.lineWidth = 2;
	ctx.beginPath(); ctx.moveTo(menuX, menuY + accentLen); ctx.lineTo(menuX, menuY); ctx.lineTo(menuX + accentLen, menuY); ctx.stroke();
	ctx.beginPath(); ctx.moveTo(menuX + menuW - accentLen, menuY); ctx.lineTo(menuX + menuW, menuY); ctx.lineTo(menuX + menuW, menuY + accentLen); ctx.stroke();
	ctx.beginPath(); ctx.moveTo(menuX, menuY + menuH - accentLen); ctx.lineTo(menuX, menuY + menuH); ctx.lineTo(menuX + accentLen, menuY + menuH); ctx.stroke();
	ctx.beginPath(); ctx.moveTo(menuX + menuW - accentLen, menuY + menuH); ctx.lineTo(menuX + menuW, menuY + menuH); ctx.lineTo(menuX + menuW, menuY + menuH - accentLen); ctx.stroke();
}

/** Make a menu row, with its text at y, act as if it was selected and Space was pressed. */
function addRowZone(ctx, leftCol, y, menuW, rowH, ship, indexKey, index) {
	addTapZone(ctx, leftCol - 4, y - 4 - rowH / 2, menuW - 40, rowH, () => {
		ship[indexKey] = index;
		tapKey('Space');
	});
}

/** Helper: render a list of menu items with selection highlight and number keys. `indexKey` is the ship's selection to set on tap. */
function drawMenuItems(ctx, items, ship, indexKey, leftCol, menuX, menuW, startY, gameTime) {
	let y = startY;
	const nameCol = leftCol + 22; // clear of the numbers
	let selectableNum = 0; // counter for selectable items (1-based display)
	ctx.font = `12px ${FONT_FAMILY}`;
	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const isSel = i === ship[indexKey];
		const numLabel = item.selectable ? ++selectableNum : 0;
		if (item.selectable) addRowZone(ctx, leftCol, y, menuW, MENU_ROW, ship, indexKey, i);

		if (item.selectable && isSel) {
			const pulse = 0.15 + Math.sin(gameTime * 4) * 0.05;
			ctx.fillStyle = `rgba(80,180,255,${pulse})`;
			ctx.fillRect(leftCol - 4, y - 12, menuW - 40, 16);
			ctx.fillStyle = textColor(0.95);
			ctx.fillText(`${numLabel}.`, leftCol, y);
			ctx.fillText(item.name, nameCol, y);
			if (item.status) { ctx.fillStyle = textColor(0.9); ctx.textAlign = 'right'; ctx.fillText(item.status, menuX + menuW - 24, y); ctx.textAlign = 'left'; }
		} else if (item.selectable) {
			ctx.fillStyle = textColor(0.5);
			ctx.fillText(`${numLabel}.`, leftCol, y);
			ctx.fillStyle = textColor(0.7);
			ctx.fillText(item.name, nameCol, y);
			if (item.status) { ctx.fillStyle = textColor(0.5); ctx.textAlign = 'right'; ctx.fillText(item.status, menuX + menuW - 24, y); ctx.textAlign = 'left'; }
		} else if (item.active) {
			ctx.fillStyle = textColor(0.8);
			ctx.fillText(item.name, nameCol, y);
			if (item.status) { ctx.fillStyle = textColor(0.5); ctx.textAlign = 'right'; ctx.fillText(item.status, menuX + menuW - 24, y); ctx.textAlign = 'left'; }
		} else {
			ctx.fillStyle = textColor(0.3);
			ctx.fillText(item.name, nameCol, y);
			if (item.status) { ctx.textAlign = 'right'; ctx.fillStyle = textColor(0.25); ctx.fillText(`\u{1F512} ${item.status}`, menuX + menuW - 24, y); ctx.textAlign = 'left'; }
		}

		// Costs with their resource icons, right-aligned to the left of the status
		if (item.showCosts) {
			const alpha = item.selectable ? (isSel ? 0.95 : 0.8) : 0.4;
			const statusW = item.status ? ctx.measureText(item.status).width + 14 : 0;
			let right = menuX + menuW - 24 - statusW;
			ctx.fillStyle = textColor(item.selectable ? (isSel ? 0.9 : 0.6) : 0.35);
			ctx.textAlign = 'right';
			const costs = [[item.costs.minerals, drawGem, MINERAL_COLOR], [item.costs.research, drawAtom, RESEARCH_COLOR]];
			for (const [cost, drawIcon, color] of costs) {
				if (!cost) continue;
				drawIcon(ctx, right - 6, y - 4, 13, color, alpha);
				ctx.fillText(`${cost}`, right - 16, y);
				right -= 62;
			}
			ctx.textAlign = 'left';
		}

		y += MENU_ROW;
	}
}

export function renderInteractMenu(ctx, canvas, ship, gameTime) {
	if (!ship.interacting || !ship.interactStation) return;
	const station = ship.interactStation;


	const level = station.level || 1;

	const menuItems = getStationMenuItems(station, ship);
	const wideCount = menuItems.filter(item => item.col === undefined).length;
	const pairCount = menuItems[menuItems.length - 1].row + 1 - wideCount;
	const wideTop = STATION_GRID_TOP + pairCount * (STATION_PAIR_HEIGHT + STATION_BUTTON_GAP) + STATION_WIDE_GAP;

	const menuW = 340;
	const menuH = wideTop + wideCount * (STATION_WIDE_HEIGHT + STATION_BUTTON_GAP) + (touchUi ? 14 : 36);
	const menuX = (canvas.width - menuW) / 2;
	const menuY = (canvas.height - menuH) / 2;
	const leftCol = menuX + 24;

	ctx.save();
	fitPanel(ctx, canvas, menuW, menuH);
	drawMenuPanel(ctx, canvas, menuX, menuY, menuW, menuH);

	// Level and station name, as on the map
	const numeral = levelNumeral(level);
	ctx.font = `bold 18px ${FONT_FAMILY}`;
	const numeralW = ctx.measureText(numeral).width + 8;
	const nameX = menuX + (menuW - numeralW - ctx.measureText(station.name).width) / 2 + numeralW;
	ctx.fillStyle = LEVEL_COLOR;
	ctx.fillText(numeral, nameX - numeralW, menuY + 30);
	ctx.fillStyle = textColor(1);
	ctx.fillText(station.name, nameX, menuY + 30);

	ctx.font = `12px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.9);
	ctx.textAlign = 'center';
	ctx.fillText(`Population ${stationPopulation(station).toLocaleString()}`, menuX + menuW / 2, menuY + 48);

	// Research + Minerals progress bars
	const reqs = levelReqs(level);
	const barX = menuX + 42;
	const barW = menuW - 66;
	const barH = 6;

	if (reqs) {
		const [resNeeded, minNeeded] = reqs;
		const resProgress = Math.min(1, station.storedResearch / resNeeded);
		const minProgress = Math.min(1, station.storedMinerals / minNeeded);
		const resBarY = menuY + 58;
		ctx.fillStyle = 'rgba(30,40,60,0.8)'; ctx.fillRect(barX, resBarY, barW, barH);
		ctx.fillStyle = 'rgba(100,180,255,0.8)'; ctx.fillRect(barX, resBarY, barW * resProgress, barH);
		ctx.strokeStyle = 'rgba(100,180,255,0.4)'; ctx.lineWidth = 1; ctx.strokeRect(barX, resBarY, barW, barH);
		const minBarY = resBarY + barH + 11;
		ctx.fillStyle = 'rgba(30,40,60,0.8)'; ctx.fillRect(barX, minBarY, barW, barH);
		ctx.fillStyle = 'rgba(220,160,60,0.8)'; ctx.fillRect(barX, minBarY, barW * minProgress, barH);
		ctx.strokeStyle = 'rgba(220,160,60,0.4)'; ctx.lineWidth = 1; ctx.strokeRect(barX, minBarY, barW, barH);
		drawAtom(ctx, barX - 12, resBarY + barH / 2, 15, RESEARCH_COLOR, 0.95);
		drawGem(ctx, barX - 12, minBarY + barH / 2, 14, MINERAL_COLOR, 0.95);
		ctx.fillStyle = textColor(0.6); ctx.font = `9px ${FONT_FAMILY}`; ctx.textAlign = 'right';
		ctx.fillText(`${Math.floor(station.storedResearch)}/${resNeeded}`, barX + barW, resBarY - 2);
		ctx.fillText(`${Math.floor(station.storedMinerals)}/${minNeeded}`, barX + barW, minBarY - 2);
		ctx.textAlign = 'left';
	} else {
		ctx.fillStyle = textColor(0.5); ctx.font = `9px ${FONT_FAMILY}`;
		ctx.textAlign = 'center'; ctx.fillText('Max Level', menuX + menuW / 2, menuY + 64); ctx.textAlign = 'left';
	}

	// Divider
	ctx.strokeStyle = 'rgba(80,180,255,0.3)'; ctx.lineWidth = 1;
	ctx.beginPath(); ctx.moveTo(menuX + 20, menuY + 88); ctx.lineTo(menuX + menuW - 20, menuY + 88); ctx.stroke();

	drawStationGrid(ctx, menuItems, ship, { menuX, menuY, menuW, pairCount, wideTop }, gameTime);
	if (!touchUi) drawFooter(ctx, menuX, menuY, menuW, menuH, gameTime, '[WASD] Move  [SPACE] Select');

	// ── Sub-menu overlays ──────────────────────────────────
	const panel = { menuX, menuY, menuW, menuH, leftCol };
	if (ship.collectScienceMenuOpen) {
		renderCollectScienceSubMenu(ctx, panel, station, ship, gameTime);
	} else if (ship.cargoMenuOpen) {
		renderCargoPickupSubMenu(ctx, panel, station, ship, gameTime);
	} else if (ship.scienceMenuOpen) {
		renderScienceGiveSubMenu(ctx, panel, station, ship, gameTime);
	} else if (ship.stationSubMenu) {
		const cat = menuItems.find(m => m.id === ship.stationSubMenu);
		if (cat) renderCategorySubMenu(ctx, panel, cat, ship, gameTime);
	}
	ctx.restore();
}

/** The station menu's buttons: give and take side by side, then the wide ones. */
function drawStationGrid(ctx, items, ship, { menuX, menuY, menuW, pairCount, wideTop }, gameTime) {
	const left = menuX + 20;
	const fullW = menuW - 40;
	const columnGap = 8;
	const pairW = (fullW - columnGap) / 2;

	ctx.font = `bold 11px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.6);
	ctx.textAlign = 'center';
	['SHIP', 'STATION'].forEach((title, col) => {
		ctx.fillText(title, left + col * (pairW + columnGap) + pairW / 2, menuY + STATION_GRID_TOP - 8);
	});
	ctx.textAlign = 'left';

	items.forEach((item, i) => {
		const isPair = item.col !== undefined;
		const isSel = i === ship.menuIndex;
		const w = isPair ? pairW : fullW;
		const h = isPair ? STATION_PAIR_HEIGHT : STATION_WIDE_HEIGHT;
		const x = left + (isPair ? item.col * (pairW + columnGap) : 0);
		const y = menuY + (isPair
			? STATION_GRID_TOP + item.row * (h + STATION_BUTTON_GAP)
			: wideTop + (item.row - pairCount) * (h + STATION_BUTTON_GAP));

		const pulse = 0.2 + Math.sin(gameTime * 4) * 0.05;
		ctx.fillStyle = `rgba(80,180,255,${!item.selectable ? 0.02 : isSel ? pulse : 0.06})`;
		ctx.fillRect(x, y, w, h);
		ctx.strokeStyle = `rgba(80,180,255,${isSel ? 0.9 : item.selectable ? 0.35 : 0.12})`;
		ctx.lineWidth = 1;
		ctx.strokeRect(x, y, w, h);

		const alpha = !item.selectable ? 0.35 : isSel ? 1 : 0.8;
		const middle = y + h / 2;
		STATION_ICONS[item.icon](ctx, x + 19, middle, alpha);
		const status = item.locked ? `\u{1F512} ${item.status}` : item.status;
		ctx.fillStyle = textColor(alpha);
		ctx.font = `13px ${FONT_FAMILY}`;
		ctx.fillText(item.name, x + 38, isPair && status ? y + 15 : middle + 4, w - 42); // squeezed if very long
		ctx.font = `11px ${FONT_FAMILY}`;
		ctx.fillStyle = textColor(alpha * 0.75);
		if (isPair) {
			if (status) ctx.fillText(status, x + 38, y + 28, w - 42);
		} else {
			ctx.textAlign = 'right';
			let right = x + w - 10;
			if (item.showResourceIcons) {
				drawGem(ctx, right - 7, middle, 14, MINERAL_COLOR, alpha);
				drawAtom(ctx, right - 25, middle, 15, RESEARCH_COLOR, alpha);
				right -= 38;
			}
			const shortcut = touchUi ? '' : item.shortcut;
			ctx.fillText(status || shortcut || (item.isCategory ? '\u25B8' : ''), right, middle + 4);
			ctx.textAlign = 'left';
		}

		// The gaps count too, for fingers
		const grow = STATION_BUTTON_GAP / 2;
		if (item.selectable) {
			addTapZone(ctx, x, y - grow, w, h + grow * 2, () => {
				ship.menuIndex = i;
				tapKey('Space');
			});
		}
	});
}

/** Cover the station menu with a sub-menu's panel, title and subtitle. */
function drawSubMenuFrame(ctx, { menuX, menuY, menuW, menuH }, title, subtitle) {
	setWindowZones(ctx, menuX, menuY, menuW, menuH);
	ctx.fillStyle = 'rgba(10,15,30,0.97)';
	ctx.fillRect(menuX + 1, menuY + 1, menuW - 2, menuH - 2);
	ctx.strokeStyle = 'rgba(80,180,255,0.6)';
	ctx.lineWidth = 1;
	ctx.strokeRect(menuX, menuY, menuW, menuH);

	ctx.fillStyle = textColor(1);
	ctx.font = `bold 16px ${FONT_FAMILY}`;
	ctx.textAlign = 'center';
	ctx.fillText(title, menuX + menuW / 2, menuY + 30);
	ctx.font = `11px ${FONT_FAMILY}`;
	ctx.fillStyle = textColor(0.6);
	ctx.fillText(subtitle, menuX + menuW / 2, menuY + 46);
	ctx.textAlign = 'left';

	ctx.strokeStyle = 'rgba(80,180,255,0.3)';
	ctx.beginPath(); ctx.moveTo(menuX + 20, menuY + 54); ctx.lineTo(menuX + menuW - 20, menuY + 54); ctx.stroke();
}

/**
 * A sub-menu with an "All" row, then one row per entry, as used to move science and cargo.
 * `drawValue(value, y, isSel)` draws a row's value on the right; each row is { label, value, drawIcon(x, y, alpha) }.
 */
function renderListSubMenu(ctx, panel, { title, subtitle, allLabel, allValue, rows, ship, indexKey, drawValue, footer }, gameTime) {
	const { menuX, menuY, menuW, menuH, leftCol } = panel;
	drawSubMenuFrame(ctx, panel, title, subtitle);
	const rowH = LIST_ROW;
	const selIdx = ship[indexKey];
	const highlight = (y) => {
		ctx.fillStyle = `rgba(80,180,255,${0.15 + Math.sin(gameTime * 4) * 0.05})`;
		ctx.fillRect(leftCol - 4, y - 4 - rowH / 2, menuW - 40, rowH);
	};
	let y = menuY + 74;

	const allSel = selIdx === 0;
	if (allSel) highlight(y);
	addRowZone(ctx, leftCol, y, menuW, rowH, ship, indexKey, 0);
	ctx.fillStyle = textColor(allSel ? 0.95 : 0.7);
	ctx.font = `bold 12px ${FONT_FAMILY}`;
	ctx.fillText(`${allSel ? '\u25B6' : '\u25B8'} ${allLabel}`, leftCol, y);
	ctx.font = `11px ${FONT_FAMILY}`;
	drawValue(allValue, y, allSel);
	y += rowH + 4;
	ctx.strokeStyle = 'rgba(80,180,255,0.15)';
	ctx.beginPath(); ctx.moveTo(menuX + 20, y - 6 - rowH / 2); ctx.lineTo(menuX + menuW - 20, y - 6 - rowH / 2); ctx.stroke();

	ctx.font = `12px ${FONT_FAMILY}`;
	rows.forEach((row, i) => {
		const isSel = selIdx === i + 1;
		if (isSel) highlight(y);
		addRowZone(ctx, leftCol, y, menuW, rowH, ship, indexKey, i + 1);
		row.drawIcon(leftCol + 20, y - 4, isSel ? 1 : 0.8);
		ctx.fillStyle = textColor(isSel ? 0.95 : 0.7);
		if (isSel) ctx.fillText('\u25B6', leftCol, y);
		ctx.fillText(row.label, leftCol + 34, y);
		drawValue(row.value, y, isSel);
		y += rowH;
	});

	drawFooter(ctx, menuX, menuY, menuW, menuH, gameTime, footer);
}

/** A plain value at the right edge of a list sub-menu row. */
function rightText(ctx, { menuX, menuW }, dimAlpha) {
	return (text, y, isSel) => {
		ctx.textAlign = 'right';
		ctx.fillStyle = textColor(isSel ? 0.9 : dimAlpha);
		ctx.fillText(text, menuX + menuW - 24, y);
		ctx.textAlign = 'left';
	};
}

function renderCategorySubMenu(ctx, panel, cat, ship, gameTime) {
	const { menuX, menuY, menuW, menuH, leftCol } = panel;
	drawSubMenuFrame(ctx, panel, cat.title || cat.name, ship.interactStation.name);
	drawMenuItems(ctx, cat.items, ship, 'subMenuIndex', leftCol, menuX, menuW, menuY + 72, gameTime);
	const canUse = cat.items.some(item => item.selectable);
	drawFooter(ctx, menuX, menuY, menuW, menuH, gameTime, canUse ? '[W/S] Select  [SPACE] Use  [TAB] Back' : '[TAB] Back');
}

function renderCargoPickupSubMenu(ctx, panel, station, ship, gameTime) {
	const cargos = station.availableCargo || [];
	const draw = rightText(ctx, panel, 0.5);
	renderListSubMenu(ctx, panel, {
		title: 'Take Cargo',
		subtitle: `from ${station.name}`,
		allLabel: 'Take All',
		allValue: `${Math.floor(cargos.reduce((sum, c) => sum + c.amount, 0))} units`,
		rows: cargos.map((c) => {
			const dist = Math.hypot(c.destX - station.x, c.destY - station.y);
			return {
				label: lookupStationName(c.destId, c.destName),
				value: `${Math.floor(c.amount)} \u00B7 ${formatDistance(dist)}`,
				drawIcon: (x, y, alpha) => drawCargoBox(ctx, x, y, 14, alpha),
			};
		}),
		ship,
		indexKey: 'cargoMenuIndex',
		drawValue: draw,
		footer: '[W/S] Select  [SPACE] Take  [TAB] Back',
	}, gameTime);
}

function renderCollectScienceSubMenu(ctx, panel, station, ship, gameTime) {
	const entries = getStationScienceEntries(station);
	renderListSubMenu(ctx, panel, {
		title: 'Take Science',
		subtitle: `from ${station.name}`,
		allLabel: 'Take All',
		allValue: `${formatAmount(entries.reduce((sum, e) => sum + Math.floor(e.entry.amount), 0))} sci`,
		rows: entries.map(({ entry }) => ({
			label: entry.planetName,
			value: `${formatAmount(entry.amount)} sci`,
			drawIcon: (x, y, alpha) => drawFlask(ctx, x, y, 14, entry.planetColor, alpha),
		})),
		ship,
		indexKey: 'collectScienceMenuIndex',
		drawValue: rightText(ctx, panel, 0.5),
		footer: '[W/S] Select  [SPACE] Take  [TAB] Back',
	}, gameTime);
}

function renderScienceGiveSubMenu(ctx, panel, station, ship, gameTime) {
	const { menuX, menuW } = panel;
	const entries = getScienceEntries(ship, station);
	// Science handed over and the research it makes, right-aligned
	const drawYield = ([amount, research], y, isSel) => {
		const right = menuX + menuW - 24;
		drawAtom(ctx, right - 6, y - 4, 13, RESEARCH_COLOR, isSel ? 1 : 0.8);
		ctx.textAlign = 'right';
		ctx.fillStyle = textColor(isSel ? 0.9 : 0.6);
		ctx.fillText(`${formatAmount(amount)} sci \u2192 ${formatAmount(research)}`, right - 16, y);
		ctx.textAlign = 'left';
	};
	const yields = entries.map(({ entry }) => [entry.amount, entry.amount * researchPerScience(station, entry)]);
	renderListSubMenu(ctx, panel, {
		title: 'Give Science',
		subtitle: `to ${station.name}`,
		allLabel: 'Give All',
		allValue: yields.reduce(([sci, res], [a, r]) => [sci + Math.floor(a), res + r], [0, 0]),
		rows: entries.map(({ entry }, i) => ({
			label: entry.planetName,
			value: yields[i],
			drawIcon: (x, y, alpha) => drawFlask(ctx, x, y, 14, entry.planetColor, alpha),
		})),
		ship,
		indexKey: 'scienceMenuIndex',
		drawValue: drawYield,
		footer: '[W/S] Select  [SPACE] Give  [TAB] Back',
	}, gameTime);
}
