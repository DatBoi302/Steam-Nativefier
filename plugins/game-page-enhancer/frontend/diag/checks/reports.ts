import { hideAchievementHover, showAchievementHover } from '../../achievementHover';
import { hidePeek, showPeek } from '../../artPeek';
import { getLibraryDocument } from '../../dom';
import { addGame, copiesOf, correctScan, doubles, type ImportGame, type ImportRecord } from '../../importer';
import { restOf, setLast } from '../../pageCost';
import { probeTell } from '../../playtime';
import { probeStall, readFrame, stalls } from '../../stalls';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, I, P, W, type Result } from '../types';

/** Checks that came out of users' reports of 2026-12-25. */
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

register({
	id: 'import.twice',
	group: 'stores',
	title: 'A game is added to Steam once, also when Steam has not written its list of shortcuts yet',
	run: async (): Promise<Result> => {
		const where = 'frontend/importer.ts copiesOf, correctScan, addGame';
		const rec = (id: string, at: number, app?: string): ImportRecord => ({ store: 'epic', id, app, made: true, at, title: id }) as ImportRecord;
		const all: Record<string, ImportRecord> = { '3000000001': rec('one', 20, 'AppOne'), '3000000002': rec('ONE-other-id', 10, 'appone'), '3000000003': rec('two', 5), '3000000004': { ...rec('own', 1), made: false } as ImportRecord };
		const game = (id: string, more: Partial<ImportGame> = {}): ImportGame => ({ store: 'epic', id, title: id, installed: false, ...more });
		const find = (x: ImportGame): number[] => copiesOf(x, all, () => true);
		const bad: string[] = [];
		if (find(game('one', { app: 'AppOne' })).join() !== '3000000002,3000000001') bad.push('two copies of a game are not both found');
		if (find(game('own')).length) bad.push('the user\u2019s own shortcut counts as ours');
		if (find({ ...game('two'), store: 'gog' }).length) bad.push('a game of another store counts as the same');
		const list = [game('two'), game('new'), game('was', { shortcut: 3000000009, imported: true })];
		correctScan(list, find, new Set([3000000009]));
		if (list[0].shortcut !== 3000000003) bad.push('a game added a moment ago is offered again');
		if (list[1].shortcut) bad.push('a game that is not in Steam seems to be');
		if (list[2].shortcut) bad.push('a removed game still seems to be in Steam');
		// a real one of this library: asking for it again must give the same shortcut and make nothing
		const mine = doubles();
		if (bad.length) return F(bad.join('; '), where);
		return mine.length
			? W(`${mine.length} game(s) are in Steam more than once, added by the plugin before 0.5.5: ${mine.slice(0, 5).map((d) => `${d.title} x${d.ids.length}`).join(', ')}`, 'Settings > Stores > Add Games > In Steam: Remove takes all copies of a game away', { games: mine.length })
			: P('new, moved, removed and other stores\u2019 games are told apart; none is in Steam twice');
	},
});

register({
	id: 'import.once',
	group: 'stores',
	title: 'Adding a game that is in Steam gives its shortcut back',
	run: async (): Promise<Result> => {
		const records: Record<string, ImportRecord> = (globalThis as any).__gpeImport?.records?.() ?? {};
		const hit = Object.entries(records).find(([, r]) => r.made && copiesOf(r).length === 1);
		if (!hit) return I('no game was added by the plugin on this PC');
		if (breaks.twice) return F('it would be added again', 'frontend/importer.ts addGame');
		const [id, r] = hit;
		const count = (): number => (globalThis as any).appStore?.allApps?.length ?? 0;
		const before = count();
		const x = { store: r.store, id: r.id, app: r.app, title: r.title ?? r.id, installed: false } as ImportGame;
		if (copiesOf(x)[0] !== Number(id) >>> 0) return F('its shortcut is not found', 'frontend/importer.ts copiesOf');
		const got = await addGame(x);
		return got === Number(id) >>> 0 && count() === before ? P('the same shortcut, nothing new in the library') : F(`it gave ${got}, the library went from ${before} to ${count()} entries`, 'frontend/importer.ts addGame');
	},
});

