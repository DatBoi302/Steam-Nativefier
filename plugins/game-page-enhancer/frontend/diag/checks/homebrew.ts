/** The "Plugins & themes" window (homebrew.ts, homebrewWindow.tsx, backend/homebrew.lua). Nothing is installed, changed or removed here. */
import { asJson } from '../../bridge';
import { getLibraryDocument } from '../../dom';
import { canTurnOff, allItems, inUse, load, lookHere, shown, state, type Item } from '../../homebrew';
import { closeHomebrew, openHomebrew } from '../../homebrewWindow';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, P, S, W, type Result } from '../types';

declare const backend: any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

register({
	id: 'hb.rules',
	group: 'plugins and themes',
	title: 'What may be installed from GitHub',
	limitMs: 10_000,
	run: async (): Promise<Result> => {
		const r = asJson<unknown>(await backend.homebrew_probe(breaks.homebrew));
		// Lua's empty list arrives as {} or []
		const bad = Array.isArray(r) ? r : r && typeof r === 'object' && !Object.keys(r).length ? [] : ['no answer'];
		return bad.length ? F(bad.slice(0, 5).join('; '), 'backend/homebrew.lua folder_of / repo_of') : P('links are read right, a zip that would spill files is refused');
	},
});

register({
	id: 'hb.catalogue',
	group: 'plugins and themes',
	title: 'The list from steambrew.app',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		type R = { ok: boolean; live?: boolean; items?: { kind: string; id: string; name: string; key?: string }[] };
		const now = asJson<R>(await backend.homebrew_catalogue(breaks.homebrew));
		if (!now.ok) return W('steambrew.app cannot be reached and no earlier list is kept', 'backend/homebrew.lua catalogue');
		const items = now.items ?? [];
		const n = (k: string): number => items.filter((i) => i.kind === k).length;
		const bare = items.filter((i) => !i.id || !i.name || (i.kind === 'plugin' && !i.key));
		if (n('theme') < 5 || n('plugin') < 5 || bare.length) return F(`${n('theme')} themes, ${n('plugin')} plugins, ${bare.length} without a name: the site's answer looks different now`, 'backend/homebrew.lua slim');
		if (!now.live) return W(`steambrew.app cannot be reached; the kept list of ${items.length} is shown`, 'backend/homebrew.lua catalogue');
		const kept = asJson<R>(await backend.homebrew_catalogue(true));
		if (kept.items?.length !== items.length) return F(`the kept list holds ${kept.items?.length ?? 0} of ${items.length}`, 'backend/homebrew.lua catalogue');
		return P(`${n('theme')} themes and ${n('plugin')} plugins, live; the same list is kept for when the site is away`);
	},
});

