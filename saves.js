// Save slots in localStorage. Each game has its own slot; the map or seed is just a property of it.

const PREFIX = 'space-game-save';
// Written by older versions, which kept one save per map/seed and a pointer to the last one played.
// Those saves are still listed: their key is used as the slot key as is.
const LEGACY_LAST_KEY = `${PREFIX}-last`;

export function newSaveKey() {
	return `${PREFIX}-game-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function hasSave(key) {
	return !!key && localStorage.getItem(key) !== null;
}

export function deleteSave(key) {
	localStorage.removeItem(key);
}

/** Remove everything the game has stored (saves and settings), leaving other apps on the same origin alone. */
export function clearStorage() {
	Object.keys(localStorage)
		.filter(key => key.startsWith('space-game-'))
		.forEach(key => localStorage.removeItem(key));
}

/** Parsed save data, or null if it is missing or unreadable. */
export function readSave(key) {
	try {
		const data = JSON.parse(localStorage.getItem(key));
		return data && data.ship ? data : null;
	} catch (e) {
		return null;
	}
}

function legacyLastKey() {
	try {
		const last = JSON.parse(localStorage.getItem(LEGACY_LAST_KEY));
		if (!last) return null;
		return last.worldMode === 'preset'
			? `${PREFIX}-preset-${last.presetMap}`
			: `${PREFIX}-seed-${last.worldSeed}`;
	} catch (e) {
		return null;
	}
}

/** All saves, most recent first. `data` is null when a save can't be read. */
export function listSaves() {
	const saves = [];
	for (let i = 0; i < localStorage.length; i++) {
		const key = localStorage.key(i);
		if (!key.startsWith(`${PREFIX}-`) || key === LEGACY_LAST_KEY) continue;
		saves.push({ key, data: readSave(key) });
	}
	// Older saves have no timestamp, so they sort last, led by the last one played
	const lastKey = legacyLastKey();
	const time = (s) => (s.data && s.data.savedAt) || 0;
	return saves.sort((a, b) =>
		time(b) - time(a) || (b.key === lastKey) - (a.key === lastKey) || a.key.localeCompare(b.key));
}

export function mostRecentSave() {
	return listSaves().find(s => s.data) || null;
}

/** `base`, or "base 2", "base 3"... if other saves already use it. */
export function uniqueSaveName(base, nameOf) {
	const taken = new Set(listSaves().filter(s => s.data).map(s => nameOf(s.data)));
	let name = base;
	for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
	return name;
}
