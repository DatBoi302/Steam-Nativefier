/** The "Plugins & themes" window (homebrew.ts, homebrewWindow.tsx, backend/homebrew.lua). Nothing is installed, changed or removed here. */
import { asJson } from '../../bridge';
import { getLibraryDocument } from '../../dom';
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
			await until(() => d.querySelectorAll('.hb-tabs button')[2]?.textContent !== 'Installed', 6000); // what is installed is known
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
			const name = [...d.querySelectorAll<HTMLElement>('.hb-bar .hb-chip')][2];
			await move(() => name.click(), 'sorting');
			if (cards().map((c) => c.dataset.id).join() === order) bad.push('sorting changes nothing');
			return bad.length ? F([...new Set(bad)].join('; '), where) : P(`${cards().length} cards in ${wide} columns glide to the side and back, sorting works, nothing changes its size`);
		} finally {
			closeHomebrew();
			await until(() => !d.querySelector('.hb-host'), 1000);
		}
	},
});