register({
	id: 'hb.lists',
	group: 'plugins and themes',
	title: 'What is installed: themes, plugins, enabled, updates, and every order',
	limitMs: 40_000,
	run: async (): Promise<Result> => {
		const where = 'frontend/homebrew.ts shown';
		if (!state.items.length) await load();
		if (!state.here.size) await lookHere();
		const all = allItems().filter((i) => state.here.has(i.id));
		if (!all.length) return F('nothing is installed, yet this plugin runs', 'frontend/homebrew.ts lookHere');
		const bad: string[] = [];
		const list = (sort: Parameters<typeof shown>[1], kind: '' | Item['kind'] = ''): Item[] => (kind ? [kind] : (['theme', 'plugin'] as const)).flatMap((k) => shown(k, sort, '', '', 'here'));
		for (const k of ['theme', 'plugin'] as const) {
			const n = list('popular', k);
			if (n.some((i) => i.kind !== k) || n.length !== all.filter((i) => i.kind === k).length) bad.push(`"${k}" shows ${n.length} of ${all.filter((i) => i.kind === k).length}`);
		}
		const on = shown('plugin', 'popular', '', '', 'use');
		if (on.some((i) => !inUse(i)) || !on.length) bad.push('"Enabled" shows something else');
		const mine = [...state.here.values()].filter((x) => x.ours);
		if (mine.some((x) => breaks.turnself || canTurnOff(x))) bad.push('"Turn Off" is offered for this plugin itself');
		if (on.some((i) => !state.here.get(i.id)?.ours && !canTurnOff(state.here.get(i.id)))) bad.push('an enabled plugin has no "Turn Off"');
		// themes have no such filter: one saved while it was there behaves like none
		if (shown('theme', 'popular', '', '', 'use').length !== shown('theme', 'popular', '', '').length) bad.push('an old "In use" filter hides themes');
		for (const k of ['theme', 'plugin'] as const) {
			const news = shown(k, 'popular', '', '', 'upd');
			if (news.some((i) => !state.here.get(i.id)?.update) || news.length !== all.filter((i) => i.kind === k && state.here.get(i.id)?.update).length) bad.push(`"Updates" of ${k}s shows something else`);
		}
		// updates stand in front in every order; behind them the order counts
		const rest = (n: Item[]): Item[] => n.filter((i) => !state.here.get(i.id)?.update);
		const rises = (n: Item[], f: (a: Item, b: Item) => number): boolean => n.every((x, k) => !k || f(n[k - 1], x) <= 0);
		const dated = (n: Item[]): Item[] => rest(n).filter((i) => i.at);
		for (const kind of ['theme', 'plugin'] as const) {
		if (!rises(rest(list('popular', kind)), (a, b) => b.downloads - a.downloads)) bad.push('Popular is out of order');
		if (!rises(dated(list('new', kind)), (a, b) => b.at.localeCompare(a.at))) bad.push('Newest is out of order');
		if (!rises(dated(list('old', kind)), (a, b) => a.at.localeCompare(b.at))) bad.push('Oldest is out of order');
		if (!rises(rest(list('name', kind)), (a, b) => a.name.localeCompare(b.name))) bad.push('A-Z is out of order');
		if (!rises(rest(list('eman', kind)), (a, b) => b.name.localeCompare(a.name))) bad.push('Z-A is out of order');
		}
		for (const s of ['popular', 'new', 'old', 'name', 'eman'] as const) if (list(s).length !== all.length) bad.push(`${s} loses cards`);
		return bad.length ? F(bad.join('; '), where) : P(`${list('name', 'theme').length} themes and ${list('name', 'plugin').length} plugins, ${on.length} enabled, five orders`);
	},
});

