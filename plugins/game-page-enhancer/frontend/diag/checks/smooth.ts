import { getLibraryDocument } from '../../dom';
import { getCurrentAppid } from '../../pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen } from '../../pageSettingsStore';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, P, S, W } from '../types';
import { FROZEN, settingsWalk } from './walk';

/**
 * Is it quick, and does nothing blink? Opens the settings pages and the page menu's Artwork tab and looks at the frames: a page that freezes the window,
 * a tab marker that is not the size of its tab, artwork that is swapped for other artwork after it was shown.
 */

/**
 * What our `:has()` rules cost: a change they watch for (an element of a name that stands in their brackets comes or goes), with and without them. A loose one makes the
 * browser style the whole window again. The names of those that cost more than 4 ms per change. Break: `slowhas`.
 */
const WITH_PAGE = new Set(['gwl', 'gwe-epg']); // these come once, together with the page they shape: that change is wanted
function slowHas(doc: Document, at: Element): string[] {
	const el = doc.getElementById('gpe-styles') as HTMLStyleElement | null;
	const sheet = el?.sheet;
	if (!el || !sheet) return [];
	if (breaks.slowhas) sheet.insertRule('.gs:has(.gs-dd) * { outline-color: red; }', sheet.cssRules.length);
	const out: Array<[parent: any, at: number, css: string]> = [];
	const mine = (r: any): boolean => !!r.selectorText && /:has\(/.test(r.selectorText) && /\.(gs|gw|ep|ms)/.test(r.selectorText);
	const names = new Set<string>();
	const walk = (p: any, drop: boolean): void => {
		for (let i = p.cssRules.length - 1; i >= 0; i--) {
			const r = p.cssRules[i];
			if (mine(r)) {
				for (const m of r.selectorText.matchAll(/:has\(([^)]*)/g)) for (const c of m[1].matchAll(/\.([\w-]+)/g)) if (!WITH_PAGE.has(c[1])) names.add(c[1]);
				if (drop) out.push([p, i, r.cssText]), p.deleteRule(i);
			} else if (r.cssRules && !r.selectorText) walk(r, drop);
		}
	};
	const view = doc.defaultView!;
	const far = doc.querySelector('.gw-ni') ?? at;
	const cost = (name: string): number => {
		const t: number[] = [];
		const e = doc.createElement('i');
		e.className = name;
		e.style.display = 'none';
		for (let i = 0; i < 9; i++) {
			const from = performance.now();
			if (i % 2) e.remove();
			else at.appendChild(e);
			void view.getComputedStyle(at).color;
			void view.getComputedStyle(far).color;
			t.push(performance.now() - from);
		}
		e.remove();
		return t.sort((a, b) => a - b)[4];
	};
	walk(sheet, false);
	try {
		const withs = [...names].map((n) => [n, cost(n)] as const);
		walk(sheet, true);
		return withs.map(([n, ms]) => [n, ms - cost(n)] as const).filter(([, ms]) => ms > 4).map(([n, ms]) => `:has(.${n}) costs ${ms.toFixed(1)} ms per change`);
	} finally {
		for (const [p, i, css] of out.reverse()) p.insertRule(css, i); // each where it was; the same text written again would not bring them back
		if (breaks.slowhas) sheet.deleteRule(sheet.cssRules.length - 1);
	}
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
register({
	id: 'ui.smooth',
	group: 'settings window',
	title: 'Settings pages open without a freeze, the tab marker fits its tab, and artwork does not blink',
	limitMs: 150_000,
	run: async (c) => {
		const s = (globalThis as any).__gpeSettings;
		const doc = getLibraryDocument();
		const win = doc.defaultView;
		if (!s?.open || !win) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		if (doc.hidden) return S('Steam’s window is not visible, so it draws no frames');
		const bad: string[] = [];
		const frozen: string[] = [];
		let slowest = 0;
		let pages = 0;
		let menu = 'the page menu was not looked at (no game page is open)';
		const wasOpen = isPageSettingsOpen();
		try {
			s.open('art.art');
			await wait(900);
			const line = doc.querySelector('.gpe-sw .gw-lh .gs-ctl');
			if (line) bad.push(...slowHas(doc, line));
			else bad.push('the Artwork page has no line to measure on');
			s.close?.();
			await wait(300);

			const w = await settingsWalk(c);
			for (const [p, ms] of Object.entries(w.pauses)) {
				slowest = Math.max(slowest, ms);
				if (ms > FROZEN) frozen.push(`${p} freezes for ${ms} ms`);
			}
			pages = Object.keys(w.pauses).length;

			const fits = (strip: string, bar: string, to: HTMLElement | undefined) => async (where: string): Promise<void> => {
				if (!to) return void bad.push(`${where}: no tab to go to`);
				const b = doc.querySelector<HTMLElement>(`${strip} ${bar}`)!;
				const from = b.getBoundingClientRect().width;
				to.click();
				const want = to.getBoundingClientRect().width;
				const lo = Math.min(from, want) - 3;
				const hi = Math.max(from, want) + 3;
				for (let i = 0; i < 8; i++) {
					await wait(35);
					const w = b.getBoundingClientRect().width;
					if (w < lo || w > hi) return void bad.push(`${where}: the marker is ${Math.round(w)} px wide between tabs of ${Math.round(from)} and ${Math.round(want)}`);
				}
				await wait(250);
				const a = b.getBoundingClientRect();
				const t = to.getBoundingClientRect();
				if (Math.abs(a.left - t.left) > 1.5 || Math.abs(a.width - t.width) > 1.5) bad.push(`${where}: the marker ends at ${Math.round(a.left)}+${Math.round(a.width)}, its tab is at ${Math.round(t.left)}+${Math.round(t.width)}`);
			};
			s.open('layout.widgets');
			await wait(700);
			await fits('.gw-tabs', '.gw-bar', doc.querySelector<HTMLElement>('.gw-tabs button:not(.on)') ?? undefined)('settings tabs');
			s.close?.();
			await wait(300);

			if (getCurrentAppid() && doc.querySelector('[data-gpe-burger]')) {
				setPageSettingsOpen(true);
				await wait(700);
				const tab = (n: string) => Array.from(doc.querySelectorAll<HTMLElement>('.gm-tabs button')).find((b) => b.textContent?.trim() === n);
				tab('Artwork')?.click();
				await wait(1500); // the first time it may still have to ask
				await fits('.gm-tabs', '.gm-tb', tab('Game'))('page menu tabs');
				tab('Artwork')?.click();
				const shown = new Map<number, Set<string>>();
				for (let i = 0; i < 30; i++) {
					await wait(30);
					doc.querySelectorAll('.gm-art .gm-fr').forEach((f, n) => (shown.get(n) ?? shown.set(n, new Set()).get(n)!).add(f.querySelector('img')?.src ?? 'nothing'));
				}
				const swapped = [...shown].filter(([, v]) => v.size > 1);
				if (!shown.size) bad.push('the Artwork tab shows no pictures');
				if (swapped.length) bad.push(`${swapped.length} pictures on the Artwork tab are swapped after they were shown`);
				menu = 'the page menu’s artwork stays put';
			}
		} finally {
			s.close?.();
			setPageSettingsOpen(wasOpen);
		}
		const where = 'frontend/motion.tsx, frontend/pics.ts, frontend/artworkPanel.tsx, Docs/tools/settings-window/source-v6.css';
		const all = [...frozen, ...bad];
		const data = { longest_pause_ms: slowest, bad: all };
		if (bad.length || (frozen.length && (c.full || slowest > 1000))) return F(all.slice(0, 5).join('; '), where, data);
		if (frozen.length) return W(all.slice(0, 5).join('; '), 'a slower PC, a heavy skin or another plugin busy at that moment: compare with env.display, env.theme', data);
		return P(`${pages} pages, the longest pause ${slowest} ms; ${menu}`, data);
	},
});
