import { asJson } from '../../bridge';
import { kindFrom } from '../../gameType';
import { importRecords, lastImportScan } from '../../importer';
import { splitStore } from '../../launchOptions';
import { getXboxLayer } from '../../prefs';
import { lastXbox, readProduct, startWhy, XBOX_WHY, xboxIdIn, xboxPage, xboxRefresh, xboxWhy, overlayKey } from '../../xbox';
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
		id: 'xbox.overlay',
		group: 'stores',
		title: "Xbox: Steam's overlay above the games",
		limitMs: 30_000,
		run: async () => {
			const s = asJson<{ ok: boolean; on?: number; key?: number; mod?: number; layer?: string; last?: string }>(await backend.xbox_layer_state(true));
			const k = breaks.xbox ? { key: 0, mod: 0 } : overlayKey();
			const facts = { ...s, steam: k };
			if (!s.ok || !s.layer) return F('the starter gave no answer', 'gpe_store.exe layer (backend/xbox_layer.lua)', facts);
			if (s.on !== (getXboxLayer() ? 1 : 0) || s.key !== k.key || s.mod !== k.mod) return F('the starter does not know the switch or the shortcut of Steam', 'frontend/xbox.ts syncXboxLayer, xbox-layer.ini', facts);
			if (s.layer !== 'ok') return W(`this PC cannot show it: ${s.layer}`, 'backend/xbox_layer.lua Ready', facts);
			if (!getXboxLayer()) return I('switched off', facts);
			if (/did not open|not possible|ended:|belongs to another/.test(s.last ?? '')) return W('it did not work in the last Xbox game', 'xbox-layer.txt in the report data', facts);
			return P('can be shown, shortcut as in Steam', facts);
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