register({
	id: 'hb.window',
	group: 'plugins and themes',
	title: 'The Plugins & themes window: list, details, movement',
	limitMs: 30_000,
	run: async (): Promise<Result> => {
		const d = getLibraryDocument();
		if (d.querySelector('.hb-host')) return S('the window is open');
		const where = 'frontend/homebrewWindow.tsx';
		const cards = (): HTMLElement[] => [...d.querySelectorAll<HTMLElement>('.hb-c')];
		const until = async (f: () => boolean, ms: number): Promise<boolean> => {
			for (let t = 0; t < ms; t += 50, await wait(50)) if (f()) return true;
			return f();
		};
		openHomebrew('theme');
		try {
			if (!(await until(() => cards().length > 4, 12_000))) return F('no cards', where);
			await until(() => state.here.size > 0, 6000); // what is installed is known
			await wait(500);
			const bad: string[] = [];
			const box = d.querySelector<HTMLElement>('.hb-w')!;
			const list = d.querySelector<HTMLElement>('.hb-list')!;
			const size = (): string => [box.offsetWidth, box.offsetHeight].join('x');
			const before = size();
			const columns = (): number => new Set(cards().map((c) => Math.round(c.getBoundingClientRect().left))).size;
			const order = cards().map((c) => c.dataset.id).join();
			const wide = columns();
			if (wide < 2) bad.push('the list is not a grid');
			// the dot tells of updates without making its tab wider
			const dot = d.querySelector<HTMLElement>('.hb-dot');
			const tab = dot?.parentElement;
			if (dot && tab) {
				const had = dot.className;
				dot.className = 'hb-dot';
				const w = tab.offsetWidth;
				dot.className = 'hb-dot in';
				if (tab.offsetWidth !== w) bad.push('the update dot makes its tab wider');
				dot.className = had;
			} else bad.push('no place for the update dot');
			const move = async (press: () => void, what: string): Promise<void> => {
				press();
				await until(() => !!d.querySelector('.hb-w aside'), 100);
				await new Promise((r) => (d.defaultView as any).requestAnimationFrame(r));
				const moving = cards().some((c) => c.getAnimations().some((a) => a.id === 'hb'));
				const still = (d.defaultView as any).matchMedia('(prefers-reduced-motion: reduce)').matches;
				if (!moving && !still && !d.hidden) bad.push(`${what}: the cards jump instead of moving`);
				if (!(await until(() => !cards().some((c) => c.getAnimations().some((a) => a.id === 'hb' && a.playState === 'running')), 2500))) bad.push(`${what}: the cards do not come to rest`);
				await wait(120);
			};
			await move(() => cards()[1].click(), 'opening');
			const pane = d.querySelector<HTMLElement>('.hb-w aside')!.getBoundingClientRect();
			if (columns() !== 1) bad.push('the list beside the details has more than one column');
			if (cards().some((c) => c.getBoundingClientRect().right > pane.left + 1)) bad.push('cards lie under the details');
			if (Math.abs(pane.right - box.getBoundingClientRect().right) > 2) bad.push('the details are not at the right edge');
			const sel = d.querySelector<HTMLElement>('.hb-c.sel')?.getBoundingClientRect();
			const l = list.getBoundingClientRect();
			if (!sel || sel.top < l.top - 3 || sel.bottom > l.bottom + 3) bad.push('the opened card is out of view');
			if (size() !== before) bad.push('the window changes its size');
			await move(() => d.querySelector<HTMLElement>('.hb-dh .hb-x')!.click(), 'closing');
			if (columns() !== wide || cards().map((c) => c.dataset.id).join() !== order) bad.push('the grid does not come back as it was');
			const chips = [...d.querySelectorAll<HTMLElement>('.hb-bar [data-sort]')];
			const was = chips.find((c) => c.classList.contains('on')); // the order the owner last chose: put back below
			await move(() => chips.find((c) => c !== was && /^(name|eman)$/.test(c.dataset.sort ?? ''))?.click(), 'sorting');
			if (cards().map((c) => c.dataset.id).join() === order) bad.push('sorting changes nothing');
			was?.click();
			await wait(400);
			// every tab's row of buttons fits: what does not would be cut off without a word
			box.style.width = '930px'; // Steam's smallest window
			for (const n of [1, 2, 0]) {
				d.querySelectorAll<HTMLElement>('.hb-tabs button')[n].click();
				await wait(350);
				const bar = d.querySelector<HTMLElement>('.hb-bar')!;
				if (bar.scrollWidth > bar.clientWidth + 1) bad.push(`the buttons above the list need ${bar.scrollWidth} of ${bar.clientWidth} px (tab ${n + 1})`);
			}
			box.style.width = '';
			// installed themes keep their pictures
			const only = (k: string): HTMLElement => d.querySelector<HTMLElement>(`.hb-bar [data-only="${k}"]`)!;
			const had = d.querySelector<HTMLElement>('.hb-bar [data-only].on')?.dataset.only;
			if (had !== 'here') only('here')?.click();
			await wait(400);
			const mine = cards();
			if (mine.some((c) => !state.here.has(c.dataset.id!) || !c.classList.contains('pic'))) bad.push('"Installed" shows other themes, or themes without their picture');
			if (had !== 'here') only(had || 'here')?.click(); // as the owner had it
			return bad.length ? F([...new Set(bad)].join('; '), where) : P(`${cards().length} cards in ${wide} columns glide to the side and back, sorting works, nothing changes its size`);
		} finally {
			closeHomebrew();
			await until(() => !d.querySelector('.hb-host'), 1000);
		}
	},
});
