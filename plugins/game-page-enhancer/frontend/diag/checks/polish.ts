import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { anniversaryOf, peek } from '../../anniversary';
import { PaperBelt } from '../../belt';
import { Fan } from '../../coverFan';
import { getLibraryDocument } from '../../dom';
import { artOf, choose, exampleGame, gamesWithPictures, getPick, setPick } from '../../exampleGame';
import { followOverview } from '../../overviewArt';
import { drawnFact, drawOverview, facts, numbers, readLibrary, shuffled, type Library } from '../../libraryCards';
import { keepPicture, picLoad } from '../../pics';
import { sourcesOf } from '../../rowArt';
import { getBackdrop, influenceArt, overviewCard, overviewFolded, setBackdrop, setMovePace, setPageMove } from '../../prefs';
import { LIVE, STILL } from '../../brandIcons';
import { motion } from '../../brandMotion';
import { breaks } from '../breaks';
import { steamClass } from '../../steamSelectors';
import { register } from '../runner';
import { ACT_MS } from '../../navActs';
import { F, P, S, W } from '../types';

/** The Overview's banner with its random cards, the way out of a page, and the user's artwork in the settings window. */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const win = () => (globalThis as any).__gpeSettings;

/** Break: `statwide` (numbers as wide as their words), `foldgrow` (folding moves what is beside the box). */
register({
	id: 'ui.overview',
	group: 'settings window',
	title: 'The Overview’s box folds away without moving anything, is remembered, and shows something else on request',
	limitMs: 20_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const was = overviewFolded.get();
		overviewFolded.set(!was);
		const kept = localStorage.getItem('gpe-overview-folded') === String(!was);
		overviewFolded.set(was);
		if (!kept) return F('folding is not saved', 'frontend/prefs.ts overviewFolded');
		const party = peek.on;
		const one = <T extends HTMLElement>(sel: string) => d.querySelector<T>('.gwk-lib ' + sel);
		try {
			overviewFolded.trial = false;
			peek.on = false;
			s.open('home.home');
			await wait(1900); // the numbers are read a second time after 1.5 s
			if (!one('.gwk-top')) return S('this library has too little for a card');
			if (!one('.gwk-top')!.offsetWidth) return W('the window is too low for the box', 'extra.css .gwk-top');
			const wide = [...d.querySelectorAll<HTMLElement>('.gwk-lib .gwk-stat')].map((e) => Math.round(e.offsetWidth));
			if (Math.max(...wide) - Math.min(...wide) > 1) return F(`the numbers are ${wide.join(', ')} px wide: another draw would move them`, 'extra.css .gwk-stats');
			const spot = () => [one('')?.offsetHeight, one('.gwk-l')!.offsetWidth, d.querySelector<HTMLElement>('.gwk-lib')!.offsetHeight].join();
			const seen = new Set<string>();
			const nums = new Set<string>();
			for (let i = 0; i < 6; i++) {
				seen.add(one('.gwk-toph h3')!.textContent!);
				nums.add([...d.querySelectorAll('.gwk-lib .gwk-stat span')].map((e) => e.textContent).join());
				d.querySelectorAll<HTMLElement>('.gwk-ib')[0].click();
				await wait(60);
			}
			const rows = [...d.querySelectorAll<HTMLElement>('.gwk-lib .gwk-top li')].filter((e) => e.offsetHeight).map((e) => [e.offsetTop, e.offsetTop + e.offsetHeight]);
			if (rows.some((r, i) => i && r[0] - rows[i - 1][1] > 2)) return F('there are dead strips between the lines of the box', 'extra.css .gwk-top li');
			if (nums.size < 2) return F('asking for something else leaves the numbers as they are', 'libraryCards.ts drawnFact');
			if (!overviewCard.get() && facts(readLibrary(), 0.5).length > 1 && seen.size < 2) return F('asking for something else shows the same card', 'libraryCards.ts drawnFact');
			const before = spot();
			d.querySelectorAll<HTMLElement>('.gwk-ib')[1].click();
			await wait(650);
			const lib = d.querySelector('.gwk-lib')!;
			if (!lib.classList.contains('folded') || !overviewFolded.get()) return F('folding is not remembered', 'libraryStats.tsx fold');
			if (spot() !== before) return F(`folding moves the page: ${before} became ${spot()}`, 'extra.css .gwk-lib.folded');
			if (getComputedStyle(one('.gwk-top')!).visibility !== 'hidden') return F('the box is still there', 'extra.css .gwk-lib.folded');
			const img = one('.gwk-bg img');
			if (img && getComputedStyle(img).filter !== 'none') return F('the picture stays dark behind a box that is gone', 'extra.css .gwk-bg img');
			s.close();
			await wait(350);
			s.open('home.home');
			await wait(700);
			if (!d.querySelector('.gwk-lib.folded')) return F('opened again, the box is back', 'libraryStats.tsx');
			one('.gwk-tab')!.click();
			await wait(500);
			if (d.querySelector('.gwk-lib.folded')) return F('the handle does not bring the box back', 'libraryStats.tsx');
			return P(`${seen.size} cards in 6 draws, nothing moves`);
		} finally {
			overviewFolded.trial = undefined;
			peek.on = party;
			s.close?.();
		}
	},
});

register({
	id: 'ui.cards',
	group: 'settings window',
	title: 'The Overview counts right and never shows a card it has too little for',
	run: () => {
		const none: Library = { apps: [], games: 0, min: 0, installed: 0, never: 0, perfect: 0, ach: 0, almost: [], friends: [], by: {} as Library['by'] };
		if (facts(none, 0.3).length || numbers(none).length) return F('an empty library still shows something', 'libraryCards.ts');
		const now = Date.now() / 1000;
		const app = (id: number, more: object) => ({ id, name: `G${id}`, store: 'steam' as const, min: 0, two: 0, last: 0, installed: false, bytes: 0, bought: 0, released: 0, liked: 0, tags: [] as number[], ...more });
		const l: Library = { ...none, games: 4, apps: [app(1, { min: 900, last: now - 9e7 }), app(2, { min: 1200, last: now - 2e8 }), app(3, { min: 700, last: now - 1e8 }), app(4, { min: 60, last: now })] };
		const got = facts(l, 0.7);
		const dust = got.find((f) => f.id === 'dust');
		const bad: string[] = [];
		if (dust?.lines.map((x) => x.id).join() !== '2,3,1') bad.push(`dust is ${dust?.lines.map((x) => x.id).join()}`);
		const top = got.find((f) => f.id === 'played');
		if (top?.lines[0].id !== 2 || top.lines[0].w !== 1 || top.lines[top.lines.length - 1].w !== 0.05) bad.push('the bars of Most Played are wrong');
		if (got.some((f) => f.lines.length < 3)) bad.push('a card with fewer than three lines');
		if (shuffled([1, 2, 3, 4, 5, 6], 0.4).join() !== shuffled([1, 2, 3, 4, 5, 6], 0.4).join()) bad.push('the same draw comes out differently');
		const real = readLibrary();
		const first = drawnFact(real)?.id;
		if (drawnFact(real)?.id !== first) bad.push('the card changes by itself');
		drawOverview();
		if (facts(real, 0.5).length > 1 && drawnFact(real)?.id === first) bad.push('the next opening shows the same card');
		return bad.length ? F(bad.join('; '), 'frontend/libraryCards.ts') : P(`${facts(real, 0.5).length} cards and ${numbers(real).length} numbers for this library`);
	},
});

