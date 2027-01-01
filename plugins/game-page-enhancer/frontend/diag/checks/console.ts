/**
 * Console games in the library (consoleGames.ts, consoleLaunch.ts, backend console.lua). The rules run on made-up files in memory; `console.add` adds a
 * made-up game as a throwaway shortcut and takes it away again. Emulators, game files and the user's shortcuts are only read.
 */
import { artGameNow, choose, gamesWithPictures, getPick, libraryGames, setPick } from '../../exampleGame';
import { applyFriendsOnce, loadSeen, seenLately } from '../../friendToasts';
import { nameHas } from '../../plainText';
import { getFriendsOnce, getFriendsSeen, influenceArt, setFriendsSeen } from '../../prefs';
import { openSub } from '../../settingsGroup';
import { asJson } from '../../bridge';
import { addConsoleGame, type ConsoleGame, isDressing, lookForGames, removeConsoleGame, shortcutLike } from '../../consoleGames';
import { consoleOf, endWithGame, readStart, startOptions } from '../../consoleLaunch';
import { gameKind } from '../../gameType';
import { canUninstall, careIdOf, cloudStoreOf, copyOf, extraKind, importRecords, linkOffer, linkStore, passesNoOptions, unlinkStore } from '../../importer';
import { getImportCollections } from '../../prefs';
import { properName } from '../../renamer';
import { newOnes } from '../../addByName';
import { getAppInfo } from '../../matchStore';
import { offerWith } from '../../launchFix';
import { playtimeSummary } from '../../playtime';
import { getLibraryDocument } from '../../dom';
import { isExcluded } from '../../matchStore';
import { knownAs, retroLink, setRetroMock } from '../../retro';
import { ANY, markOfConsole } from '../../consoleMarks';
import { ownStore } from '../../overlays';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, I, P, type Result, S, W } from '../types';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const DOL = 'C:\\No\\Dolphin.exe';
const DISC = 'C:\\No such\\Diag Quest (USA).iso';

register({
	id: 'console.rules',
	group: 'achievements',
	title: 'Console games: files are recognised, and the emulator closes with the game',
	run: async (): Promise<Result> => {
		const bad: string[] = [];
		const want = (ok: boolean, what: string): void => void (ok || bad.push(what));
		for (const [emu, exe] of [['dolphin', DOL], ['pcsx2', 'C:\\e\\pcsx2-qt.exe'], ['duckstation', 'C:\\e\\duckstation-qt-x64-ReleaseLTCG.exe'], ['ppsspp', 'C:\\e\\PPSSPPWindows64.exe'], ['azahar', 'C:\\e\\azahar.exe'], ['retroarch', 'C:\\e\\retroarch.exe']]) {
			const r = readStart(`"${exe}"`, startOptions(emu, DISC, 'C:\\e\\cores\\x_libretro.dll'));
			want(r?.file === DISC && r.ends, `${emu}: its own start options are not read back, or it stays open after the game`);
		}
		const rom = 'D:\\r\\Diag Quest.sfc';
		want(readStart('"C:\\Steam\\steam.exe"', `-applaunch 1118310 -L "cores\\snes9x_libretro.dll" "${rom}"`)?.file === rom, 'RetroArch started through Steam is not seen as a console game');
		want(readStart(`"C:\\e\\retroarch.exe" -L "C:\\e\\cores\\x_libretro.dll" "${rom}"`, '-f')?.file === rom, 'a game that stands in the program field is not seen');
		want(!readStart('"C:\\Steam\\steam.exe"', `-applaunch 620 "${rom}"`), 'any game started through Steam is taken for a console game');
		const own = `-e "C:/No such/Diag Quest (USA).iso"`;
		want(readStart(DOL, own)?.file === DISC && !readStart(DOL, own)?.ends, 'a shortcut made by hand is not seen as one that stays open');
		const fixed = endWithGame(DOL, own);
		want(fixed === '-b ' + own && endWithGame(DOL, fixed) === fixed, 'the closing option is missing or added twice');
		want(readStart(DOL, '') === null && readStart('C:\\game\\game.exe', own) === null, 'an emulator alone, or a PC game, is taken for a console game');
		const games = [{ id: 1, title: 'Diag Quest', icon: '', n: 3, h: ['aa'] }, { id: 2, title: 'Diag Quest II', icon: '', n: 0, h: ['bb'] }, { id: 3, title: 'Twice', icon: '', n: 1, h: [] }, { id: 4, title: 'Twice', icon: '', n: 1, h: [] }];
		want(knownAs(games, 'BB', 'Diag Quest (USA)')?.game.id === 2, 'the name wins over the fingerprint');
		want(knownAs(games, 'cc', 'Diag Quest (USA)')?.game.id === 1 && !knownAs(games, 'cc', 'Twice') && !knownAs(games, undefined, 'Diag'), 'a name that fits two games, or half a name, is taken');
		const back = asJson<{ ok: boolean; bad?: string[]; error?: string }>(await backend.console_selftest(breaks.console));
		if (!back.ok) bad.push(back.error ?? 'the backend could not test itself');
		bad.push(...(Array.isArray(back.bad) ? back.bad : []));
		return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/consoleLaunch.ts, retro.ts knownAs, backend/console.lua') : P('start options of 6 emulators, disc headers, names, settings files and fingerprints');
	},
});

