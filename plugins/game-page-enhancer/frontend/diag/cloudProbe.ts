import { after, beforePlay, cloudMenuOn, cloudStat, isLive, previewCloud, cloudWhy, hold, shown as cloudShown, REASONS, type Answer, type Io, type Job, type Pick, type Reason } from '../cloudSaves';
import { askView, menuView, openCloudWindow, openWhich, type PretendMenu } from '../cloudWindows';
import { getLibraryDocument } from '../dom';
import { cloudFirst } from '../savesPage';
import { closeItchInstall } from '../itchInstall';
import { withNew } from '../playbarHost';
import { afterAll } from '../saveCopies';

/** Run diagnostics: Cloud status, its windows and the way from Play to the start, on made-up answers. No store is asked and no game is started. */
export async function probeCloud(): Promise<{ bad: string[]; states: number; starts: number; heights?: number[] }> {
	const bad: string[] = [];
	const want = (ok: boolean, what: string): void => void (ok || bad.push(what));
	const odd = /undefined|NaN|null|\[object/;
	const now = Math.floor(Date.now() / 1000);
	let states = 0;

	// the question: words for every reason, facts only
	const here = { files: 12, size: 4_300_000, at: now - 600 };
	const cloud = { files: 14, size: 4_800_000, at: now - 90_000 };
	const ask: Answer = { ok: true, did: 'ask', here, cloud, facts: 'f1', reason: 'both' };
	for (const store of ['epic', 'gog'] as const)
		for (const reason of ['both', 'first', 'split', 'hidden', 'unfinished', 'damagedHere', 'damagedCloud', 'moved'] as const) {
			states++;
			const v = askView('Diagnostic', store, { ...ask, ...(reason === 'moved' ? { moved: true } : { reason: reason as Reason }) });
			want(!!v.head && !!v.text && !odd.test(JSON.stringify(v)), `${reason}: no words for it`);
			want(!/recommend|better|should use/i.test(v.head + v.text), `${reason}: the question recommends a save`);
			want(reason !== 'damagedHere' || (!!v.here.tag && !v.cloud.tag), 'the damaged save is not marked');
			want(reason !== 'damagedCloud' || (!!v.cloud.tag && !v.here.tag), 'the damaged save in the cloud is not marked');
		}
	const v = askView('D', 'epic', ask);
	want(v.here.newer && !v.cloud.newer && v.cloud.larger && !v.here.larger, 'the wrong save is called newer or larger');
	const none = askView('D', 'epic', { ok: true, did: 'ask' });
	want(none.here.when === 'No save' && !odd.test(JSON.stringify(none)), 'a side without a save has no words');

	// what is remembered
	const last = { at: now, files: 1, size: 1 };
	want(!!after({ last, ask }, { ok: false, why: 'offline' }, now).ask, 'a question is forgotten when the store cannot be reached');
	want(!after({ last, ask }, { ok: true, did: 'upload', here }, now).ask, 'an answered question stays');
	want(after({ last }, { ok: false, why: 'offline' }, now + 9).last?.at === now, 'a failed sync counts as the last one');
	want(after({ last, why: 'offline' }, { ok: true, did: 'nothing', here }, now).why === undefined, 'an old failure stays after a good sync');
	want(cloudStat(true, { why: 'noCloud' }).tone === undefined, 'a game without cloud saves is shown as a problem');
	want(cloudStat(false, { last }).text === 'Off' && cloudStat(true, { last }).icon === 'ok' && cloudStat(true, {}).icon !== 'ok' && cloudStat(true, { last, why: 'offline' }).icon !== 'ok' && cloudStat(true, { last, ask }).tone === 'warn', 'Cloud status says "Up To Date" when it is not');

	const c1 = { game: 'D', at: now };
	want(!afterAll([{ ...c1, why: 'wrongFolder' }, { ...c1, stored: true }])?.why && afterAll([{ ...c1, why: 'wrongFolder' }])?.why === 'wrongFolder' && afterAll([{ ...c1, stored: true }, { ...c1, why: 'full' }])?.why === 'full', 'a copy after playing is called failed, or good, when it is not');

	// every reason has words of its own
	const other = cloudWhy('epic', 'something new');
	for (const why of REASONS) for (const store of ['epic', 'gog'] as const) states++, want(cloudWhy(store, why) !== other && !odd.test(cloudWhy(store, why)), `no words for "${why}"`);

	const info = { live: true, on: true, ok: true };
	const menus: PretendMenu[] = [
		{ title: 'Diagnostic', store: 'epic', info: { ...info, on: false }, known: {} },
		{ title: 'Diagnostic', store: 'epic', info, known: { last } },
		{ title: 'Diagnostic', store: 'gog', info: { ...info, ok: false, why: 'notSure' }, known: {} },
		{ title: 'Diagnostic', store: 'gog', info: { ...info, ok: false, why: 'notMine' }, known: {} },
		{ title: 'A very long name of a game that does not fit in one line of this window, the complete edition', info: { ...info, ok: false, why: 'notAdded' }, known: {} },
		{ title: 'Diagnostic', store: 'epic', info: { ...info, ok: false, why: 'theirs' }, known: {} },
		{ title: 'Diagnostic', store: 'epic', info, known: { last, busy: true } },
		{ title: 'Diagnostic', store: 'epic', info, known: { last, ask } },
		{ title: 'Diagnostic', store: 'epic', info, known: { last, why: 'cloudDamaged' } },
	];
	for (const m of menus) {
		states++;
		const w = menuView(m.title, m.store, m.info, m.known);
		want(!!w.head && !!w.text && !!w.last && !odd.test(JSON.stringify(w)), `${w.head}: no words for it`);
		want(!w.now || (m.info.ok && m.info.on), 'a game that is not synced offers "Sync Now"');
	}

	// from Play to the start: whatever the store does, the game starts
	let starts = 0;
	const job = (a?: Answer, stop: Job['stop'] = async () => true, ms = 1): Job => ({ done: a ? new Promise((r) => setTimeout(() => r(a), ms)) : new Promise(() => undefined), stop });
	const good: Answer = { ok: true, did: 'nothing' };
	const t = { sync: 40, pick: 40, place: 40 };
	const play = async (what: string, io: Partial<Io>, must: 'played' | 'closed' = 'played'): Promise<{ picks: Array<Pick | undefined>; facts: Array<string | undefined>; asked: Array<Answer | undefined> }> => {
		starts++;
		const seen = { picks: [] as Array<Pick | undefined>, facts: [] as Array<string | undefined>, asked: [] as Array<Answer | undefined> };
		let ran = 0;
		const r = await Promise.race([
			beforePlay(
				{
					sync: (p, f) => (seen.picks.push(p), seen.facts.push(f), (io.sync ?? (() => job(good)))(p, f)),
					ask: (a, b) => (seen.asked.push(b), (io.ask ?? (async () => 'play' as const))(a, b)),
					run: () => void ran++,
					quiet: true,
				},
				t,
			),
			new Promise<'stuck'>((x) => setTimeout(() => x('stuck'), 900)),
		]);
		want(r === must && ran === (must === 'played' ? 1 : 0), `${what}: the game ${r === 'stuck' || !ran ? 'does not start' : 'starts although it should not, or twice'}`);
		return seen;
	};
	await play('up to date', {});
	await play('the store cannot be reached', { sync: () => job({ ok: false, why: 'offline' }) });
	await play('the store never answers', { sync: () => job() });
	await play('nothing answers at all', { sync: () => job(undefined, () => new Promise(() => undefined)) });
	await play('the backend is gone', { sync: () => ({ done: Promise.reject(new Error('gone')), stop: async () => true }) });
	await play('an error in our own code', { sync: () => { throw new Error('x'); } });
	await play('the window cannot be shown', { sync: () => job(ask), ask: () => Promise.reject(new Error('x')) });
	await play('"Play Without Syncing"', { sync: () => job(ask) });
	await play('the question is closed', { sync: () => job(ask), ask: async () => 'close' }, 'closed');
	const placed = Date.now();
	await play('files are being put in place', { sync: () => job(good, async () => false, 65) });
	want(Date.now() - placed >= 55, 'a game starts while its save is being put in place');
	const once = await play('the cloud save is chosen', { sync: (p) => job(p ? good : ask), ask: async () => 'cloud' });
	want(once.picks[1] === 'cloud' && once.facts[1] === 'f1', 'the answer does not say what it was about');
	let n = 0;
	const again = await play('the chosen save does not arrive', { sync: (p) => job(p ? { ok: false, why: 'cloudDamaged' } : ask), ask: async () => (n++ ? 'play' : 'cloud') });
	want(again.asked.length === 2 && again.asked[1]?.why === 'cloudDamaged', 'a chosen save that does not arrive is not said');

	// the start itself: held once, our own start passes, a second press does not start it twice
	let cancels = 0;
	let runs = 0;
	const id = 4_000_000_123;
	const press = (what = 'LaunchApp', on = true): boolean => hold(1, id, what, { on, cancel: () => void cancels++, io: { sync: () => job(good, undefined, 30), ask: async () => 'play', run: () => void runs++ } });
	want(!press('LaunchApp', false) && !press('InstallApp') && cancels === 0, 'a game that is not synced is held back');
	want(press() && press() && cancels === 2, 'a second press starts the game early');
	await new Promise((r) => setTimeout(r, 90));
	want(runs === 1, `the game was started ${runs} times`);
	want(!press(), 'our own start is held back again');

	// the list in Settings, and the ways in
	const games = [...'dcba'].map((x, n) => ({ id: n, name: x, here: false }));
	want(cloudFirst(games, (i) => i < 2, (i) => i === 0).map((g) => g.name).join('') === 'dcab', 'the list of synced games: what waits for the user is not first');
	const tab = cloudShown; // Backups > Saved Games lists them
	want(tab() === isLive() && !cloudMenuOn(id), 'cloud saves are offered although they are not live, or for any game');
	if (!isLive() && !getLibraryDocument().querySelector('.gpe-sw')) {
		previewCloud(true);
		const there = tab();
		previewCloud(false);
		want(there && !tab(), 'Settings > Backups > Cloud Saves does not come and go with cloud saves');
	}

	const all = ['a', 'b', 'c', 'd'];
	want(withNew(['c', 'b'], all).join('') === 'acdb' && withNew([], all).join('') === 'abcd' && withNew(['d', 'c', 'b', 'a'], all).join('') === 'dcba', 'a new play bar item is not at its place, or a saved order is changed');

	// the windows: one height each, whatever they say; nothing preselected
	const heights: number[] = [];
	const doc = getLibraryDocument();
	if (!doc.querySelector('.gi')) {
		const look = async (group: string, open: () => void): Promise<void> => {
			open();
			await new Promise((r) => setTimeout(r, 120));
			const g = doc.querySelector<HTMLElement>('.cw');
			heights.push(g?.offsetHeight ?? 0);
			if (!g) return want(false, `${group}: the window does not open`);
			for (const x of g.querySelectorAll<HTMLElement>('.gk-side, .cw-row, .cw-row span, .gi-body, .gk-safe')) want(x.scrollHeight <= x.clientHeight + 1 && x.scrollWidth <= x.clientWidth + 1, `${group}: ${x.className || 'text'} is too small for what is in it`);
			const pair = [...g.querySelectorAll<HTMLElement>('.cw-side .gi-b')];
			want(!pair.length || (pair.length === 2 && pair[0].className === pair[1].className && !pair.some((b) => b === doc.activeElement)), 'one of the two saves is preselected');
		};
		for (const reason of ['both', 'hidden', 'damagedHere', 'unfinished'] as const) await look('Which save?', () => openWhich(0, { title: 'Diagnostic', store: 'epic', ask: { ...ask, reason } }));
		await look('Which save?', () => openWhich(0, { title: 'Diagnostic', store: 'gog', ask, play: true, bad: cloudWhy('gog', 'cloudDamaged') }));
		want(heights[0] > 0 && heights.every((h) => h === heights[0]), `"Which save?" changes its height: ${heights.join(', ')}`);
		const from = heights.length;
		for (const m of menus) await look('Cloud Saves', () => openCloudWindow(0, m));
		want(heights.slice(from).every((h) => h === heights[from]), `the Cloud saves window changes its height: ${heights.slice(from).join(', ')}`);
		closeItchInstall(undefined, true);
	}
	return { bad: [...new Set(bad)], states, starts, heights };
}