/**
 * A page move stopped at one moment after the other: are two pages ever half visible at the same place? Works on the animations' own clock, so a slow PC changes nothing.
 * `slide`: they stand edge to edge. `deal`: the first is gone before the next one shows.
 */
function overlaps(d: Document, move: string): string {
	const main = d.querySelector('.gpe-sw .gw-main');
	const all = d.getAnimations().filter((a) => main?.contains((a.effect as KeyframeEffect | null)?.target ?? null) && a.id === 'gpe-move');
	if (!all.length) return 'nothing moves';
	const of = (old: boolean): HTMLElement[] => [...new Set(all.map((a) => (a.effect as KeyframeEffect).target as HTMLElement).filter((e) => !!e.closest('.gpe-ghosts') === old))];
	const [was, now] = [of(true), of(false)];
	if (!was.length || !now.length) return `only the ${was.length ? 'old' : 'new'} page moves`;
	const seen = (l: HTMLElement[]): number => Math.max(...l.map((e) => Number(getComputedStyle(e).opacity)));
	all.forEach((a) => a.pause());
	try {
		for (let t = 10; t < 400; t += 15) {
			all.forEach((a) => (a.currentTime = t));
			if (move === 'deal' && seen(was) > 0.1 && seen(now) > 0.1) return `both pages show after ${t} ms`;
			if (move === 'slide') {
				const [a, b] = [was[0], now[0]].map((e) => {
					const r = e.getBoundingClientRect();
					const [top = 0, , low = 0] = (/inset\(([^)]*)\)/.exec(getComputedStyle(e).clipPath)?.[1] ?? '').split(' ').map((x) => parseFloat(x) || 0);
					return { left: r.left, right: r.right, top: r.top + top, bottom: r.bottom - low };
				});
				if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) return `the pages lie over each other after ${t} ms`;
			}
		}
		return '';
	} finally {
		all.forEach((a) => a.finish());
	}
}

/** Breaks: `tailhop`, `fadefull`, `latelayer`, `hostbox`, `rowpop`, `movebar`. */
register({
	id: 'ui.landing',
	group: 'settings window',
	title: 'A page that comes ends in whole pixels of the screen, at its own size and its own strength',
	limitMs: 25_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const v = d.defaultView!;
		if (v.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		const was = localStorage.getItem('gpe-page-move');
		const bad = new Set<string>();
		let parts = 0;
		try {
			// Backups: rows that fade in by themselves; Non-Steam Games from below: a box that scrolls
			for (const [move, from, to] of [['deal', 'home.home', 'menus'], ['deal', 'emu.prof', 'data'], ['deal', 'art', 'lib.games'], ['slide', 'home.home', 'menus']] as const) {
				setPageMove(move);
				s.open(from);
				await wait(900);
				s.open(to);
				const host = d.querySelector<HTMLElement>('.gpe-sw');
				if (host && breaks.hostbox) host.style.containerType = 'size';
				if (host && v.getComputedStyle(host).containerType !== 'normal') bad.add('the settings window is a CSS container: Steam crashes when its window changes size (css_to_plugin.py)');
				if (host && breaks.hostbox) host.style.containerType = '';
				let all: Animation[] = [];
				for (let i = 0; i < 40 && !all.length; i++) await wait(10), (all = d.querySelector('.gw-main')!.getAnimations({ subtree: true }).filter((a) => a.id === 'gpe-move'));
				if (!all.length) {
					bad.add(`${move}, ${to}: no page moved`);
					continue;
				}
				all.forEach((a) => a.pause());
				const mine = all.filter((a) => !((a.effect as KeyframeEffect).target as Element).closest('.gpe-ghosts'));
				parts += mine.length;
				// its boxes keep their scroll bars, or the lack of them, all the way
				const boxes = [...new Set(mine.map((a) => (a.effect as KeyframeEffect).target as HTMLElement))].filter((e) => /auto|scroll|hidden/.test(v.getComputedStyle(e).overflowY));
				const bars = () => boxes.map((e) => e.offsetWidth - e.clientWidth);
				const seen: number[][] = [];
				for (const t of [150, 300, 400, 500, 600]) {
					for (const a of mine) a.currentTime = Math.min(t, Number(a.effect!.getComputedTiming().endTime) - 1);
					seen.push(bars());
				}
				for (const back of [70, 45, 25, 12, 4, 1])
					for (const a of mine) {
						const t = a.effect!.getComputedTiming();
						if (Number(t.duration) < 300) continue;
						a.currentTime = Number(t.endTime) - back;
						const c = v.getComputedStyle((a.effect as KeyframeEffect).target as Element);
						const off = c.translate === 'none' ? [0] : c.translate.split(' ').map((x) => parseFloat(x) * v.devicePixelRatio);
						if (off.some((x) => Math.abs(x - Math.round(x)) > 0.02)) bad.add(`${move}: a part stands between two pixels ${back} ms before the end`);
						if (c.scale !== 'none' && c.scale !== '1') bad.add(`${move}: a part is not at its size ${back} ms before the end`);
					}
				for (const a of mine) a.currentTime = Number(a.effect!.getComputedTiming().endTime) - 0.01;
				const faint = [...new Set(mine.map((a) => (a.effect as KeyframeEffect).target as HTMLElement))].map((e) => [e, v.getComputedStyle(e).opacity, e.style.willChange] as const);
				all.forEach((a) => a.finish());
				await wait(60);
				const rest = bars();
				boxes.forEach((e, i) => seen.some((x) => x[i] !== rest[i]) && bad.add(`${move}, ${to}: ${e.className} shows a scroll bar on its way only`));
				if (faint.some(([e, , layer]) => e.style.willChange !== layer)) bad.add(`${move}: parts turn into layers as the page comes to rest and jump by a pixel`);
				for (const [e, o] of faint) if (Math.abs(Number(o) - Number(v.getComputedStyle(e).opacity)) > 0.02) bad.add(`${move}: ${e.className || e.tagName} changes its strength at the end`);
			}
			return bad.size ? F([...bad].slice(0, 5).join('; '), 'frontend/moves.ts steps, deal') : P(`${parts} moving parts looked at`, { scale: v.devicePixelRatio });
		} finally {
			was === null ? localStorage.removeItem('gpe-page-move') : localStorage.setItem('gpe-page-move', was);
			s.close?.();
		}
	},
});

