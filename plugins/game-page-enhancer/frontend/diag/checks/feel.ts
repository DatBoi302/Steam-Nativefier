import { getLibraryDocument } from '../../dom';
import { getCurrentAppid } from '../../pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen } from '../../pageSettingsStore';
import { register } from '../runner';
import { F, P } from '../types';
import { ALL_SPECS, lookers, settingsWalk } from './walk';

/**
 * Does every control answer? For each clickable thing on every settings page and page menu tab: a hover style, a pressed style, and a transition between
 * them. Read from the live style sheets, so a new button without them is found by itself. And what opens must also close with an animation.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const VISIBLE = /background|color|shadow|filter|opacity|translate|transform|scale|outline|decoration|border|stroke|fill/;
/** The control fills its row, and the row is what lights up. */
const ROWS = '.gwl-row, .gwj-row, .gw-lh, .gwm-m, .gm-rep';

const topSplit = (s: string) => {
	const out: string[] = [];
	let depth = 0;
	let from = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '(') depth++;
		else if (s[i] === ')') depth--;
		else if (s[i] === ',' && !depth) out.push(s.slice(from, (from = i + 1) - 1));
	}
	return [...out, s.slice(from)];
};

/** What each rule with `:hover` / `:active` reacts to: the selector up to the element that carries the state, without the state. */
function reacting(doc: Document, state: string): string[] {
	const out = new Set<string>();
	// `look: button` writes its hover as a rule within the rule (`&:hover`): the outer selector takes the place of the &
	const walk = (rules: CSSRuleList, outer = '') => {
		for (const r of Array.from(rules) as any[]) {
			if (!r.selectorText) {
				if (r.cssRules) walk(r.cssRules, outer);
				continue;
			}
			const full: string = outer ? r.selectorText.replace(/&/g, `:is(${outer})`) : r.selectorText;
			if (r.cssRules?.length) walk(r.cssRules, full);
			if (!r.selectorText.includes(state) || !VISIBLE.test(r.style.cssText)) continue;
			for (const sel of topSplit(full)) {
				const at = sel.replace(/:not\([^)]*\)/g, (m) => m.replace(/:/g, '~')).indexOf(state);
				if (at < 0) continue;
				let end = at + state.length;
				for (let d = 0; end < sel.length && (d || !/[\s>+~]/.test(sel[end])); end++) d += sel[end] === '(' ? 1 : sel[end] === ')' ? -1 : 0;
				const s = (sel.slice(0, at) + sel.slice(at + state.length, end)).replace(/::[\w-]+/g, '').trim();
				if (s.split('(').length !== s.split(')').length) continue; // cut inside a bracket (`:has(button:hover)`): it would swallow every selector after it
				try {
					if (s) doc.body.matches(s), out.add(s);
				} catch {
					/* a selector this browser cannot match by script */
				}
			}
		}
	};
	for (const sh of Array.from(doc.styleSheets)) {
		try {
			walk(sh.cssRules);
		} catch {
			/* a sheet of another origin */
		}
	}
	return [...out];
}

function lacking(root: Element | null, hover: string, press: string, where: string, found: Map<string, string>) {
	const win = root?.ownerDocument.defaultView;
	root?.querySelectorAll<HTMLButtonElement>('button, a, summary, [role=button]').forEach((e) => {
		if (e.disabled || e.getBoundingClientRect().width < 4 || e.closest('.gwv, .gwo-live')) return; // the big icon follows the pointer by script: `ui.icon`
		const row = e.closest(ROWS);
		const chosen = e.matches('.on, [aria-selected=true], [aria-checked=true]');
		const miss = [
			!chosen && !e.matches(hover) && !row?.matches(hover) && 'hover',
			!e.matches(press) && 'press',
			!row && !win!.getComputedStyle(e).transitionDuration.split(',').some((t) => parseFloat(t) > 0) && 'transition',
		].filter(Boolean);
		if (!miss.length) return;
		const name = e.className ? '.' + String(e.className).trim().split(/\s+/)[0] : `button in .${String(e.parentElement?.className).split(' ')[0]}`;
		if (!found.has(name)) found.set(name, `${name} (${where}): no ${miss.join(', ')}`);
	});
}