register({
	id: 'store.link',
	group: 'stores',
	title: 'A shortcut of your own can be linked to its store, and is never handled as ours',
	run: () => {
		const bad: string[] = [];
		const x = (o: object) => ({ store: 'epic', id: 'a1', title: 'Blood West', installed: false, ...o }) as any;
		if (linkOffer(7, 'Blood West™', [x({})], {})?.id !== 'a1') bad.push('the store game of the same name is not offered');
		if (linkOffer(7, 'Something', [x({ shortcut: 7 })], {})?.id !== 'a1') bad.push('the store game this shortcut starts is not offered');
		if (linkOffer(7, 'Blood West', [x({ shortcut: 9 })], {})) bad.push('a game another shortcut starts is offered');
		if (linkOffer(7, 'Blood West', [x({})], { 9: { store: 'epic', id: 'a1', made: true } })) bad.push('a game that is in the library already is offered');
		if (linkOffer(7, 'Blood', [x({})], {})) bad.push('half a name is enough');
		if (properName('DREDGE_v1.2', 'DREDGE™', 'Dredge') !== 'DREDGE' || properName('x', undefined, 'Dredge') !== 'Dredge') bad.push('a wrong name is not offered the right one');
		if (properName('DREDGE', 'DREDGE™') || properName('Mine')) bad.push('a name is offered where nothing is wrong');
		const kinds = ['Portal Demo', 'Demon Souls', 'Foo Playtest', 'Foo Soundtrack', 'Ghost Recon', 'The Editor'].map((t) => extraKind(t) || '-').join();
		if (kinds !== 'demo,-,test,tool,-,-') bad.push(`demos and tools told by name: ${kinds}`);
		const g = (o: object) => ({ id: 'r', file: '', name: 'Mother 1+2 (Japan)', title: 'Mother 1+2', size: 1, emu: '', exe: '', ...o }) as any;
		if (shortcutLike(g({}), [], [{ id: 5, name: 'MOTHER 1 + 2' }], {})?.id !== 5) bad.push('a shortcut with the console game’s name is not offered');
		if (shortcutLike(g({}), [g({ shortcut: 5 })], [{ id: 5, name: 'Mother 1+2' }], {})) bad.push('a shortcut of another console game is offered');
		// a linked record beside the real ones for a moment: nothing that updates, moves or removes games may see it
		const recs = importRecords();
		const own = Object.entries(recs).find(([, r]) => r.made && r.store !== 'folder' && copyOf(Number(Object.keys(recs).find((k) => recs[k] === r))));
		if (own) {
			recs['1'] = { ...own[1], made: false, linked: true };
			try {
				if (gameKind(1) !== own[1].store) bad.push('a linked shortcut does not count as its store’s game');
				if (canUninstall(1) || careIdOf(1) || copyOf(1) || cloudStoreOf(1) || passesNoOptions(1)) bad.push('a linked shortcut would be updated or uninstalled like one of ours');
			} finally {
				delete recs['1'];
			}
		}
		return bad.length ? F(bad.join('; '), 'frontend/importer.ts linkOffer / mine / extraKind, consoleGames.ts shortcutLike') : P(`offers by name and start; ${Object.values(recs).filter((r) => r.linked).length} linked; ${own ? 'a linked copy is left alone' : 'no installed store game to try the rest with'}`);
	},
});