/** Breaks: `seethrough`, `slidelong`, `ghostraw`. */
register({
	id: 'ui.moves',
	group: 'settings window',
	title: 'Each kind of page move shows one page at a time, everywhere a page changes, and leaves nothing behind',
	limitMs: 40_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		if (d.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		const keys = ['gpe-page-move', 'gpe-move-pace'];
		const was = keys.map((k) => localStorage.getItem(k));
		const bad: string[] = [];
		let markSeen = false;
		let n = 0;
		try {
			setMovePace('normal');
			const press = (sel: string) => () => d.querySelector<HTMLElement>(sel)?.click();
			const type = (v: string) => () => {
				const i = d.querySelector<HTMLInputElement>('.gw-find input')!;
				Object.getOwnPropertyDescriptor((d.defaultView as any).HTMLInputElement.prototype, 'value')!.set!.call(i, v);
				i.dispatchEvent(new (d.defaultView as any).Event('input', { bubbles: true }));
			};
			const ways: Array<[string, string, () => void]> = [
				['an area', 'home.home', () => s.open('about.about')],
				['a tab', 'data.bk', () => s.open('data.saves')],
				['a tab beside a picture', 'layout.game', () => s.open('layout.links')],
				['Games to Add Games', 'lib.games', () => s.open('lib.add')],
				['a topic of the profile', 'emu.prof', press('.gwe-tp')],
				['the search', 'home.home', type('save')],
				['out of the search', '', type('')],
			];
			for (const move of ['deal', 'slide', 'cube'] as const) {
				setPageMove(move);
				s.open('home.home');
				await wait(1000);
				s.open('stores.acc');
				await wait(1300);
				if (![...d.querySelectorAll<HTMLElement>('.gw-main *')].some((e) => e.style.willChange)) bad.push(`${move}: the page hops by a pixel when it comes to rest (moves.ts layers)`);
				if (move === 'deal') {
					// the copy that goes looks like the page that stood there: its chosen buttons have their mark
					s.open('layout.game');
					await wait(1000);
					const marks = (at: string): string => [...d.querySelectorAll<HTMLElement>(`${at} .gs-seg > i, ${at} .gs-seg > .gs-ind`)].map((e) => Math.round(e.offsetWidth)).join();
					const stood = marks('.gw-body:not(.gpe-ghosts)');
					s.open('about.about');
					await wait(0);
					for (let i = 0; i < 10 && !d.querySelector('.gw-main .gpe-ghosts'); i++) await wait(5);
					const goes = marks('.gw-body.gpe-ghosts');
					if (stood && goes && goes !== stood) bad.push('the page that goes loses the marks of its chosen buttons (glide.ts poseOf)');
					markSeen = !!stood && !!goes;
					await wait(900);
				}
				for (const [what, from, go] of ways) {
					if (from) s.open(from), await wait(1000);
					go();
					await wait(0);
					for (let i = 0; i < 10 && !d.querySelector('.gw-main .gpe-ghosts'); i++) await wait(5);
					const w = overlaps(d, move);
					if (w) bad.push(`${move}, ${what}: ${w}`);
					n++;
					await wait(250);
					if (d.querySelector('.gw-main .gpe-ghosts, .gw-main [data-gpe-moving]')) bad.push(`${move}, ${what}: something stays behind`);
				}
			}
			return bad.length ? F(bad.slice(0, 5).join('; '), 'frontend/moves.ts, frontend/glide.ts') : P(`${n} moves of 3 kinds`, { marks_compared: markSeen });
		} finally {
			keys.forEach((k, i) => (was[i] === null ? localStorage.removeItem(k) : localStorage.setItem(k, was[i]!)));
			s.close?.();
		}
	},
});

/** The mouse going down the rows of the Game Page: each lights its place in the picture. Break: `slowframe`. */
register({
	id: 'ui.hover',
	group: 'settings window',
	title: 'Pointing at one setting after the other does not make the window stutter',
	limitMs: 20_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const v = d.defaultView!;
		const frame = (): Promise<number> => new Promise((r) => v.requestAnimationFrame(r));
		try {
			s.open('layout.game');
			await wait(1200);
			const rows = [...d.querySelectorAll<HTMLElement>('.gw-pvl [data-r]')].filter((e) => e.getClientRects().length);
			if (rows.length < 10) return F(`only ${rows.length} rows`, 'frontend/settingsSchema.tsx');
			const took: Array<[number, string]> = [];
			let lit = 0;
			// what made it slow with a real mouse; a mouse made up here does not hover, so the time alone does not show it
			let styled = 0;
			const mo = new (v as any).MutationObserver((l: MutationRecord[]): void => void (styled += l.filter((m) => (m.target as Element).matches('.gwv-foc')).length));
			mo.observe(d.querySelector('.gw-pva')!, { attributes: true, attributeFilter: ['style', 'class'], subtree: true });
			for (const r of rows) {
				const t = await frame();
				r.dispatchEvent(new (v as any).MouseEvent('mouseover', { bubbles: true }));
				await frame();
				took.push([(await frame()) - t, r.dataset.r!]);
				if (d.querySelector('.gwv-foc[data-on]')) lit++;
			}
			mo.disconnect();
			took.sort((a, b) => a[0] - b[0]);
			const mid = Math.round(took[took.length >> 1][0]);
			// one slow frame can be anything the PC does; a tenth of the rows cannot
			const [slow, which] = took[Math.floor(took.length * 0.9)];
			if (!lit) return F('no row lights anything', 'frontend/pictures.tsx LitPane');
			const text = `${rows.length} rows, ${mid} ms in the middle, ${Math.round(slow)} ms for the slow ones (${which})`;
			if (styled) return F(`the frame was moved with ${styled} inline styles or classes`, 'frontend/pictures.tsx LitPane place: animations only');
			return slow > 90 ? F(text, 'frontend/pictures.tsx LitPane place: inline styles or forced layouts') : P(text);
		} finally {
			s.close?.();
		}
	},
});