/** What the walk through the settings pages found; it starts empty with every walk. */
const found = new Map<string, string>();
let hover = '';
let press = '';
lookers.push({
	start: (doc) => (found.clear(), (hover = reacting(doc, ':hover').join(', ')), (press = reacting(doc, ':active').join(', '))),
	page: (doc, spec) => lacking(doc.querySelector('.gpe-sw'), hover, press, spec, found),
});

register({
	id: 'ui.feel',
	group: 'settings window',
	title: 'Every button in the settings and the page menu answers to hover and press, and menus close as smoothly as they open',
	limitMs: 150_000,
	run: async (c) => {
		const s = (globalThis as any).__gpeSettings;
		const doc = getLibraryDocument();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const jump: string[] = [];
		let menu = 'the page menu was not looked at (no game page is open)';
		const calm = !!doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const wasOpen = isPageSettingsOpen();
		try {
			await settingsWalk(c);
			s.open('lib.games');
			await wait(900);
			const sel = doc.querySelector<HTMLElement>('.gwy-more .gs-sel');
			sel?.click();
			await wait(250);
			if (!doc.querySelector('.gs-menu')) jump.push('the dropdown did not open');
			sel?.click();
			await wait(40);
			if (!calm && !doc.querySelector('.gs-menu.leaving')) jump.push('the dropdown vanished at once');
			await wait(350);
			if (doc.querySelector('.gs-menu')) jump.push('the dropdown stayed');
			const drop = doc.querySelector<HTMLElement>('.gwy-rules .gpe-drop');
			const box = doc.querySelector<HTMLElement>('.gwy-rules .gpe-collapse');
			const steps: number[] = [];
			drop?.click();
			for (let i = 0; i < 10; i++) steps.push(Math.round(box?.offsetHeight ?? 0)), await wait(40);
			const full = steps[steps.length - 1];
			if (!full) jump.push('the artwork rules did not open');
			else if (!calm && !steps.some((h) => h > 4 && h < full - 4)) jump.push('the artwork rules jumped open');
			drop?.click();
			s.close?.();
			await wait(300);
			if (getCurrentAppid() && doc.querySelector('[data-gpe-burger]')) {
				setPageSettingsOpen(true);
				menu = 'and the page menu';
				await wait(700);
				const h = reacting(doc, ':hover').join(', ');
				const a = reacting(doc, ':active').join(', ');
				for (const b of Array.from(doc.querySelectorAll<HTMLElement>('.gm-tabs button'))) {
					const body = doc.querySelector<HTMLElement>('.gm-body');
					const from = body?.offsetHeight ?? 0;
					b.click();
					let moved = false; // is the height being animated? (a slow first drawing leaves too few frames to measure the steps)
					for (let i = 0; i < 12; i++) await wait(40), (moved ||= !!body?.getAnimations().length);
					const to = body?.offsetHeight ?? 0;
					if (!calm && Math.abs(to - from) > 12 && !moved) jump.push(`the page menu jumped from ${from} to ${to} px`);
					lacking(doc.querySelector('.gm'), h, a, `page menu, ${b.textContent}`, found);
				}
			}
		} finally {
			s.close?.();
			setPageSettingsOpen(wasOpen);
		}
		const bad = [...jump, ...found.values()];
		return bad.length ? F(bad.slice(0, 5).join('; '), 'Docs/tools/settings-window/source-v6.css, frontend/pageMenuCss.ts, frontend/motion.tsx', { bad }) : P(`${ALL_SPECS.length} pages, ${menu}: every control answers; the dropdown and the fold move both ways`);
	},
});
