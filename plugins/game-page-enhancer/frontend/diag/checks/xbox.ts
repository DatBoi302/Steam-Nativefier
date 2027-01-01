import { asJson } from '../../bridge';
import { kindFrom } from '../../gameType';
import { importRecords, lastImportScan } from '../../importer';
import { splitStore } from '../../launchOptions';
import { getOverlayFor, OVERLAY_STORES } from '../../prefs';
import { overlayStep, readOverlay } from '../../steamOverlay';
import { lastXbox, readProduct, startWhy, XBOX_WHY, xboxIdIn, xboxPage, xboxRefresh, xboxWhy, overlayKey } from '../../xbox';
import { accountsNow } from '../../accounts';
import { hasXboxList, isXboxGame, parseXbox, readKnown, refreshXbox, setXboxMock, small, xboxData } from '../../xboxLive';
import { buildLinks } from '../../libraryLinks';
import { entriesWithoutIcon } from '../../menuItems';
import { breaks } from '../breaks';
import { register } from '../runner';
import { F, I, P, W } from '../types';

type Probe = { done: boolean; copy?: string; home?: number; cli?: boolean; queue?: boolean; answers?: boolean; stuck?: number; store?: boolean; services?: boolean; app?: boolean };

register(
	{
		id: 'xbox.windows',
		group: 'stores',
		title: 'Xbox: Windows answers, nothing is stuck in its queue, saves are copied before a game is removed',
		limitMs: 45_000,
		run: async () => {
			const s = asJson<{ ok: boolean; error?: string }>(await backend.xbox_probe_start(breaks.xbox === true));
			if (!s.ok) return F('its helper could not be made: ' + (s.error ?? '?'), 'backend/xbox.lua helper(): the C# compiler, C:/Windows/System32/WinMetadata');
			let r: Probe = { done: false };
			for (const end = Date.now() + 25_000; !r.done && Date.now() < end; ) {
				await new Promise((x) => setTimeout(x, 250));
				r = asJson<Probe>(await backend.xbox_probe());
			}
			if (!r.done) return F('its helper gave no answer', 'gpe_xbox.exe probe (backend/xbox.lua)');
			const start = asJson<{ result?: string }>(await backend.xbox_last_start());
			const facts = { ...r, last_install: lastXbox(), last_start: start.result ?? 'none', game_pass: 'built, never tried with a subscription' };
			if (r.copy) return F('a save could be lost on uninstalling: ' + r.copy, 'gpe_xbox.exe KeepFrom, TryCopy (backend/xbox.lua)', facts);
			const read = await xboxRefresh(false, 12_000);
			if (!read) return F('what Windows has installed could not be read', 'gpe_xbox.exe list (backend/xbox.lua refresh, fresh)', facts);
			if (!r.store) return I('this Windows has no Microsoft Store: Xbox games cannot be installed here', facts);
			if (!r.cli && !r.queue) return F('neither the Store command line nor its queue can be used', 'backend/xbox.lua StoreExe, Queue', facts);
			if (r.stuck) return W(`${r.stuck} failed download(s) stand in the Microsoft Store and can block a new try`, 'Microsoft Store > Downloads', facts);
			if (r.cli && !r.answers) return W('the Microsoft Store does not answer', 'store.exe show (backend/xbox.lua Probe)', facts);
			if (r.answers && r.home !== 200) return W(`the shop's start page ${r.home ? 'is gone (' + r.home + ')' : 'does not answer'}`, 'frontend/xbox.ts XBOX_HOME', facts);
			return P(`${lastImportScan()?.games.filter((x) => x.store === 'xbox' && x.installed).length ?? 0} installed, ${Object.values(importRecords()).filter((x) => x.store === 'xbox').length} added`, facts);
		},
	},
	{
		id: 'xbox.achievements',
		group: 'achievements',
		title: 'Xbox: achievements are read right, and the signed-in account gets an answer',
		limitMs: 60_000,
		run: async () => {
			const bad: string[] = [];
			const want = (ok: boolean, what: string): void => void (ok || bad.push(what));
			const row = (id: string, state: string, more: object = {}) => ({ id, name: 'A' + id, progressState: state, isSecret: false, description: 'done', lockedDescription: 'do it', achievementType: 'Persistent', progression: { requirements: [{ current: '7', target: '20' }], timeUnlocked: '0001-01-01T00:00:00.0000000Z' }, ...more });
			const l = parseXbox({ achievements: [row('1', 'NotStarted', { isSecret: true }), row('2', 'InProgress'), row('3', 'Achieved', { progression: { requirements: [], timeUnlocked: '2021-12-30T18:58:38.0470000Z' } }), row('4', 'NotStarted', { isRevoked: true }), row('5', 'Achieved', { achievementType: 'Challenge' })] });
			want(l?.map((a) => a.id).join() === '3,1,2', 'the order is wrong, or a removed one is shown');
			want(l?.[0].earned === true && l[0].time === 1640890718 && l[0].desc === 'done', 'an unlock or its time is lost');
			want(l?.[1].hidden === true && l[1].time === undefined && l[1].desc === 'do it', 'a hidden one is not hidden, or "never" is read as a date');
			want(l?.[2].progress?.cur === 7 && l[2].progress.max === 20, 'the progress is lost');
			for (const x of [null, [], 'x', {}, { achievements: null }]) want(parseXbox(x) === null, `${JSON.stringify(x)} is taken for a list`);
			want(!!small('http://images-eds.xboxlive.com/image?url=a')?.match(/^https:.*w=200/), 'pictures are asked for at full size');
			want(Object.keys(readKnown('{"1":{"id":"A","title":"5","n":2},"2":{"title":"x"},"y":3}')).join() === '1' && !Object.keys(readKnown('{dam')).length, 'damaged notes about games are not left out');
			const p = asJson<{ ok: boolean; got?: { ids: string; addons: string; dlc: boolean; pc: string; console: boolean; bundle: boolean; app: boolean; broken: boolean }; error?: string; lost?: string }>(await backend.xbox_live_probe(breaks.xboxloose));
			want(p.got?.ids === '9DIAGOWNED01 9DIAGOWNED02', 'the list of owned games is not only what was bought: ' + (p.error ?? p.got?.ids));
			want(p.got?.pc === 'https://a/b' && !p.got.console && !p.got.bundle && !p.got.app && !p.got.broken, 'a game for consoles only, a bundle or a program is offered: ' + JSON.stringify(p.got ?? p.error));
			want(p.got?.addons === '9DIAGADDON01' && !!p.got.dlc, 'the add-ons that are owned are misread: ' + (p.error ?? p.got?.addons));
			want(p.lost === '', `the list of games of ${p.lost ?? '?'} is not kept on disk (backend/owned.lua kept)`);
			// a made-up unlock while a game with a short and one with a long list runs, on a game of the library; nothing is kept
			const id = Object.keys(importRecords()).map(Number).find((x) => isXboxGame(x) && hasXboxList(x));
			if (id) {
				for (const size of [3, 150]) {
					let open = 1;
					let lists = 0;
					try {
						setXboxMock((_t, what) => {
							if (what === 'count') return { titles: [{ achievement: { currentAchievements: open } }] };
							lists++;
							return { achievements: Array.from({ length: size }, (_, i) => row(String(i + 1), i < open ? 'Achieved' : 'NotStarted', i < open ? { progression: { requirements: [], timeUnlocked: `2026-01-0${i + 1}T00:00:00Z` } } : {})) };
						});
						await refreshXbox(id);
						await refreshXbox(id); // a long list: from here on its count is known
						const before = lists;
						want(!(await refreshXbox(id)), `${size}: news without an unlock`);
						want(size < 100 || lists === before, 'a long list is asked for again without an unlock');
						open = 2;
						want(await refreshXbox(id), `${size}: an unlock is not noticed`);
						want((await xboxData(id)).earned === (breaks.xbox ? 0 : 2), `${size}: the unlock is not in the list`);
					} finally {
						setXboxMock(null);
					}
				}
			}
			if (bad.length) return F(bad.join('; '), 'frontend/xboxLive.ts parseXbox, look, backend/xboxlive.lua read_entitlements, read_product', { bad });
			const a = (await accountsNow())?.xbox;
			if (!a?.signedIn) return a?.needsSignIn ? W('Microsoft ended the sign-in: sign in again', 'Settings > Stores > Accounts') : P('read right; nobody is signed in to Xbox, so Xbox itself was not asked');
			// a free game of the Store (QUTAS67): asked for its list, nothing is kept
			const t = Date.now();
			const r = asJson<{ ok: boolean; data?: unknown; error?: string }>(await backend.xbox_achievements('1903125787', 'all', '', 'en-US'));
			const facts = { answer: r.error ?? 'ok', ms: Date.now() - t, count: parseXbox(r.data)?.length, played_with: id ?? 'no Xbox game with achievements in Steam' };
			const icon = parseXbox(r.data)?.[0]?.icon;
			const seen = !icon || (await new Promise<boolean>((done) => {
				const i = new Image();
				i.onload = () => done(true);
				i.onerror = () => done(false);
				i.src = icon;
			}));
			if (!seen) return F('Xbox refuses the size the pictures are asked in: they stay blank', 'frontend/xboxLive.ts small', { ...facts, icon });
			if (r.error === 'offline') return W('Xbox could not be reached', 'achievements.xboxlive.com', facts);
			return r.ok && parseXbox(r.data) ? P('read right, and Xbox answers the signed-in account', facts) : F('Xbox refuses the signed-in account', 'backend/xboxlive.lua enter, ask', facts);
		},
	},
	{
		id: 'xbox.overlay',
		group: 'stores',
		title: "Xbox: Steam's overlay above the games",
		limitMs: 30_000,
		run: async () => {
			const s = asJson<{ ok: boolean; on?: number; key?: number; mod?: number; layer?: string; last?: string }>(await backend.xbox_layer_state(true));
			const k = breaks.xbox ? { key: 0, mod: 0 } : overlayKey();
			const facts = { ...s, steam: k };
			if (!s.ok || !s.layer) return F('the starter gave no answer', 'gpe_store.exe layer (backend/xbox_layer.lua)', facts);
			if (s.on !== 1 || s.key !== k.key || s.mod !== k.mod) return F('the starter does not know the shortcut of Steam', 'frontend/xbox.ts syncXboxLayer, xbox-layer.ini', facts);
			if (s.layer !== 'ok') return W(`this PC cannot show it: ${s.layer}`, 'backend/xbox_layer.lua Ready', facts);
			if (!getOverlayFor('xbox')) return I('switched off', facts);
			if (/did not open|not possible|ended:|belongs to another/.test(s.last ?? '')) return W('it did not work in the last Xbox game', 'xbox-layer.txt in the report data', facts);
			return P('can be shown, shortcut as in Steam', facts);
		},
	},
	{
		id: 'stores.overlay',
		group: 'stores',
		title: "Steam's overlay: the default of a store reaches Steam's own switch, one the user set stays",
		limitMs: 30_000,
		run: async () => {
			const bad: string[] = [];
			const is = (what: string, got: string, want: string): void => void (got !== want && bad.push(`${what}: ${got}`));
			is('switched off for a store', overlayStep(true, true, false), 'flip');
			is('switched on again', overlayStep(false, false, true), 'flip');
			is('already so', overlayStep(true, true, true), 'leave');
			is('off in Properties, store off', overlayStep(false, true, false), 'theirs');
			is('then the store on again', overlayStep(false, false, true, false), 'theirs');
			is('on in Properties, store off to on', overlayStep(true, false, true), 'theirs');
			if (bad.length) return F(bad.join('; '), 'frontend/steamOverlay.ts overlayStep');
			const seen = { on: 0, off: 0, silent: 0 };
			await Promise.all(Object.entries(importRecords()).filter(([, r]) => (OVERLAY_STORES as readonly string[]).includes(r.store)).slice(0, 60).map(async ([k]) => {
				const v = await readOverlay(Number(k));
				seen[v === undefined ? 'silent' : v ? 'on' : 'off']++;
			}));
			const facts = { ...seen, defaults: Object.fromEntries(OVERLAY_STORES.map((s) => [s, getOverlayFor(s)])) };
			if (seen.silent && !seen.on && !seen.off) return F('Steam does not say whether a game has the overlay', 'frontend/steamOverlay.ts readOverlay', facts);
			return P(`${seen.on} game(s) with it, ${seen.off} without`, facts);
		},
	},
	{
		id: 'xbox.rules',
		group: 'stores',
		title: 'Xbox: store pages, products and refusals are read right; Xbox only when added',
		run: () => {
			const bad: string[] = [];
			const is = (what: string, got: unknown, want: unknown): void => void (JSON.stringify(got) !== JSON.stringify(want) && bad.push(`${what}: ${JSON.stringify(got)}`));
			is('xbox.com page', xboxIdIn('https://www.xbox.com/en-US/games/store/grounded/9pjthrnvh62h?x=1'), '9PJTHRNVH62H');
			is('Microsoft page', xboxIdIn(xboxPage('9PJTHRNVH62H')), '9PJTHRNVH62H');
			is('another page', xboxIdIn('https://www.xbox.com/en-US/games/store'), undefined);
			is('another site', xboxIdIn('https://example.com/detail/9PJTHRNVH62H'), undefined);
			const pack = (os: string) => ({ PackageFamilyName: 'A.B_1234567890abc', MaxDownloadSizeInBytes: 5, PlatformDependencies: [{ PlatformName: os }] });
			const sku = (os: string, price: number) => [{ Sku: { Properties: { Packages: [pack(os)] } }, Availabilities: [{ Actions: ['Purchase'], OrderManagementData: { Price: { ListPrice: price } } }] }];
			const read = (os: string, price: number) => (({ pc, free, size }) => ({ pc, free, size }))(readProduct({ ProductId: 'X', DisplaySkuAvailabilities: sku(os, price) }));
			is('a free PC game', read('Windows.Desktop', 0), { pc: true, free: true, size: 5 });
			is('a console game with a price', read('Windows.Xbox', 10), { pc: false, free: false, size: 0 });
			for (const k of Object.keys(XBOX_WHY)) is(`words for ${k}`, xboxWhy(k), XBOX_WHY[k]);
			if (!/0x80070001/.test(xboxWhy('failed 0x80070001')) || /^failed/i.test(xboxWhy('failed 0x80070001'))) bad.push('an unknown code of Windows is not explained');
			if (!/licen[cs]e/i.test(startWhy('0x803F8001') ?? '')) bad.push('a start without a licence is not explained');
			is('a good start', startWhy('ok'), undefined);
			is('links of a matched store game', buildLinks(1, undefined, { label: 'GOG Store', httpUrl: 'https://www.gog.com' }).slice(0, 2).map((l) => l.label), ['GOG Store', 'Store Page']);
			is('menu entries without a picture', entriesWithoutIcon(), []);
			const t = readProduct({ ProductId: 'X', LocalizedProperties: [{ ProductDescription: 'A\r\n\n\n\nB', Images: [{ ImagePurpose: 'Screenshot', Uri: '//a/1' }] }], MarketProperties: [{ OriginalReleaseDate: '2799-12-31T00:00:00Z' }], Properties: { Category: 'Racing', Categories: ['Racing', 'Other'], Attributes: [{ Name: 'XPA' }, { Name: 'Broadcast' }] } }).text;
			is('the words of a store page', [t.about, t.shots, t.released ?? null, t.genres, t.tags], ['A\n\nB', ['https://a/1'], null, ['Racing'], ['Xbox Play Anywhere']]);
			is('added', kindFrom({ 4000000001: { store: 'xbox', made: true } }, 4000000001), 'xbox');
			is('not added', kindFrom({}, 4000000001), 'standalone');
			is('launch options', splitStore('xbox 9PJTHRNVH62H launch A.B_1234567890abc -- -windowed'), { head: 'xbox 9PJTHRNVH62H launch A.B_1234567890abc', user: '-windowed' });
			return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/xbox.ts, gameType.ts kindFrom, launchOptions.ts splitStore', { bad }) : P('all as it should be');
		},
	},
);