register({
	id: 'console.add',
	group: 'achievements',
	title: 'A console game: added with name, options and achievements, and removed without a trace',
	limitMs: 30_000,
	run: async (): Promise<Result> => {
		const bad: string[] = [];
		const g: ConsoleGame = { id: 'c:\\no such\\diag quest (usa).iso', file: DISC, name: 'Diag Quest (USA)', title: 'x', sys: 7, size: 1, emu: 'dolphin', exe: DOL, known: { id: 9001, title: '__gpe_diag__ Quest', icon: '', n: 3, sysName: 'Diag Console', sure: true, unlike: false } };
		const store = () => (globalThis as any).appStore;
		setRetroMock(() => 404);
		let id = 0;
		try {
			id = (await addConsoleGame(g)) >>> 0;
			for (let i = 0; i < 80 && isDressing(g); i++) await wait(150);
			const c = await consoleOf(id);
			if (store()?.GetAppOverviewByAppID?.(id)?.display_name !== '__gpe_diag__ Quest') bad.push('Steam shows another name');
			if (c?.file !== DISC || !c.ends) bad.push('Steam lost the start options: ' + (c?.opts ?? 'none'));
			if (retroLink(id)?.id !== 9001) bad.push('its achievements are not linked');
			if (ownStore(id) !== 'c7' || markOfConsole(16) !== 'c16' || markOfConsole(9999) !== ANY) bad.push('it has the mark of another console: ' + ownStore(id));
			if (!isExcluded(id)) bad.push('its page still looks for a Steam game');
		} catch (e) {
			bad.push(String(e));
		} finally {
			setRetroMock(null);
			if (id) await removeConsoleGame({ ...g, shortcut: id }).catch((e: unknown) => bad.push('not removed: ' + String(e)));
		}
		for (let i = 0; i < 20 && store()?.GetAppOverviewByAppID?.(id); i++) await wait(150);
		if (id && (store()?.GetAppOverviewByAppID?.(id) || retroLink(id) || ownStore(id) || isExcluded(id) || importRecords()[String(id)])) bad.push('something of it is left after removing it');
		return bad.length ? F(bad.join('; '), 'frontend/consoleGames.ts, importer.ts addGame / undoImport') : P('a made-up game went in complete and out again');
	},
});

register({
	id: 'console.found',
	group: 'achievements',
	title: 'Your console games can start',
	run: async (): Promise<Result> => {
		const l = await lookForGames();
		if (!l.ok) return F(l.error ?? 'could not look', 'backend/console.lua look');
		const gone: string[] = [];
		const open: string[] = [];
		for (const [id, r] of Object.entries(importRecords())) {
			const a = (globalThis as any).appStore?.GetAppOverviewByAppID?.(Number(id));
			if (r.store !== 'console' || !a) continue;
			const c = await consoleOf(Number(id));
			if (!c || !asJson<{ ok: boolean }>(await backend.console_file(c.exe, c.file)).ok) gone.push(r.title ?? id);
			else if (!c.ends) open.push(r.title ?? id);
		}
		const data = { programs: l.programs.map((p) => `${p.id}, ${p.folders.length} folder(s)`), games: l.games.length, inSteam: l.games.filter((x) => x.shortcut).length };
		// the pictures of a game come through the backend, which only asks servers it knows
		const r = asJson<{ ok: boolean; error?: string }>(await backend.art_fetch(breaks.console ? 'https://example.org/x.png' : 'https://media.retroachievements.org/Images/000001.png'));
		if (!r.ok && /not allowed/i.test(r.error ?? '')) return F('the pictures of console games are refused: ' + r.error, 'backend/artwork.lua');
		if (gone.length) return W(`the game file of ${gone.join(', ')} is not where the shortcut looks`, 'moved or deleted: remove it and add it again (Settings > Console games)', data);
		if (open.length) return W(`${open.join(', ')}: the emulator stays open after the game`, 'Settings > Console games > Finish setup', data);
		return l.programs.length ? P(`${l.programs.length} emulator(s), ${l.games.length} game(s), ${data.inSteam} in Steam`, data) : I('no emulator found on this PC');
	},
});