register({
	id: 'playtime.tell',
	group: 'library',
	title: 'Steam is told of new play times the way collections with a filter need it',
	run: (): Result => {
		const bad = probeTell();
		return bad ? F(bad, 'frontend/playtime.ts tell') : P('changed and removed games, two lists');
	},
});

register({
	id: 'art.peek.left',
	group: 'artwork',
	title: 'The big artwork preview goes when the page under the mouse is left',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const at = doc.createElement('div');
		at.style.cssText = 'position:fixed;left:40%;top:40%;width:20px;height:20px;opacity:0;pointer-events:none';
		doc.body.appendChild(at);
		try {
			showPeek(at, { title: 'Diagnostic', fit: { ratio: 2, maxW: 300 }, cards: [{ label: 'Now', url: null, empty: '-' }] });
			for (let i = 0; i < 20 && !doc.querySelector('.gpe-peek'); i++) await wait(50);
			if (!doc.querySelector('.gpe-peek')) return F('no preview appeared', 'frontend/artPeek.ts showPeek');
			at.remove(); // what pressing Back does: no "the mouse left" is ever sent
			for (let i = 0; i < 12 && doc.querySelector('.gpe-peek'); i++) await wait(100);
			return doc.querySelector('.gpe-peek') ? F('it stays on the screen', 'frontend/artPeek.ts watch') : P('gone by itself');
		} finally {
			at.remove();
			hidePeek();
		}
	},
});

/** The same for the card over an achievement. Break: `peek`. */
register({
	id: 'ach.hover.left',
	group: 'game',
	title: 'The card over an achievement goes when the page under the mouse is left',
	run: async (): Promise<Result> => {
		const doc = getLibraryDocument();
		const at = doc.createElement('div');
		at.style.cssText = 'position:fixed;left:40%;top:40%;width:20px;height:20px;opacity:0;pointer-events:none';
		doc.body.appendChild(at);
		const card = () => doc.querySelector('.gpe-achtip');
		try {
			showAchievementHover({ id: 'diag', name: 'Diagnostic', earned: false } as any, at);
			for (let i = 0; i < 20 && !card(); i++) await wait(50);
			if (!card()) return F('no card appeared', 'frontend/achievementHover.tsx showAchievementHover');
			at.remove();
			for (let i = 0; i < 8 && card(); i++) await wait(100);
			return card() ? F('it stays on the screen', 'frontend/achievementHover.tsx watch') : P('gone by itself');
		} finally {
			at.remove();
			hideAchievementHover();
		}
	},
});
register({
	id: 'perf.rest',
	group: 'performance',
	title: 'A part of ours that is slow on this PC looks at the page less often',
	run: (): Result => {
		const ask = (ms: number): number => (setLast('probe', ms), restOf('probe'));
		const [quick, slow, awful] = [ask(3), ask(60), ask(900)];
		return quick === 0 && slow === 600 && awful === 1500 ? P('3 ms: at once; 60 ms: after 0.6 s; never later than 1.5 s') : F(`3 ms: ${quick}, 60 ms: ${slow}, 900 ms: ${awful}`, 'frontend/pageCost.ts restOf');
	},
});

register({
	id: 'perf.stalls',
	group: 'performance',
	title: 'Who made Steam stand still since it started (before this run)',
	run: async (): Promise<Result> => {
		const list = stalls();
		const other = readFrame({ startTime: 0, duration: 300, styleAndLayoutStart: 200, scripts: [{ sourceURL: 'https://x/plugins/some-plugin/index.js', duration: 90 }] }).join(' ');
		if (other !== 'plugin some-plugin,90 drawing,100') return F(`a frame is read wrongly: ${other}`, 'frontend/stalls.ts readFrame');
		const deaf = await probeStall();
		if (deaf.startsWith('this Steam')) return I(deaf);
		if (deaf) return F(deaf, 'frontend/stalls.ts');
		const say = list.slice(0, 4).map((s) => `${s.who} ${s.n}x, longest ${s.max} ms${s.where ? ` on ${s.where}` : ''}`).join('; ');
		const ours = list.find((s) => s.who === 'Steam Nativefier');
		if (ours && ours.ms > 3000) return W(say, 'frontend/stalls.ts: ours is among them; perf.page and data/calls.json say which part', { list });
		return list.length ? I(say, { list }) : P('nobody, for longer than 150 ms');
	},
});
