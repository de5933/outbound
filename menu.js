// Menu overlay: shows one panel at a time and handles back and keyboard navigation.
import { setMenuOpen } from './state.js';
import { onOverlayBack, touchUi } from './input.js';

const menuEl = document.getElementById('menu');
const statusEl = document.getElementById('menu-status');
const panels = [...menuEl.querySelectorAll('.menu-panel')];

if (touchUi) menuEl.querySelector('.splash-prompt').textContent = 'Tap to start';

let parents = []; // panels to go back to, most recent last
let current = null;
let statusTimer = null;
const onShow = {};

/** Run a callback each time a panel is shown, to refresh its contents. */
export function onPanelShow(name, fn) {
	onShow[name] = fn;
}

function display(name) {
	current = name;
	setMenuStatus('');
	if (onShow[name]) onShow[name]();
	for (const p of panels) p.classList.toggle('hidden', p.dataset.panel !== name);
	menuEl.classList.toggle('title-screen', (parents[0] || name) !== 'pause');
	menuEl.classList.remove('hidden');
	setMenuOpen(true);
	const first = focusable()[0];
	if (first) first.focus({ preventScroll: true }); // or How to Play would open at its Back button
}

/** Open the menu at a top-level panel ('splash', 'main' or 'pause'). */
export function openMenu(name) {
	parents = [];
	display(name);
}

/** Go from the current panel to a sub-panel. */
export function openPanel(name) {
	parents.push(current);
	display(name);
}

export function closeMenu() {
	parents = [];
	current = null;
	menuEl.classList.add('hidden');
	// Drop focus so Space (main drive) doesn't click a hidden button
	if (document.activeElement) document.activeElement.blur();
	setMenuOpen(false);
}

export function isMenuVisible() {
	return current !== null;
}

/** Back one level. From the pause menu this resumes; the main menu has nowhere to go back to. */
function menuBack() {
	if (parents.length) display(parents.pop());
	else if (current === 'pause') closeMenu();
}

const STATUS_COLORS = {
	ok: 'rgba(100,220,160,0.8)',
	warn: 'rgba(255,200,80,0.8)',
	error: 'rgba(255,100,100,0.9)',
};

export function setMenuStatus(text, kind = 'ok') {
	clearTimeout(statusTimer);
	statusEl.textContent = text;
	statusEl.style.color = STATUS_COLORS[kind];
	if (text) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 4000);
}

function focusable() {
	const panel = panels.find(p => p.dataset.panel === current);
	return [...panel.querySelectorAll('button, input, select')]
		.filter(el => !el.disabled && el.offsetParent !== null);
}

/** Move up or down. Each save counts as one row: its delete button is only reached sideways. */
function moveFocus(step) {
	const items = focusable().filter(el => !el.matches('.save-delete'));
	if (!items.length) return;
	const entry = document.activeElement.closest('.save-entry');
	const i = items.indexOf(entry ? entry.querySelector('.save-open') : document.activeElement);
	const next = i === -1 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length;
	items[next].focus();
}

/** Move left or right: change the selected option of a dropdown, or move between the controls in a row. */
function moveSideways(step) {
	const el = document.activeElement;
	if (el.tagName === 'SELECT') {
		const i = el.selectedIndex + step;
		if (i < 0 || i >= el.options.length) return;
		el.selectedIndex = i;
		el.dispatchEvent(new Event('change'));
		return;
	}
	const row = el.closest('.save-entry, .seed-row');
	if (!row) return;
	const items = focusable().filter(item => row.contains(item));
	const next = items[items.indexOf(el) + step];
	if (next) next.focus();
}

// WASD, as in the station and inventory menus. This includes the seed field, which only takes numbers.
const WASD = {
	KeyW: () => moveFocus(-1),
	KeyS: () => moveFocus(1),
	KeyA: () => moveSideways(-1),
	KeyD: () => moveSideways(1),
};

// Capture phase, so the menu sees keys before the game's input handler and can keep them from it
window.addEventListener('keydown', (e) => {
	if (!isMenuVisible()) return;
	e.stopPropagation();

	if (current === 'splash') {
		if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return;
		// Otherwise Enter would also click the main menu button that is about to get focus
		if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
		openMenu('main');
	} else if (e.key === 'Escape') {
		e.preventDefault();
		if (!e.repeat) menuBack();
	} else if (e.key === 'Enter' && e.repeat) {
		e.preventDefault();
	} else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.tagName !== 'SELECT') {
		e.preventDefault();
		moveFocus(e.key === 'ArrowDown' ? 1 : -1);
	} else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.target.matches('select, input')) {
		e.preventDefault();
		moveSideways(e.key === 'ArrowRight' ? 1 : -1);
	} else if (WASD[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey) {
		e.preventDefault();
		WASD[e.code]();
	}
}, true);

// The game cancels wheel events to zoom, which would stop the save list from scrolling
menuEl.addEventListener('wheel', (e) => e.stopPropagation());

onOverlayBack(menuEl, '.menu-panel', menuBack);
menuEl.addEventListener('click', (e) => {
	if (current === 'splash') {
		openMenu('main');
	} else if (e.target.closest('.back-btn')) {
		menuBack();
	} else {
		const link = e.target.closest('[data-open]');
		if (link) openPanel(link.dataset.open);
	}
});
