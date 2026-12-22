import { getLibraryDocument } from '../../dom';
import { getCurrentAppid } from '../../pageWatcher';
import { isPageSettingsOpen, setPageSettingsOpen } from '../../pageSettingsStore';
import { register } from '../runner';
import { F, P, S, W } from '../types';

/**
 * Is it quick, and does nothing blink? Opens the settings pages and the page menu's Artwork tab and looks at the frames: a page that freezes the window,
 * a tab marker that is not the size of its tab, artwork that is swapped for other artwork after it was shown.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAGES = 'layout.playbar layout.widgets links.mylinks lib.art lib.games lib.sty ach.ach stores.games stores.free stores.storage emu.egames emu.prof steam.launch notif.sounds data.bk about.about home.home'.split(' ');
/** ms without a frame. Fixed pages stay under 50; the freezes this was written for were 400 to 2400. */
const FROZEN = 200;

/** The longest time without a new frame in `ms` after `go`. */
async function longest(win: Window, go: () => void, ms: number): Promise<number> {
	let worst = 0;
	let last = win.performance.now();
	let on = true;
	const f = () => {
		const n = win.performance.now();
		worst = Math.max(worst, n - last);
		last = n;
		if (on) win.requestAnimationFrame(f);
	};
	win.requestAnimationFrame(f);
	go();
	await wait(ms);
	on = false;
	return Math.round(Math.max(worst, win.performance.now() - last));
}

register({
	id: 'ui.smooth',
	group: 'settings window',
	title: 'Settings pages open without a freeze, the tab marker fits its tab, and artwork does not blink',
	limitMs: 60_000,
	run: async (c) => {
		const s = (globalThis as any).__gpeSettings;
		const doc = getLibraryDocument();
		const win = doc.defaultView;
		if (!s?.open || !win) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		if (doc.hidden) return S('Steam’s window is not visible, so it draws no frames');
		const bad: string[] = [];
		const frozen: string[] = [];
		let slowest = 0;
		let menu = 'the page menu was not looked at (no game page is open)';
		const wasOpen = isPageSettingsOpen();
		try {
			// a :has() that matches loosely makes every change in the window restyle all of it
			const has: string[] = [];
			const walk = (rules: any): void => {
				for (const r of Array.from(rules ?? []) as any[]) {
					if (!r.selectorText) walk(r.cssRules);
					else if (/:has\(/.test(r.selectorText) && /\.(gs|gw|ep|ms)/.test(r.selectorText)) has.push(r.selectorText);
				}
			};
			walk((doc.getElementById('gpe-styles') as HTMLStyleElement | null)?.sheet?.cssRules);
			if (has.length) bad.push(`slow :has() rules: ${has.slice(0, 3).join(' ; ')}`);

			s.open('home.home');
			await wait(900);
			for (const p of PAGES) {
				let ms = await longest(win, () => s.open(p), 420);
				if (ms > FROZEN) {
					// once more, in case something else was busy
					s.open('home.home');
					await wait(500);
					ms = Math.min(ms, await longest(win, () => s.open(p), 700));
				}
				slowest = Math.max(slowest, ms);
				if (ms > FROZEN) frozen.push(`${p} freezes for ${ms} ms`);
			}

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
		return P(`${PAGES.length} pages, the longest pause ${slowest} ms; ${menu}`, data);
	},
});