/** The test shortcut is linked to a made-up itch.io game and let go again. Break: `linkcol`. */
register({
	id: 'games.linkcol',
	group: 'game page',
	title: 'A shortcut linked to a store joins that store’s collection, and leaves it when it is unlinked',
	limitMs: 20_000,
	run: async (c) => {
		if (!getImportCollections()) return S('collections per store are switched off');
		const id = await c.throwaway();
		if (!id) return S('the test shortcut could not be made');
		const inIt = (col?: string): boolean => !!col && !!(globalThis as any).collectionStore?.GetCollection?.(col)?.allApps?.some((a: any) => a.appid === id);
		let col: string | undefined;
		let joined = false;
		try {
			await linkStore(id, { store: 'itch', id: 'gpe-diag', title: 'Test', installed: true });
			col = importRecords()[String(id)]?.collection;
			joined = inIt(col);
		} finally {
			await unlinkStore(id);
		}
		if (!joined) return F('it is linked, but not in the collection', 'frontend/importer.ts linkStore, intoCollection', { col: !!col });
		return inIt(col) || importRecords()[String(id)] ? F('unlinked, but still in the collection', 'frontend/importer.ts unlinkStore, removeFromCollection') : P('joined and left');
	},
});

/** Types a name in Add Games and only looks. Break: `addname`. */
register({
	id: 'games.byname',
	group: 'settings window',
	title: 'The search of Add Games finds any game on Steam, and each game once',
	limitMs: 45_000,
	run: async () => {
		const key = (t: string): string => t.toLowerCase();
		const got = newOnes([{ appid: 1, name: 'One™' }, { appid: 2, name: 'Two' }, { appid: 3, name: 'Three' }, { appid: 1, name: 'One' }, { appid: 0, name: 'x' }], [{ title: 'two' }, { title: 'Drei', steam: 3 }], key, () => undefined);
		if (got.length !== 1 || got[0].x.title !== 'One' || got[0].x.steam !== 1) return F('a game that is listed already is offered again, or one is missing', 'frontend/addByName.ts newOnes', { got: got.length });
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const doc = getLibraryDocument();
		const until = async (f: () => unknown, ms: number): Promise<boolean> => {
			for (let t = 0; t < ms; t += 100) {
				if (f()) return true;
				await new Promise((r) => setTimeout(r, 100));
			}
			return false;
		};
		w.__gpeSettings.open('lib.add');
		try {
			if (!(await until(() => doc.querySelector('.gwj[data-gpe-add=ready]'), 25_000))) return W('the games were not read in time', 'frontend/addGames.tsx useItems');
			const box = doc.querySelector<HTMLInputElement>('.gwj .gwy-q')!;
			const view = doc.defaultView as any;
			Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value')!.set!.call(box, '400'); // Portal's AppID
			box.dispatchEvent(new view.Event('input', { bubbles: true }));
			const there = await until(() => doc.querySelector('.gwj-row[data-k="folder:steam:400"]') ?? [...doc.querySelectorAll('.gwj-row b')].some((b) => b.textContent === 'Portal'), 8000);
			if (there) return P('a game that is not here was found by its AppID');
			return (await getAppInfo(400))?.ok ? F('Steam knows the game, the list does not show it', 'frontend/addByName.ts useSteamHits') : W('Steam gave no game for an AppID (offline?)', 'frontend/matchStore.ts getAppInfo');
		} finally {
			w.__gpeSettings.close();
		}
	},
});

