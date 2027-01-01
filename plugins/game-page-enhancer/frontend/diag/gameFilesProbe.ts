import { getLibraryDocument } from '../dom';
import { careView, dlcName, moveView, otherView, type CareInput, type Pretend } from '../gameFiles';
import { callsOf } from '../attention';
import { openGameWindow, type GamePage } from '../gameWindowOpen';
import { nextWishes, type Dlc } from '../dlc';
import { sortDlc } from '../dlcPage';
import { stopStart } from '../importer';
import { closeItchInstall, installDone, pretendDownload, type Job } from '../itchInstall';
import { autoPick, careState, forgetMine, keeperOf, resultOf, statOf, type Update } from '../storeUpdates';

/** Run diagnostics: the game window's files pages on made-up data. No store is asked and no file is touched. */
export async function probeGameFiles(): Promise<{ bad: string[]; states: number; heights?: number[] }> {
	const bad: string[] = [];
	const want = (ok: boolean, what: string): void => void (ok || bad.push(what));
	const now = Math.floor(Date.now() / 1000);
	const d = { ok: true, title: 'Diagnostic', folder: 'D:\\Diagnostic', version: '1', size: 5, updatable: true };
	const job = (x: Partial<Job>): Job => ({ state: 'downloading', store: 'epic', done: 1, total: 2, work: 'update', ...x });
	const update: Update = { store: 'epic', game: 'x', have: '1', offer: '2' };
	let states = 0;
	const look = (i: Partial<CareInput>, what: string) => {
		states++;
		const v = careView({ store: 'epic', title: 'Diagnostic', d, at: now, ...i });
		want(!!v.head && !!v.text && !/undefined|NaN|null/.test(v.head + v.text), `${what}: no words for it`);
		return v;
	};
	for (const work of ['update', 'verify', 'repair', 'add', 'remove'])
		for (const state of ['downloading', 'verifying', 'pausing', 'paused', 'queued', 'installing', 'unpacking', 'removing'])
			for (const begun of [false, true]) {
				const v = look({ job: job({ work, state, begun }) }, `${work} ${state}`);
				want(state !== 'paused' || v.acts.some((a) => a.do === 'resume'), `${work}: no way to go on after a pause`);
				if (begun) want(!v.acts.some((a) => a.do === 'cancel') || work === 'verify', `${work} ${state}: a half-updated game could be left like that`);
			}
	want(look({ update }, 'update').acts.some((a) => a.do === 'update'), 'an update has no button');
	want(look({}, 'up to date').icon === 'ok', 'up to date is not said');
	const res = (x: Partial<Job>) => resultOf(job({ state: 'done', ...x }), undefined, now);
	want(look({ fresh: true, last: res({ work: 'verify', found: '2,1,9' }) }, 'damaged').acts.some((a) => a.do === 'repair'), 'damaged files have no Repair');
	want(!look({ fresh: true, last: res({ work: 'verify', found: '0,0,9' }) }, 'fine').acts.some((a) => a.do === 'repair'), 'Repair for files that are fine');
	want((res({ state: 'error', error: 'x'.repeat(5000) })?.error ?? '').length <= 400, 'an error of any length is kept');
	want(!res({ state: 'cancelled' }), 'a cancelled job counts as done');
	const who = (store: 'epic' | 'gog' | 'itch', launcher: boolean, ours = false, asked = true) => keeperOf({ store, launcher }, ours, asked);
	want(who('epic', true) === 'epic' && who('gog', true) === 'gog' && who('gog', false) === 'hand' && who('itch', false) === 'hand', 'a game installed elsewhere is not marked');
	want(who('epic', false, true) === 'here' && !who('itch', false, false, false) && !who('gog', true, false, false) && !keeperOf(undefined, false, true), 'a game is marked although it is updated here, not installed, or not known yet');
	for (const by of ['epic', 'gog', 'hand'] as const) {
		const v = otherView(by, by === 'epic' ? 'epic' : 'gog', true);
		want(!!v.head && !!v.text && !/undefined|NaN|null/.test(v.head + v.text), `updated by ${by}: no words for it`);
	}
	for (const to of ['epic', 'here'] as const)
		for (const at of ['ask', 'open', 'tool', 'busy', 'done', 'error'] as const) {
			states++;
			const v = moveView({ to, at, error: at === 'error' ? 'stillOpen' : undefined }, 'Diagnostic');
			want(!!v.head && !!v.text && !/undefined|NaN|null/.test(v.head + v.text), `moving to ${to}, ${at}: no words for it`);
			want(at === 'tool' || at === 'busy' ? !v.acts.length : v.acts.some((a) => a.do === 'stay'), `moving to ${to}, ${at}: no way out, or a button while it works`);
		}
	want(otherView('epic', 'epic', false).acts.some((a) => a.do === 'ask'), 'a game of Epic’s launcher cannot be moved here');
	want(statOf(undefined) === null && !!statOf(job({})), 'the play bar speaks while nothing is done, or is silent while something is');
	const call = (i: Parameters<typeof callsOf>[0]): string => callsOf(i).map((x) => x.page).join();
	const error = { work: 'update' as const, state: 'error', at: now };
	want(call({}) === '' && call({ update }) === 'updates' && call({ update, job: job({}) }) === '', 'the dot on the store button does not follow a waiting update');
	want(call({ last: error }) === 'updates' && call({ last: { ...error, seen: true } }) === '' && call({ cloud: { ask: { ok: true } as never } }) === 'cloud', 'the dot does not follow a fault, or two saves that differ');

	const back = forgetMine();
	installDone();
	for (let i = 0; i < 40 && !careState().mine; i++) await new Promise((r) => setTimeout(r, 100));
	want(!!careState().mine, 'after an install nobody asks whose copy it is: a GOG game installed here counts as GOG Galaxy’s');
	back();
	want(dlcName('Civilization VI : Rise and Fall', 'Sid Meier’s Civilization VI') === 'Rise and Fall' && dlcName('The Outer Worlds Peril on Gorgon', 'The Outer Worlds') === 'Peril on Gorgon', 'a DLC repeats the name of its game');
	want(dlcName('Mods: The Pack', 'Harbor') === 'Mods: The Pack' && dlcName('Harbor', 'Harbor') === 'Harbor', 'a DLC loses its own name');

	const [here, away]: Dlc[] = [{ app: 'a', title: 'Pack 10', have: true, added: 5, size: 1 }, { app: 'b', title: 'Pack 2', added: 9 }];
	want(sortDlc([here, away], 'name', true)[0] === away && sortDlc([here, away], 'added', false)[0] === away && sortDlc([here, away], 'size', false)[0] === here, 'the DLC table sorts wrong');
	want(nextWishes([], away, true)?.length === 1 && nextWishes([{ d: away, on: true }], away, false)?.length === 0, 'a tick taken back is still worked on');
	want(nextWishes([{ d: away, on: true, doing: true }], away, false) === undefined && nextWishes([{ d: here, on: false, doing: true }], here, true)?.length === 1, 'a DLC that is being added cannot be stopped, or one that is being removed is interrupted');

	const pick = (o: Partial<Parameters<typeof autoPick>[1]>, u: Partial<Update> = {}) => autoPick([{ ...update, ...u }], { on: true, playing: false, last: () => undefined, busy: () => false, idOf: () => 7, ...o }).length;
	want(pick({}) === 1, '"Update by itself" starts nothing');
	want(!pick({ on: false }) && !pick({ playing: true }), '"Update by itself" starts while it is off or a game runs');
	want(!pick({}, { store: 'gog' }), 'a GOG installer would ask for permission by itself');
	want(!pick({ last: () => ({ work: 'update', state: 'error', offer: '2', at: now }) }), 'an update that failed is tried again and again');

	const id = 4090000019;
	const game = ((BigInt(id) << 32n) | 0x2000000n).toString();
	const starts = (j: Job): boolean => {
		pretendDownload(id, j);
		const stopped = stopStart(7, game, 'LaunchApp', () => undefined);
		pretendDownload(id);
		return !stopped;
	};
	want(!starts(job({ state: 'paused', begun: true })), 'a half-updated game can be started');
	want(starts(job({ state: 'paused' })), 'a game whose update has not begun cannot be started');
	want(starts(job({ work: 'verify', state: 'verifying' })), 'a game cannot be started while its files are only read');

	// the same height in very different states
	const heights: number[] = [];
	const show: Array<Pretend & { page?: GamePage }> = [
		{ store: 'epic', d, at: now },
		{ store: 'epic', d, page: 'dlc', job: job({ state: 'paused', begun: true }), dlc: [...'abcdefgh'].map((app) => ({ app, title: `A DLC with a rather long name ${app}`, size: 1 << 28, added: now, none: app === 'c' })) },
		{ store: 'gog', d, at: now, page: 'dlc', dlc: [{ app: '1', title: 'Bonus', size: 1 << 20, have: true }, { app: '2', title: 'More', size: 1 << 21 }] },
		{ store: 'epic', d, by: 'epic', at: now },
		{ store: 'epic', d, page: 'files', at: now },
		{ store: 'epic', d, page: 'files', by: 'epic', at: now },
		{ store: 'itch', d, page: 'files', at: now, fresh: true, last: { work: 'verify', state: 'done', found: [3, 1, 200], at: now } },
		{ store: 'epic', d, at: now, move: { to: 'epic', at: 'ask' } },
		{ store: 'xbox', d, at: now, dlc: [{ app: '1', title: 'Bonus', size: 1 << 20, have: true }] },
		{ store: 'gog', d, fresh: true, last: { work: 'update', state: 'error', error: 'A long sentence about it. '.repeat(15), at: now } },
	];
	const doc = getLibraryDocument();
	if (!doc.querySelector('.gi')) {
		for (const s of show) {
			openGameWindow(0, { page: s.page, files: s });
			await new Promise((r) => setTimeout(r, 120));
			const g = doc.querySelector<HTMLElement>('.gwn');
			heights.push(g?.offsetHeight ?? 0);
			for (const x of g?.querySelectorAll<HTMLElement>('.gf-st, .gf-box, .gf-why > div, .gf-rows > div, .gd, .gi-body' + (s.move ? ', .gf-st p' : '')) ?? []) want(x.scrollHeight <= x.clientHeight + 1, `${x.className} is too small for what is in it`);
		}
		openGameWindow(0, { files: { store: 'epic', d, at: now } });
		await new Promise((r) => setTimeout(r, 120));
		want(!/ninstall this/.test(doc.querySelector('.gwn')?.textContent ?? ''), 'an Epic game installed from here is told to uninstall itself');
		closeItchInstall(undefined, true);
		want(heights[0] > 0 && heights.every((h) => h === heights[0]), `the window changes its height: ${heights.join(', ')}`);
	}
	return { bad: [...new Set(bad)], states, heights };
}