/** As fast as a hand can click, and faster, on a PC that is busy. Break: `twoghosts`. */
register({
	id: 'ui.fast',
	group: 'settings window',
	title: 'Changing settings pages fast leaves no page lying under the next one',
	limitMs: 20_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		if (d.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		const pages = ['home.home', 'layout.game', 'layout.links', 'opts.opts', 'lib.games', 'lib.add', 'emu.prof', 'data.bk', 'data.saves', 'about.about'];
		const busy = (ms: number): void => {
			for (const t = performance.now(); performance.now() - t < ms; );
		};
		const bad: string[] = [];
		let most = 0;
		try {
			s.open('home.home');
			await wait(900);
			for (const [gap, load] of [[0, 0], [120, 0], [40, 45]]) {
				for (const p of pages) {
					s.open(p);
					if (load) busy(load);
					await wait(gap);
					most = Math.max(most, d.querySelectorAll('.gw-main .gpe-ghosts').length);
				}
				await wait(1300);
				const stay = d.querySelectorAll('.gw-main .gpe-ghosts').length;
				if (stay) bad.push(`${stay} pages stay behind when changed every ${gap} ms`);
				d.querySelectorAll('.gw-main .gpe-ghosts').forEach((e) => e.remove());
			}
			if (most > 1) bad.push(`${most} old pages at once`);
			return bad.length ? F(bad.join('; '), 'frontend/glide.ts leave, ghost; frontend/moves.ts plan') : P(`${pages.length * 3} changes, never more than one page on its way out`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `noexit`. */
register({
	id: 'ui.leave',
	group: 'settings window',
	title: 'A settings page that is left fades out, and nothing of it stays behind',
	limitMs: 20_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		if (d.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		const bad: string[] = [];
		try {
			s.open('home.home');
			await wait(900);
			for (const [to, where] of [['about.about', 'an area'], ['data.bk', 'an area above'], ['data.saves', 'a tab'], ['layout.game', 'a page with a picture'], ['layout.links', 'a tab beside a picture']]) {
				s.open(to);
				await wait(0);
				for (let i = 0; i < 8 && !d.querySelector('.gw-main > .gpe-ghosts'); i++) await wait(8);
				if (!d.querySelector('.gw-main > .gpe-ghosts')) bad.push(`${where} (${to}) is gone at once`);
				await wait(700);
				if (d.querySelector('.gw-main > .gpe-ghosts')) bad.push(`the page before ${to} is still there`);
				if (d.querySelectorAll('.gw-body').length !== 1) bad.push(`${d.querySelectorAll('.gw-body').length} pages after ${to}`);
			}
			return bad.length ? F(bad.join('; '), 'frontend/glide.ts Leaves') : P('5 moves');
		} finally {
			s.close?.();
		}
	},
});

/** Breaks: `topart`, `whoami`, `rowart`, `blackart`, `picpop`. */
register({
	id: 'ui.myart',
	group: 'settings window',
	title: 'The settings show the user’s artwork: in the top bar, in the line that is pointed at, and never a black box',
	limitMs: 25_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		const bad: string[] = [];
		try {
			s.open('data.saves');
			for (let i = 0; i < 40 && !d.querySelector('.gwk-g'); i++) await wait(100);
			await wait(500);
			const bar = d.querySelector<HTMLElement>('.gw-wash > div');
			if (exampleGame() && !bar) bad.push('no artwork behind the top bar and the sidebar');
			if (bar && getComputedStyle(bar).pointerEvents !== 'none') bad.push('the artwork behind the top bar takes the clicks');
			const f = (globalThis as any).friendStore?.m_FriendsUIFriendStore;
			if ((f?.self ?? f?.m_self)?.display_name && !d.querySelector('.gw-me > b')?.textContent) bad.push('nobody at the foot of the sidebar');
			const views = d.querySelectorAll<HTMLElement>('.gwk-bar .gs-seg button');
			views[views.length - 1]?.click();
			await wait(300);
			const PE = (d.defaultView as any).PointerEvent;
			let tried = 0;
			let shown = false;
			for (const row of [...d.querySelectorAll<HTMLElement>('.gwk-g[data-art]')].slice(0, 6)) {
				if (!sourcesOf(row.dataset.art!).length) continue;
				tried++;
				const high = row.offsetHeight;
				row.dispatchEvent(new PE('pointerover', { bubbles: true }));
				for (let i = 0; i < 25 && !row.querySelector('.gw-rart.on'); i++) await wait(60);
				if (row.offsetHeight !== high) bad.push('the artwork makes the line higher');
				shown = !!row.querySelector('.gw-rart.on');
				if (!shown) continue;
				d.querySelector('.gwk-bar')!.dispatchEvent(new PE('pointerover', { bubbles: true }));
				row.dispatchEvent(new PE('pointerout', { bubbles: true, relatedTarget: d.querySelector('.gwk-bar') }));
				await wait(500);
				if (row.querySelector('.gw-rart')) bad.push('the artwork stays in a line that is left');
				break;
			}
			if (tried && !shown) bad.push(`none of ${tried} lines shows artwork when it is pointed at`);
			s.open('lib.add');
			for (let i = 0; i < 40 && !d.querySelector('[data-gpe-add="ready"] .gwj-row'); i++) await wait(100);
			await wait(300);
			const none = [...d.querySelectorAll<HTMLElement>('.gwy-none')];
			const black = none.find((e) => getComputedStyle(e).backgroundImage === 'none' || !e.querySelector('svg'));
			if (black) bad.push('a game without artwork gets an empty box');
			// a picture seen for the first time is held back until it is whole, then fades in; one that was seen before is just there
			const pic = d.querySelector<HTMLImageElement>('.gpe-sw .gw-wash img, .gpe-sw .gw-brand img')?.src;
			if (pic && !d.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				const fades = async (url: string): Promise<{ held: boolean; end: boolean }> => {
					const how = picLoad(url);
					const i = d.createElement('img');
					i.decoding = how.decoding;
					i.style.cssText = 'position:absolute;width:1px;height:1px';
					const got = new Promise<void>((r) => ((i.onload = i.onerror = () => r()), setTimeout(r, 2000)));
					i.src = url;
					d.querySelector('.gpe-sw .gw-body')!.appendChild(i);
					if ('ref' in how) how.ref(i);
					const held = i.getAnimations().length > 0;
					await got;
					await wait(450);
					const end = getComputedStyle(i).opacity === '1';
					i.remove();
					return { held, end };
				};
				const first = await fades(`${pic}${pic.includes('?') ? '&' : '?'}first=${Date.now()}`);
				if (!first.held) bad.push('a picture that comes late pops in');
				if (!first.end) bad.push('a picture that has loaded stays unseen');
				keepPicture(pic, d, 1);
				if ((await fades(pic)).held) bad.push('a picture that was seen before blinks');
			}
			return bad.length ? F(bad.join('; '), 'frontend/windowArt.tsx, rowArt.ts, yourGames.tsx NoArt') : P(`${tried ? 'a line shows its game' : 'no line with artwork'}, ${none.length} stand-ins`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: `roundwin` (our window and the picked page have corners of their own). */
register({
	id: 'ui.corners',
	group: 'settings window',
	title: 'The settings window and the picked page are as round as Steam’s own',
	limitMs: 12_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const v = d.defaultView!;
		const box = d.createElement('div');
		box.className = 'ModalDialogPopup';
		box.style.cssText = 'position:fixed;left:-3000px;top:0;visibility:hidden';
		const c = (n: string) => steamClass('pages', n);
		box.innerHTML = `<div class="ModalPosition"><div class="ModalPosition_Content"><div class="DialogContent _DialogLayout"><div class="DialogContent_InnerWidth"></div></div></div></div><div class="${c('PagedSettingsDialog')}"><div class="${c('PagedSettingsDialog_PageListColumn')}"><div class="${c('PagedSettingsDialog_PageList')}"><div data-on class="${c('PagedSettingsDialog_PageListItem')} ${c('Active')}">x</div></div></div></div>`;
		d.body.appendChild(box);
		const r = (e: Element) => v.getComputedStyle(e).borderTopLeftRadius;
		const steam = Math.min(20, Math.max(...[box, ...box.querySelectorAll('.ModalPosition, .ModalPosition_Content, .DialogContent, .DialogContent_InnerWidth')].map((e) => parseFloat(r(e)) || 0)));
		const page = r(box.querySelector('[data-on]')!);
		box.remove();
		(globalThis as any).__gpeTheme.apply(d); // read again, as after a change of theme
		try {
			s.open('home.home');
			await wait(600);
			const mine = parseFloat(r(d.querySelector('.gs.gw')!));
			if (Math.abs(mine - steam) > 0.5) return F(`our window has ${mine}px, Steam's ${steam}px`, 'frontend/steamLook.ts readWindow');
			const ind = r(d.querySelector('.gw-ind')!);
			if (ind !== page) return F(`the picked page has ${ind}, Steam's ${page}`, 'frontend/steamLook.ts readPage');
			return P(`window ${steam}px, picked page ${page}`);
		} finally {
			s.close?.();
		}
	},
});

/** Breaks: `fangap` (a missing cover leaves a gap that closes), `pvtwice` (the live preview is drawn twice while a tab changes). */
register({
	id: 'ui.still',
	group: 'settings window',
	title: 'Covers stay in place when one is missing, and the live preview does not light up between two tabs',
	limitMs: 15_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const host = d.createElement('div');
		host.className = 'gpe-sw';
		host.style.cssText = 'position:fixed;left:0;top:-900px;width:600px';
		d.body.appendChild(host);
		const root = createRoot(host);
		try {
			const px = (n: number) => `data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3" id="a${n}"/>`;
			root.render(createElement('div', { className: 'gwc-art' }, createElement(Fan, { srcs: [px(1), px(2), 'https://steamloopback.host/customimages/1p.png?none', px(3), px(4), px(5), px(6)] })));
			await wait(900);
			const n = [...host.querySelectorAll('img')].filter((i) => getComputedStyle(i).display !== 'none').length;
			if (n !== 5) return F(`one of 5 covers is missing and ${n} are left: the others close up`, 'frontend/coverFan.tsx Fan');
			s.open('layout.game');
			await wait(900);
			s.open('layout.links');
			let twice = '';
			for (let i = 0; i < 12 && !twice; i++) {
				await new Promise((r) => d.defaultView!.requestAnimationFrame(r));
				const copy = d.querySelector('.gpe-ghosts .gw-pva');
				if (copy && getComputedStyle(copy).visibility !== 'hidden') twice = 'the picture is drawn twice while the tab changes';
			}
			return twice ? F(twice, 'frontend/glide.ts Leaves') : P('5 covers stay 5, one picture at a time');
		} finally {
			root.unmount();
			host.remove();
			s.close?.();
		}
	},
});

/** Breaks: `coverflat` (a lifted cover has no room), `drivebare` (drives without their games). */
register({
	id: 'ui.lift',
	group: 'settings window',
	title: 'Covers in Games and Add Games have the room to rise, the same in both, and a drive shows its largest games',
	limitMs: 25_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const bad: string[] = [];
		const room: string[] = [];
		const flat = d.createElement('style');
		if (breaks.coverflat) d.head.appendChild(flat).textContent = '.gpe-sw .gwy-cov > * { padding-top: 0 !important; margin-top: 0 !important; }';
		try {
			for (const [spec, tile] of [['lib.games', '.gwy-cov:not(.list) > button'], ['lib.add', '.gwy-cov.tiles > .gwj-row']] as const) {
				s.open(spec);
				let e: HTMLElement | null = null;
				for (let i = 0; i < 50 && !(e = d.querySelector<HTMLElement>('.gpe-sw ' + tile)); i++) await wait(100);
				if (!e) continue; // shown as a list, or no games
				await wait(400);
				const a = e.getBoundingClientRect();
				const c = e.querySelector('.gwy-img')!.getBoundingClientRect();
				const has = [c.top - a.top, c.left - a.left, a.right - c.right].map(Math.round);
				if (Math.min(...has) < 4) bad.push(`${spec}: a cover has ${has.join(', ')} px above, left and right of it and is cut off when it rises`);
				room.push(has.join());
			}
			if (new Set(room).size > 1) bad.push(`the two pages differ: ${room.join(' and ')}`);
			s.open('inst.inst');
			let art = 0;
			for (let i = 0; i < 50 && !art; i++) await wait(100), (art = d.querySelectorAll('.gwx-art img').length);
			const drives = d.querySelectorAll('.gwx-drives > button').length;
			if (drives && !art) bad.push('no drive shows its games');
			return bad.length ? F(bad.join('; '), 'source-v6.css .gwy-cov, extra.css .gwj-row, installsPage.tsx DriveArt') : P(`${room.length} pages with covers, ${art} pictures on ${drives} drives`);
		} finally {
			flat.remove();
			s.close?.();
		}
	},
});

/** Break: `paperrow` (a straight line, nothing thrown). */
register({
	id: 'ui.party',
	group: 'settings window',
	title: 'The Steam anniversary comes on its day only, and the papers of Run Diagnostics are a mess',
	limitMs: 12_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const bad: string[] = [];
		const l: Library = { ...readLibrary(), apps: [{ id: 1, name: 'x', store: 'steam', min: 5, two: 0, last: 0, installed: false, bytes: 0, bought: new Date(2016, 1, 29, 15).getTime() / 1000, released: 0, liked: 0, tags: [] }] };
		const on = (y: number, m: number, day: number) => anniversaryOf(l, new Date(y, m - 1, day, 9), false)?.years ?? 0;
		const got = [on(2026, 2, 28), on(2026, 3, 1), on(2026, 3, 2), on(2028, 2, 29), on(2016, 2, 29)].join();
		if (got !== '0,10,0,12,0') bad.push(`the anniversary of 29 February 2016 answers ${got} instead of 0,10,0,12,0`);
		const was = peek.on;
		const host = d.createElement('div');
		host.className = 'gpe-dg';
		host.style.cssText = 'position:fixed;left:0;top:-900px;width:560px';
		d.body.appendChild(host);
		const root = createRoot(host);
		try {
			peek.on = true;
			overviewFolded.trial = false;
			s.open('home.home');
			await wait(1200);
			const box = d.querySelector<HTMLElement>('.gwk-lib .gwa');
			if (readLibrary().apps.some((a) => a.bought)) {
				if (!box) bad.push('the preview shows no anniversary');
				else if (box.offsetHeight && box.scrollHeight > box.clientHeight + 1) bad.push('the anniversary does not fit into its box');
			}
			root.render(createElement(PaperBelt));
			await wait(300);
			const mid = [...host.querySelectorAll<HTMLElement>('.gpe-belt-run > span')].slice(0, 18).map((e) => Math.round(parseFloat(getComputedStyle(e).translate.split(' ')[1] ?? '0')));
			const far = [...host.querySelectorAll<HTMLElement>('.gpe-paper')].map((e) => parseFloat(e.style.getPropertyValue('--far')));
			if (new Set(mid).size < 5) bad.push('the papers walk in a straight line');
			if (!far.some((x) => x > 90) || !far.some((x) => x < 40)) bad.push('no papers are thrown, or all of them equally far');
			return bad.length ? F(bad.join('; '), 'frontend/anniversary.tsx, belt.tsx PaperBelt') : P(`${far.length} papers thrown, ${mid.length} in line`);
		} finally {
			root.unmount();
			host.remove();
			peek.on = was;
			overviewFolded.trial = undefined;
			s.close?.();
		}
	},
});

/** Break: `leadoff` (the artwork ignores the box). */
register({
	id: 'ui.influence',
	group: 'settings window',
	title: 'Influence Artwork: the window wears the game of the Overview\u2019s box, also over a custom one, and gives that back when switched off',
	limitMs: 20_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const l = readLibrary();
		const top = facts(l, 0.5).find((f) => f.id === 'played')?.lines.map((x) => x.id) ?? [];
		const other = [...((globalThis as any).appStore?.allApps ?? [])].find((a: any) => a.app_type === 1073741824 && a.custom_images_found && !top.includes(a.appid >>> 0));
		if (!top.length || !other) return S('this library has no played games, or no artwork of its own');
		const was = { on: influenceArt.get(), card: overviewCard.get(), pick: getPick(), recent: localStorage.getItem('gpe-example-recent') };
		const worn = (sel: string) => d.querySelector<HTMLImageElement>(`.gpe-sw ${sel}`)?.src ?? '';
		const wears = (id: number, sel: string) => [id, artOf(id).real].some((n) => n && worn(sel).includes(`/${n}`));
		const both = ['.gwo-now > img', '.gw-wash img'];
		try {
			overviewCard.set('played');
			influenceArt.set(true);
			setPick(other.appid >>> 0);
			s.open('about.about');
			await wait(1800);
			const no = both.find((sel) => !top.some((id) => wears(id, sel)));
			if (no) return F(`${no} does not show a game of Most Played`, 'overviewArt.ts, exampleGame.ts setLead');
			if (!d.querySelector('.gwo-by.led')) return F('picking a game looks as if it did something', 'aboutPage.tsx led');
			const first = worn(both[0]);
			d.querySelector<HTMLElement>('.gwo-bar > .gs-btn')!.click();
			await wait(1500);
			if (worn(both[0]) === first) return F('the die leaves the artwork as it is', 'overviewArt.ts next');
			d.querySelector<HTMLElement>('.gwo-bar .gs-sw')!.click();
			await wait(1200);
			if (exampleGame() && !both.every((sel) => wears(exampleGame(), sel))) return F('switched off, the picked game does not come back', 'exampleGame.ts setLead');
			return P('the banner of About and the backdrop follow, the die goes on to the next game, off gives the pick back');
		} finally {
			influenceArt.set(was.on);
			overviewCard.set(was.card);
			setPick(was.pick);
			await choose();
			if (was.recent === null) localStorage.removeItem('gpe-example-recent');
			else localStorage.setItem('gpe-example-recent', was.recent);
			followOverview();
			s.close?.();
		}
	},
});

/** Breaks: `sameart` (one game everywhere, the library in Steam's order), `wideskip` (the page header in the place of the wide picture). */
register({
	id: 'ui.cast',
	group: 'settings window',
	title: 'The previews of the settings show different games, and others the next time the window opens',
	limitMs: 30_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		if (gamesWithPictures().length < 40) return S('fewer than 40 games with pictures');
		const bad: string[] = [];
		const id = (u: string): string => /customimages\/(\d+)/.exec(u)?.[1] ?? '';
		const back = (sel: string): string => id(getComputedStyle(d.querySelector(sel) ?? d.body).backgroundImage);
		const imgs = (sel: string): string[] => [...d.querySelectorAll<HTMLImageElement>(sel)].map((i) => i.src);
		const look = async (): Promise<{ list: string; fan: string }> => {
			s.open('launch.launch');
			await wait(1800);
			const launch = back('.gpe-sw .gwv-gw');
			const list = imgs('.gpe-sw .gwv-lbx ul img').map(id).join();
			s.open('notif.notif');
			await wait(900);
			const three = [launch, back('.gpe-sw .gwv-mon.big > div'), back('.gpe-sw .gwv-sdp')];
			if (three.some((x) => !x)) bad.push(`a preview without a game (${three.join(', ')})`);
			else if (new Set(three).size < 3) bad.push(`the same game in several previews (${three.join(', ')})`);
			s.open('layout.game');
			await wait(1500);
			const bits = [...d.querySelectorAll<HTMLElement>('.gpe-sw .gwv-page :is(.gwv-shs, .gwv-post) > i')].map((i) => i.querySelector('img')?.src ?? i.style.backgroundImage + i.style.backgroundSize + i.style.backgroundPosition);
			if (new Set(bits).size < bits.length) bad.push(`${bits.length - new Set(bits).size} of ${bits.length} small pictures of the sample page twice`);
			s.open('art.art');
			await wait(900);
			const wide = imgs('.gpe-sw .gwo-m .ov-shot.wide img')[0] ?? '';
			if (/_hero/.test(wide)) bad.push('the page header stands where the wide picture belongs');
			s.open('stores.acc');
			await wait(900);
			const fan = imgs('.gpe-sw .gwc-art img').map(id).join();
			s.close?.();
			await wait(600);
			return { list, fan };
		};
		try {
			const a = await look();
			const b = await look();
			if (a.list === b.list) bad.push('Game Options lists the same games again');
			if (a.fan === b.fan) bad.push('Stores shows the same covers again');
			return bad.length ? F([...new Set(bad)].join('; '), 'frontend/exampleGame.ts: openCast, useGuest, deck; pics.ts: startAt') : P('three games in three previews, others at the second opening');
		} finally {
			s.close?.();
		}
	},
});

/** Break: `iconstill` (the icons stand still). */
register({
	id: 'ui.acts',
	group: 'settings window',
	title: 'Each icon of the sidebar plays its act when its page opens, and is the plain icon again afterwards',
	limitMs: 40_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		if (d.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches) return S('Windows is set to show no animations');
		const bad: string[] = [];
		const items = () => [...d.querySelectorAll<HTMLElement>('.gpe-sw .gw-ni')];
		try {
			s.open('home.home');
			await wait(3000);
			const all = items().map((b) => b.dataset.a!);
			for (const a of [...all.slice(1), all[0]]) {
				const b = d.querySelector<HTMLElement>(`.gpe-sw .gw-ni[data-a="${a}"]`)!;
				b.click();
				await wait(250);
				if (!b.querySelector('svg')!.getAnimations({ subtree: true }).some((x) => (x as CSSAnimation).animationName?.startsWith('gwi-'))) bad.push(`${a} stands still`);
			}
			await wait(ACT_MS + 300);
			// the page that is open: a click plays it again, another one meanwhile does not start it over
			const b0 = d.querySelector<HTMLElement>(`.gpe-sw .gw-ni[data-a="${all[0]}"]`)!;
			const at = (): number => Math.max(-1, ...b0.querySelector('svg')!.getAnimations({ subtree: true }).filter((x) => (x as CSSAnimation).animationName).map((x) => Number(x.currentTime) || 0));
			b0.click();
			await wait(500);
			const one = at();
			b0.click();
			await wait(200);
			if (one < 0) bad.push('a second click does not play it again');
			else if (at() < one) bad.push('a click in the middle starts it over');
			await wait(ACT_MS);
			for (const b of items()) {
				if (b.classList.contains('act')) bad.push(`${b.dataset.a} never ends`);
				if ([...b.querySelectorAll('.x')].some((x) => getComputedStyle(x).opacity !== '0')) bad.push(`${b.dataset.a} keeps a stroke of its act`);
			}
			return bad.length ? F(bad.join('; '), 'extra.css .gw-ni.act, navActs.ts, settingsWindow.tsx NavItem') : P(`${all.length} icons`);
		} finally {
			s.close?.();
		}
	},
});

/** Break: none needed, it switches the thing itself. */
register({
	id: 'ui.backdrop',
	group: 'settings window',
	title: 'The blurred artwork behind the sidebar can be switched off and on',
	limitMs: 12_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const was = localStorage.getItem('gpe-backdrop');
		const there = (): boolean => !!d.querySelector('.gpe-sw .gw-wash img');
		try {
			setBackdrop(true);
			s.open('about.about');
			await wait(1500);
			if (!there()) return exampleGame() ? F('switched on, there is no artwork', 'windowArt.tsx Backdrop') : S('no game with all its pictures');
			setBackdrop(false);
			await wait(900);
			if (there() || getBackdrop()) return F('switched off, the artwork stays', 'windowArt.tsx Backdrop');
			setBackdrop(true);
			await wait(700);
			return there() ? P('gone and back') : F('switched on again, it does not come back', 'windowArt.tsx Backdrop');
		} finally {
			if (was === null) localStorage.removeItem('gpe-backdrop');
			else localStorage.setItem('gpe-backdrop', was);
			s.close?.();
		}
	},
});

/** Break: `barenone` (words only). */
register({
	id: 'ui.nothing',
	group: 'settings window',
	title: 'A list with nothing in it has its drawing, and nothing of it is cut off',
	limitMs: 15_000,
	run: async () => {
		const s = win();
		const d = getLibraryDocument();
		const bad: string[] = [];
		let seen = '';
		try {
			for (const [page, field] of [['lib.games', '.gwy-q'], ['data.saves', '.gwk-bar input'], ['home.home', '[aria-label="Search all settings"]']] as const) {
				s.open(page);
				await wait(900);
				const q = d.querySelector<HTMLInputElement>(`.gpe-sw ${field}`);
				if (!q) {
					bad.push(`${page}: no search field`);
					continue;
				}
				Object.getOwnPropertyDescriptor(d.defaultView!.HTMLInputElement.prototype, 'value')!.set!.call(q, 'zzqqxxjj');
				q.dispatchEvent(new (d.defaultView as any).Event('input', { bubbles: true }));
				await wait(500);
				const svg = d.querySelector<SVGElement>('.gpe-sw .gwz > svg');
				if (svg && svg.className.baseVal === seen) bad.push(`${page}: the same drawing twice in a row`);
				seen = svg?.className.baseVal ?? '';
				const r = svg?.getBoundingClientRect();
				const body = d.querySelector('.gpe-sw .gw-body')!.getBoundingClientRect();
				if (!r || r.height < 60) bad.push(`${page}: no drawing`);
				else if (r.bottom > body.bottom || r.right > body.right) bad.push(`${page}: the drawing is cut off`);
				else {
					const z = svg!.parentElement!;
					const room = (z.closest('.gwy-empty')?.parentElement ?? z.parentElement!).getBoundingClientRect();
					const said = z.querySelector('p')!.getBoundingClientRect();
					const x = (r.left + r.right) / 2 - (room.left + room.right) / 2;
					const y = (r.top + said.bottom) / 2 - (room.top + room.bottom) / 2;
					if (Math.abs(x) > 6 || Math.abs(y) > 6) bad.push(`${page}: ${Math.round(x)} x ${Math.round(y)} px from the middle`);
					else if (room.height > 400 && r.height < room.height * 0.35) bad.push(`${page}: the drawing is only ${Math.round(r.height)} px high in ${Math.round(room.height)}`);
				}
				Object.getOwnPropertyDescriptor(d.defaultView!.HTMLInputElement.prototype, 'value')!.set!.call(q, '');
				q.dispatchEvent(new (d.defaultView as any).Event('input', { bubbles: true }));
				await wait(100);
			}
			return bad.length ? F(bad.join('; '), 'frontend/nothing.tsx, extra.css .gwz') : P('three searches without a match');
		} finally {
			s.close?.();
		}
	},
});

/** Break: `iconstuck` (the icon in About never plays its intro). */
register({
	id: 'ui.icon',
	group: 'settings window',
	title: 'Our icon: a picture in every place, About plays its intro, and clicks lift it, take the letters apart and put it back',
	limitMs: 25_000,
	run: async () => {
		const s = win();
		if (!s?.open) return F('the settings window is not available', 'frontend/settingsWindow.tsx');
		const d = getLibraryDocument();
		for (const place of ['about', 'modules', 'settings', 'other']) {
			const im = d.createElement('img');
			im.src = STILL[place] ?? '';
			await im.decode().catch(() => undefined);
			if (!im.naturalWidth) return F(`no picture for "${place}"`, 'frontend/brandIcons.ts (deploy it again in the icon mixer)');
		}
		let looked = 0;
		for (const place of Object.keys(LIVE)) {
			const m = motion(d.createElement('div'), LIVE[place]);
			const box = d.createElement('div');
			const at = motion(box, LIVE[place]);
			for (const t of [0, 0.2, 0.4, 0.5, 0.7, 0.85, 1]) {
				at.intro(t * m.INTRO, false);
				const one = box.innerHTML;
				at.magnet('lift', t * m.MAGNET);
				const two = box.innerHTML;
				at.magnet('apart', t * m.MAGNET, [0.3, 0.2], true);
				if (/NaN|undefined|Infinity/.test(one + two + box.innerHTML)) return F(`the "${place}" icon breaks at ${t}`, 'frontend/brandMotion.ts');
				looked += 3;
			}
		}
		try {
			s.open('about');
			const live = () => d.querySelector<HTMLElement>('.gwo-live');
			for (let i = 0; i < 30 && !live(); i++) await wait(50);
			if (!live()) return F('About has no live icon', 'frontend/aboutPage.tsx');
			await wait(1200); // the page has come to rest
			const size = [live()!.offsetWidth, live()!.offsetHeight, ...[...live()!.querySelectorAll('.mo-p, .mo-l')].map((e) => Math.round(e.getBoundingClientRect().width))];
			if (size.some((n) => n < 80 || n > 200)) return F(`the icon in About is ${size.join(', ')} px`, 'Docs/tools/settings-window/source-v6.css .gwo-live');
			const rig = () => live()!.querySelector<SVGGElement>('.rig')?.style.display !== 'none';
			const inner = () => live()!.querySelector<HTMLElement>('.mo-in')!.style.transform;
			const calm = !!d.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
			let played = false;
			for (let i = 0; i < 12 && !played; i++) {
				await wait(60);
				played = rig();
			}
			if (!calm && !played) return F('the intro does not play', 'frontend/brandIcon.tsx usePlayer');
			for (let i = 0; i < 80 && rig(); i++) await wait(60);
			if (rig()) return F('the intro does not end', 'frontend/brandMotion.ts iconPlayer');
			live()!.click();
			await wait(1500);
			if (!inner()) return F('a click does not lift the icon', 'frontend/brandIcon.tsx BrandLive');
			live()!.click();
			await wait(1500);
			if (!rig()) return F('the second click does not take the letters apart', 'frontend/brandMotion.ts iconPlayer');
			live()!.click();
			await wait(1900);
			if (rig() || inner()) return F('the third click does not put the icon back', 'frontend/brandMotion.ts iconPlayer');
			const small = d.querySelector<HTMLElement>('.gw-brand .gwo-hover');
			small?.click();
			await wait(1150);
			const apart = () => small?.querySelector<SVGGElement>('.rig')?.style.display !== 'none';
			if (!calm && (!small?.querySelector('.rig') || !apart())) return F('a click on the small icon does not take its letters apart', 'frontend/brandMotion.ts burst');
			await wait(1500);
			if (!calm && apart()) return F('the letters of the small icon do not come together again', 'frontend/brandMotion.ts burst');
			return P(`4 pictures, ${looked} moments of ${Object.keys(LIVE).length} moving icons, intro and four clicks`, { looked });
		} finally {
			s.close?.();
		}
	},
});