/** The question with a made-up game; its answers go nowhere. Break: `launchask`. */
register({
	id: 'launch.ask',
	group: 'games',
	title: 'The launch fix asks before its first time and takes both answers',
	run: async () => {
		const doc = getLibraryDocument();
		const find = (): Element | null => doc.querySelector('.gpe-emu-page-host:not(.leaving) .gpe-launchask');
		if (doc.querySelector('.gpe-emu-page-host:not(.leaving)')) return S('another window is open');
		const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
		const press = async (name: string): Promise<void> => {
			[...(find()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name)?.click();
			await wait(250);
		};
		const where = 'frontend/launchFix.ts offerWith, frontend/launchAsk.tsx';
		const got: string[] = [];
		try {
			for (const name of ['I Closed It', 'Fix It']) {
				const before = got.length;
				offerWith('Diagnostics', async (a) => (got.push(a), ''));
				await wait(250);
				if (got.length !== before) return F('it was put in before there was an answer', where);
				if (!find()) return W('the question did not show (Big Picture?)', where);
				await press(name);
				if (name === 'I Closed It' && find()) return F('the question stays after "I Closed It"', where);
			}
			const end = find()?.querySelector('h1')?.textContent;
			await press('OK');
			return got.join() === 'mine,fix' && end === 'Start it again' && !find() ? P('asked twice, both answers arrived') : F('an answer got lost', where, { got, end });
		} finally {
			(find()?.querySelector('.gi-x') as HTMLElement | null)?.click();
		}
	},
});

/** Steam counts the time of some shortcuts itself; somebody who installs this plugin keeps those hours. Only reads. Break: `steamtime`. */
register({
	id: 'playtime.steam',
	group: 'library',
	title: 'A non-Steam game never shows less time than Steam counted for it',
	limitMs: 20_000,
	run: async () => {
		const G = globalThis as any;
		const games = [...(G.appStore?.allApps ?? [])].filter((a: any) => a.app_type === 1073741824).sort((a: any, b: any) => (b.rt_last_time_played || 0) - (a.rt_last_time_played || 0)).slice(0, 25);
		const less: string[] = [];
		let seen = 0;
		for (const a of games) {
			const min = await new Promise<number>((done) => {
				const t = setTimeout(() => done(0), 1500);
				const h = G.SteamClient?.Apps?.RegisterForAppDetails?.(a.appid, (d: any): void => (clearTimeout(t), setTimeout(() => h?.unregister?.(), 0), done(d?.nPlaytimeForever ?? 0)));
			});
			if (!min || playtimeSummary(a.appid)?.h) continue;
			seen++;
			const shown = breaks.steamtime ? 0 : Number(a.minutes_playtime_forever) || 0;
			if (shown + 15 < min) less.push(`${shown} instead of ${min} minutes`); // Steam writes its file now and then, not at once
		}
		return less.length ? F(`${less.length} of ${seen} games: ${less[0]}`, 'backend/playtime.lua steam_now, join') : seen ? P(`${seen} games`) : I('Steam counted no time for a non-Steam game here');
	},
});

/** Break: `noname`. */
register({
	id: 'page.names',
	group: 'game pages',
	title: 'Our boxes carry the section name Steam gives its own, for themes that sort the page by it',
	run: () => {
		const hosts = [...getLibraryDocument().querySelectorAll('.gpe-host:is([data-gpe-ach], [data-gpe-news], [data-gpe-friends])')];
		if (!hosts.length) return S('no non-Steam game page is open');
		const nameOf = (e: Element): unknown => {
			let f: any = (e as any)[Object.keys(e).find((k) => k.startsWith('__reactFiber$')) ?? ''];
			for (let i = 0; f && i < 6; i++, f = f.return) if (typeof f.memoizedProps?.name === 'string') return f.memoizedProps.name;
			return undefined;
		};
		const bare = hosts.filter((h) => !nameOf(h)).length;
		return bare ? F(`${bare} of ${hosts.length} boxes have no name`, 'frontend/dom.ts nameSection') : P(hosts.map(nameOf).join(', '));
	},
});

/** Break: `friendagain`. Asks the way Steam asks before a pop-up; none is shown. */
register({
	id: 'notif.friends',
	group: 'notifications',
	title: 'With "Limit friend pop-ups" a friend who comes online again within the hour makes no second pop-up, also after a reload',
	run: () => {
		const store = (globalThis as any).NotificationStore;
		const where = 'frontend/friendToasts.ts';
		if (!store?.BIsToastRateLimited) return F('Steam has no BIsToastRateLimited any more: the switch does nothing', where);
		const ask = (who: string, kind = 4): boolean => store.BIsToastRateLimited(kind, who, -5); // -5: Steam's own 10 seconds never hold it back
		const kept = getFriendsSeen();
		const tidy = (): void => {
			setFriendsSeen(kept ?? '[]');
			for (const k of [4, 8]) for (const w of ['gpe-a', 'gpe-b']) (store.m_mapToastLastShown?.get?.(k)?.delete(w), store.__gpeSeen?.delete(`${k}:${w}`));
		};
		try {
			applyFriendsOnce(true);
			const on = [ask('gpe-a'), ask('gpe-a'), ask('gpe-b'), ask('gpe-a', 8), ask('gpe-a', 8)].map(Number).join('');
			applyFriendsOnce(false);
			const off = [ask('gpe-a'), ask('gpe-a')].map(Number).join('');
			if (on !== '01000') return F(`held back with the switch on: ${on} instead of 01000`, where);
			if (off !== '00') return F('switched off it still holds pop-ups back', where);
			const seen = new Map<string, number>();
			const at = [0, 30, 50, 80].map((min) => Number(seenLately(seen, 'x', min * 60_000))).join('');
			const after = [loadSeen('[["4:x",1000]]', 30 * 60_000).size, loadSeen('[["4:x",1000]]', 90 * 60_000).size, loadSeen('no', 0).size].join('');
			if (after !== '100') return F(`after a reload the times are not known: ${after} instead of 100`, where);
			return at === '0110' ? P(getFriendsOnce() ? 'on' : 'works, and is off') : F(`after 0, 30, 50 and 80 minutes: ${at} instead of 0110`, where);
		} finally {
			applyFriendsOnce();
			tidy();
		}
	},
});

/** Break: `pickown`. */
register({
	id: 'ui.aboutsearch',
	group: 'settings window',
	title: 'About finds every game of the library by its words, and wears a picked Steam game',
	limitMs: 15_000,
	run: async () => {
		const where = 'frontend/aboutPage.tsx, exampleGame.ts libraryGames';
		if (!nameHas('Halo: The Master Chief Collection', 'Halo: Master Chief Collection') || !nameHas('Pok\u00e9mon\u2122', 'pokemon') || !nameHas('S.T.A.L.K.E.R. 2', 'stalker') || nameHas('Halo Infinite', 'halo wars')) return F('words are compared wrongly', 'frontend/plainText.ts nameHas');
		const steam = ((globalThis as any).appStore?.allApps ?? []).find((a: any) => a.app_type === 1 && a.library_capsule_filename);
		if (!steam) return S('no Steam game in the library');
		if (!libraryGames().some((g) => g.appid === steam.appid)) return F('Steam games are not in the list', where);
		const before = getPick();
		try {
			setPick(steam.appid);
			await choose();
			if (artGameNow() !== steam.appid && !influenceArt.get()) return F('the window does not wear the Steam game that was picked', where);
			return P(`${libraryGames().length} games`);
		} finally {
			setPick(before);
		}
	},
});

register({
	id: 'art.pick',
	group: 'settings window',
	title: 'Optimize Artwork lists the games, each with its own button',
	limitMs: 15_000,
	run: async () => {
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const d = getLibraryDocument();
		const two = gamesWithPictures().slice(0, 2);
		if (two.length < 2) return S('fewer than two games with pictures');
		const made = (appid: number, slot: string, mb: number) => ({ appid, slot, file: `${appid}${slot}.png`, size: mb * 1048576 });
		try {
			w.__gpeSettings.open('art.art');
			await new Promise((r) => setTimeout(r, 900));
			await w.__gpeBigArt.optimize([made(two[0].appid, 'hero', 20), made(two[1].appid, 'hero', 30), made(two[1].appid, 'capsule', 16)], []); // only the list: nothing is optimized
			openSub('big');
			await new Promise((r) => setTimeout(r, 700));
			const rows = [...d.querySelectorAll<HTMLElement>('.ovt-list.big .ovt-g')];
			const said = rows.map((r) => r.querySelector('b + span')?.textContent).join('; ');
			if (rows.length !== 2 || rows.some((r) => r.querySelector('button')?.textContent !== 'Optimize')) return F(`${rows.length} rows: ${said}`, 'frontend/bigArtPage.tsx');
			if (said !== 'Header and cover, 46 MB; Header, 20 MB') return F(said, 'frontend/heavyArt.ts heavyGames');
			return P(said);
		} finally {
			openSub('');
			w.__gpeSettings.close?.();
			await w.__gpeBigArt.look();
		}
	},
});
