import { isLive } from '../../cloudSaves';
import { probeCloud } from '../cloudProbe';
import { probeGameFiles } from '../gameFilesProbe';
import { careState } from '../../storeUpdates';
import { getUpdatesAuto, getUpdatesLook } from '../../prefs';
import { asJson } from '../../bridge';
import { probeSort } from '../../achievementSort';
import { importRecords, lastImportScan } from '../../importer';
import { normalise, PROBE, ringLines } from '../ring';
import { logSince, register } from '../runner';
import { breaks } from '../breaks';
import { makeFigure } from '../../internal/keep/letters';
import { getLibraryDocument } from '../../dom';
import { finishThen, strays } from '../../itchInstall';
import { getSaveCopiesAuto, getSaveCopiesCap } from '../../prefs';
import { lastAutoCopy, saveJob } from '../../saveCopies';
import { getSaveLocations } from '../../saveLocation';
import { menuPlan, probeMenu } from '../../nativeMenu';
import { probeTip } from '../../tooltip';
import { joinStore, readLaunch, splitStore } from '../../launchOptions';
import { F, I, P, S, W } from '../types';
import { shopTarget } from '../../storeAdd';
import { removable } from '../../importer';
import { pickAll, pickNext } from '../../picking';
import { isAboutOpen } from '../../aboutStore';
import { getFeatureOverride, setFeatureOverride } from '../../prefs';

declare const backend: any;

register(
	{
		id: 'set.parse',
		group: 'settings',
		title: 'Saved settings are readable',
		run: () => {
			let keys = 0;
			let bytes = 0;
			const bad: string[] = [];
			try {
				for (let i = 0; i < localStorage.length; i++) {
					const k = localStorage.key(i) ?? '';
					if (!/^gpe/i.test(k)) continue;
					const v = localStorage.getItem(k) ?? '';
					keys++;
					bytes += v.length;
					if (/^[[{]/.test(v)) {
						try {
							JSON.parse(v);
						} catch {
							bad.push(k);
						}
					}
				}
			} catch (e) {
				return F('localStorage could not be read: ' + String(e), 'frontend/prefs.ts read()');
			}
			const data = { keys, kb: Math.round(bytes / 1024), unreadable: bad };
			return bad.length ? W(`${bad.length} saved value(s) do not parse: ${bad.slice(0, 6).join(', ')}`, 'frontend/prefs.ts: the getter for that key', data) : P(`${keys} values, ${data.kb} KB`, data);
		},
	},
	{
		id: 'set.schema',
		group: 'settings',
		title: 'Every settings row reads its value',
		limitMs: 15_000,
		run: async () => {
			const { AREAS } = await import('../../settingsSchema');
			let rows = 0;
			const threw: string[] = [];
			const odd: string[] = [];
			for (const a of AREAS) {
				for (const card of a.tabs.flatMap((t) => t.cards)) {
					for (const row of card.rows ?? []) {
						if (!('bind' in row)) continue;
						rows++;
						for (const kind of ['steam', 'ns'] as const) {
							try {
								const v = (row as any).bind.get(kind);
								const def = (row as any).bind.def;
								if (def !== undefined && v !== undefined && typeof v !== typeof def) odd.push(`${row.id}: ${typeof v} instead of ${typeof def}`);
								if ((row as any).t === 'rng' && typeof v === 'number' && ((row as any).min > v || v > (row as any).max)) odd.push(`${row.id}: ${v} outside ${(row as any).min}..${(row as any).max}`);
							} catch (e) {
								threw.push(`${row.id}: ${String((e as any)?.message ?? e).slice(0, 60)}`);
							}
						}
					}
				}
			}
			const data = { rows, threw, odd };
			if (threw.length) return F(`${threw.length} row(s) threw when read: ${threw.slice(0, 3).join('; ')}`, 'frontend/settingsSchema.tsx: the row; its getter in prefs.ts', data);
			return odd.length ? W(`${odd.length} value(s) of the wrong type or range: ${odd.slice(0, 3).join('; ')}`, 'frontend/prefs.ts getters', data) : P(`${rows} rows read fine`, data);
		},
	},
	{
		id: 'cache.stores',
		group: 'settings',
		title: 'Data files are intact',
		run: async (c) => {
			const h = (await c.env()).health;
			if (!h) return S('the backend did not list its data folder');
			const data = { files: h.files, kb_total: Math.round(h.bytes_total / 1024), corrupt: h.corrupt, tmp_left: h.tmp_left };
			if (h.corrupt?.length) return F(`${h.corrupt.length} data file(s) do not parse: ${h.corrupt.join(', ')}`, 'backend/store.lua load: the file is cut off (a crash during a save) or edited by hand', data);
			return h.tmp_left?.length ? W(`leftover temp file(s) from an interrupted save: ${h.tmp_left.join(', ')}`, 'backend/store.lua save (write then rename)', data) : P(`${h.files} files, ${data.kb_total} KB`, data);
		},
	},
	{
		id: 'cache.sizes',
		group: 'settings',
		title: 'Data folder size',
		run: async (c) => {
			const h = (await c.env()).health;
			if (!h) return S('no data');
			const mb = h.bytes_total / 1048576;
			const data = { data_mb: Math.round(mb), tools_mb: Math.round((h.tools_bytes ?? 0) / 1048576), largest: h.largest };
			return mb > 2048 ? W(`the plugin's own data holds ${(mb / 1024).toFixed(1)} GB (modules not counted)`, 'saved covers, backups and caches in the data folder (backend/paths.lua)', data) : P(`${Math.round(mb)} MB of data, ${data.tools_mb} MB of module programs`, data);
		},
	},
	{
		id: 'perf.rpc',
		group: 'performance',
		title: 'Backend answers quickly',
		run: async () => {
			const t: number[] = [];
			for (let i = 0; i < 5; i++) {
				const t0 = performance.now();
				await backend.diag_last();
				t.push(performance.now() - t0);
			}
			const max = Math.max(...t);
			const data = { max_ms: Math.round(max), median_ms: Math.round([...t].sort((a, b) => a - b)[2]) };
			return max > 800 ? W(`slowest of 5 round trips: ${data.max_ms} ms`, 'frontend/rpcQueue.ts; another plugin or a long backend call may hold the queue', data) : P(`${data.median_ms} ms typical, ${data.max_ms} ms worst`, data);
		},
	},
	{
		id: 'module.list',
		group: 'helpers',
		title: 'Modules',
		run: async () => {
			const r = asJson<any>(await backend.modules_list());
			if (!r?.ok) return F('modules_list failed: ' + (r?.error ?? '?'), 'backend/modules.lua list');
			const mods: any[] = r.modules ?? [];
			const data = { pretend_fresh: !!r.pretend_fresh, modules: mods.map((m) => ({ id: m.id, installed: !!m.installed, version: m.version, mb: m.bytes ? Math.round(m.bytes / 1048576) : 0 })) };
			if (r.pretend_fresh) return I('“Pretend no modules” is ON: every module shows as not installed', data);
			return P(mods.filter((m) => m.installed).map((m) => m.id).join(', ') || 'none installed', data);
		},
	},
	{
		id: 'about.figure',
		group: 'settings window',
		title: 'The figure behind the name in About',
		limitMs: 10_000,
		// drawn on a canvas nobody sees, by hand instead of by the clock: nothing opens on the screen
		run: async () => {
			const at = 'frontend/internal/keep/letters.ts';
			const f = await makeFigure(getLibraryDocument().createElement('canvas'));
			if (!f) return W('no WebGL 2 on this PC: the picture is shown without its letters', at);
			try {
				const go = (s: number) => {
					for (let t = 0; t < s; t += 0.05) f.step(0.05);
				};
				const [w, h] = [1400, 800], stroke = (y: number) => {
					for (let x = 0.35; x <= 0.53; x += 0.01) f.move(w * x, h * y), f.step(0.016);
					f.leave();
				};
				f.size(w, h, 1);
				f.press();
				go(6);
				const s0 = f.state();
				if (s0.error) return F(`WebGL error ${s0.error}`, at);
				if (s0.count < 1500 || s0.sign[0] < 6) return F(`${s0.count} signs of ${s0.sign[0]} px`, `${at} size`, s0);
				stroke(0.3);
				go(0.4);
				const one = f.state().share[1];
				if (one < 0.02) return F('the mouse reveals nothing', `${at} brush`, f.state());
				go(6);
				if (f.state().open.some(Boolean) || f.state().share[1] > 0) return F('what one stroke revealed does not heal', `${at} step`, f.state());
				let n = 0;
				while (!f.state().open[1] && n < 20) stroke(0.15 + 0.07 * (n++ % 10));
				go(5);
				const s = f.state();
				if (!s.open[1] || s.share[1] < 0.95) return F(`not open after ${n} strokes`, `${at} step`, s);
				if (s.open[0] || s.open[2]) return F('one of them opens the others', `${at} step`, s);
				return P(`${s.count} signs of ${s.sign[0]} px, one stroke ${Math.round(one * 100)} %, open after ${n}`, s);
			} finally {
				f.end();
			}
		},
	},
	{
		id: 'web.alive',
		group: 'helpers',
		title: 'The plugin answers while a web request hangs',
		limitMs: 15_000,
		run: async () => {
			const t0 = performance.now();
			let over = 0;
			const hang = Promise.resolve(backend.web_state(breaks.webold ? 'probe-old' : 'probe', 3)).then((r: any) => ((over = performance.now() - t0), asJson<any>(r)));
			await new Promise((r) => setTimeout(r, 300));
			const took: number[] = [];
			while (!over && took.length < 12) {
				const t = performance.now();
				await backend.web_state('', 0);
				took.push(Math.round(performance.now() - t));
			}
			const r = await hang;
			const s = asJson<any>(await backend.web_state('', 0));
			const worst = Math.max(...took);
			const data = { own: s.own, why: s.why, answers_ms: took, request_ms: Math.round(over), jobs: s.jobs, stats: s.stats };
			if (r.answered) return I('the address that never answers did answer: nothing can be said', data);
			if (!s.own) return W('web requests go through Millennium: a slow shop holds the whole plugin up', 'backend/web.lua lib()', data);
			if (worst > 700) return F(`another call waited ${worst} ms for it`, 'backend/jobs.lua', data);
			if (over > 4500) return F(`a request of 3 s took ${Math.round(over)} ms`, 'backend/web.lua one', data);
			return P(`others waited ${worst} ms at most, the request ended after ${(over / 1000).toFixed(1)} s`, data);
		},
	},
	{
		id: 'module.deaf',
		group: 'helpers',
		title: 'Overview while the backend does not answer',
		limitMs: 20_000,
		run: async () => {
			const g = globalThis as any;
			const d = getLibraryDocument();
			const n = (): number => d.querySelectorAll('.gwm-tg').length;
			const said = (): string => d.querySelector('.gwm-msg')?.textContent ?? '';
			const until = async (ok: () => boolean, ms: number): Promise<boolean> => {
				for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok()) return true;
				return ok();
			};
			try {
				g.__gpeRpc.mute('modules_list');
				g.__gpeSettings.open('home.home');
				if (!(await until(() => /not answering/.test(said()), 3000))) return F('the modules are missing and nothing says why', 'frontend/modulesCard.tsx refresh');
				if (![...d.querySelectorAll('.gwm-bar button')].some((b) => b.textContent === 'Restart Steam')) return F('no Restart Steam button', 'frontend/modulesCard.tsx');
				g.__gpeRpc.mute('');
				if (!(await until(() => n() > 1 && !said(), 8000))) return F('the modules do not come back by themselves', 'frontend/modulesCard.tsx refresh');
				return P(`says so, and ${n()} lines came back`);
			} finally {
				g.__gpeRpc.mute('');
				g.__gpeSettings.close();
			}
		},
	},
	{
		id: 'module.legendary',
		group: 'helpers',
		title: 'Epic installs: legendary (optional module)',
		run: async () => {
			const r = asJson<any>(await backend.epic_check());
			if (!r || r.ok === false) return F('epic_check failed', 'backend/epic.lua check');
			const data = { present: !!r.present, version: r.version, config_writable: !!r.writable, games_installed: r.games ?? 0, runs: r.runs ?? null, signed_in: !!r.signedIn };
			if (!r.writable) return F("legendary's config folder cannot be written", 'backend/epic.lua config_dir (<data>/legendary_config)', data);
			if (!r.present) return I('not downloaded (Install on an Epic game offers it); the config folder is writable', data);
			if (!r.runs) return W('legendary is there but did not report its version', 'backend/epic.lua run; is the file blocked by Windows Security?', data);
			return P(`legendary ${r.version} runs; ${r.games ?? 0} game(s) installed through it`, data);
		},
	},
	{
		id: 'epic.move',
		group: 'helpers',
		title: 'Moving a game between here and Epic’s launcher',
		run: async () => {
			const r = asJson<{ bad?: string[]; state?: { launcher?: boolean; open?: boolean }; error?: string }>(await backend.epic_move_probe(breaks.epicmove));
			if (!Array.isArray(r?.bad) && r?.error) return F(r.error, 'backend/epic_move.lua probe');
			const bad = Array.isArray(r?.bad) ? r.bad : [];
			if (bad.length) return F(bad.join('; '), 'backend/epic_move.lua item, backend/epic_launcher.lua without', { bad });
			return P(r?.state?.launcher ? `records right; its launcher is here${r.state.open ? ' and open' : ''}` : 'records right; its launcher is not on this PC, so moving is not offered');
		},
	},
	{
		id: 'epic.launcher',
		group: 'helpers',
		title: 'Games of the Epic Games Launcher are found, by the plugin and by the program that starts them',
		limitMs: 40_000,
		run: async () => {
			const r = asJson<any>(await backend.epic_launcher_check());
			if (!r) return F('no answer', 'backend/epic_launcher.lua check');
			const asked: Array<{ app: string; want: string; got: string }> = [r.helper ?? []].flat();
			if (breaks.epicfind && asked[1]) asked[1].got = 'none';
			const data = { launcher: r.launcher ?? null, installed: r.installed, lines: r.lines, read: r.read, owned: r.owned, details: r.details, asked: asked.length };
			if (r.error) return F(`the check stopped: ${r.error}`, 'backend/epic_launcher.lua, backend/importer.lua launcher (gpe_store.exe)', data);
			const same = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
			const odd = asked.find((x) => !same(String(x.want), String(x.got)));
			if (odd) return F(`the start program looks for a game in the wrong place (${odd.got === 'none' ? 'not found' : odd.got === 'no answer' ? 'no answer' : 'another folder'}): Play would open Epic’s install page`, 'backend/importer.lua EpicNew / EpicOld (C#)', data);
			if (!r.launcher) return S('Epic’s launcher is not on this PC');
			if (r.lines > 0 && r.read < r.lines) return F(`${r.lines - r.read} of ${r.lines} install records of the launcher are in a form we do not know`, 'Epic changed installations.jsonl: backend/epic_launcher.lua installs, backend/importer.lua EpicNew', data);
			if (r.format && r.format !== 1) return W(`the launcher writes install records of form ${r.format}, we know form 1`, 'compare installations.jsonl with backend/epic_launcher.lua', data);
			if (!r.owned) return W('the launcher’s list of owned games is empty', 'nobody signed in there, or Epic changed catalog-cache.json / library-cache.json (backend/epic_launcher.lua)', data);
			return P(`${r.launcher} launcher: ${r.installed} installed, ${r.owned} owned items`, data);
		},
	},
	{
		id: 'module.legendary.start',
		group: 'helpers',
		title: 'An Epic game installed here would start signed in',
		limitMs: 40_000,
		run: async () => {
			const r = breaks.stores ? { signin: 'refused' } : asJson<any>(await backend.epic_try_signin());
			if (r.skipped) return S(r.skipped === 'signedOut' ? 'nobody is signed in to Epic Games' : 'legendary is not downloaded');
			if (r.signin === 'ok') return P('Epic gave the one-time code a game is signed in with (thrown away)');
			if (r.signin === 'offline') return W('Epic could not be reached: a game would start offline', 'the connection, or Epic itself');
			return F(`no sign-in for the game: ${r.signin ?? 'no answer'}${r.error ? ` (${r.error})` : ''}`, 'backend/importer.lua SignIn (gpe_store.exe), backend/epic.lua ready / point (legendary.ini)');
		},
	},
	{
		id: 'downloads.queue',
		group: 'downloads',
		title: 'The download queue of the stores can be read, and nothing in it is stuck',
		run: async () => {
			const all = Object.values(breaks.stores ? { a: { state: 'downloading' }, b: { state: 'downloading' } } : (asJson<Record<string, any>>(await backend.itch_status()) ?? {})).filter((j) => j && typeof j === 'object');
			const data = { jobs: all.map((j) => ({ store: j.store, state: j.state, pct: j.total ? Math.floor((j.done / j.total) * 100) : null, why: j.error ?? null })) };
			const odd = all.filter((j) => !['queued', 'paused', 'downloading', 'unpacking', 'installing', 'removing', 'done', 'error', 'cancelled'].includes(j.state));
			if (odd.length) return F(`a download is in a state nothing handles: ${odd[0].state}`, 'backend/downloads.lua status', data);
			const running = all.filter((j) => ['downloading', 'unpacking', 'installing'].includes(j.state)).length;
			if (running > 1) return F(`${running} downloads run at once: they should wait for each other`, 'backend/downloads.lua pump', data);
			const stopped = all.filter((j) => j.state === 'paused' && j.error && !j.held);
			if (stopped.length) return W(`${stopped.length} stopped by a problem: ${stopped[0].error}`, 'the reason above; Resume tries again', data);
			return P(all.length ? `${all.length} in the queue, ${running} running` : 'empty', data);
		},
	},
	{
		id: 'downloads.stray',
		group: 'downloads',
		title: 'A download whose game was removed is cancelled, and a finished one is only forgotten once its game is set up',
		dev: true,
		run: async () => {
			const where = 'frontend/itchInstall.tsx strays / finishThen';
			const [here, gone] = [4090000021, 4090000022];
			const has = (id: number): boolean => id === here;
			let early: number[] = [];
			for (let i = 0; i < 9; i++) early = early.concat(strays([here, gone], has, false));
			const hits: number[][] = [];
			for (let i = 0; i < 6; i++) hits.push(strays([here, gone], has, true));
			strays([], has, true);
			if (early.length) return F('a download is given up while the library is still loading', where, { early });
			if (hits.flat().join() !== String(gone) || hits[0].length) return F('a download whose game is gone runs on unseen', where, { hits });
			const log: string[] = [];
			await finishThen(gone, async () => void log.push('set up'), async () => log.push('forgotten'));
			if (log.join() !== 'set up,forgotten') return F(`wrong order: ${log.join(', ')}. Steam closed in between would lose the game`, where, { log });
			return P('left alone while loading, cancelled after that; set up first, then forgotten');
		},
	},
	{
		id: 'downloads.drive',
		group: 'downloads',
		title: 'A download to a drive that is not connected waits for it',
		run: async () => {
			const r = breaks.stores ? { away: false, here: false } : asJson<any>(await backend.store_probe_drive());
			if (r?.skipped) return S('every drive letter is in use');
			return r?.away === true && r?.here === false ? P('a missing drive is recognised') : F(r?.away ? 'a connected drive counts as missing: downloads never start' : 'a missing drive is not recognised: a download to it is started again and again', 'backend/downloads.lua away', { away: r?.away, here: r?.here });
		},
	},
	{
		id: 'saves.rules',
		group: 'stores',
		title: 'Cloud saves: what is unclear is asked, only added games are synced, wrong folders are refused',
		limitMs: 60_000,
		run: async () => {
			const r = asJson<{ bad?: string[]; error?: string }>(await backend.cloud_probe(breaks.stores === true));
			if (r?.error || !r?.bad) return W('could not be tried: ' + (r?.error ?? 'no answer'), 'backend/cloudsaves.lua probe, helper()', r ?? {});
			return r.bad.length ? F(`${r.bad.length} rules are not kept, a save could be lost: ${r.bad.slice(0, 4).join('; ')}`, 'gpe_saves.exe Guard / Clean / Decide (backend/cloudsaves.lua), Judge / Tidy / ReadMemo (backend/cloudsync.lua), eligible (same file)', r) : P('all rules are kept');
		},
	},
	{
		id: 'saves.cloud',
		group: 'stores',
		title: 'Cloud status and "Which save?": every state has its words, nothing is preselected, and a game always starts',
		limitMs: 30_000,
		run: async () => {
			const r = await probeCloud();
			if (r.bad.length) return F(r.bad.slice(0, 4).join('; '), 'frontend/cloudSaves.ts beforePlay, hold, after, cloudWhy; frontend/cloudWindows.tsx askView, menuView', r);
			const facts = { ...r, live: isLive() };
			if (isLive() && !((globalThis as any).__gpeCloudStarts && (globalThis as any).__gpeCloudEnds)) return F('cloud saves are on, but nothing watches for a game that starts or ends', 'frontend/cloudSaves.ts startCloudSaves', facts);
			return P(`${r.states} states with their words, ${r.starts} ways to start a game tried; ${isLive() ? 'switched on per game' : 'not switched on in this version'}`, facts);
		},
	},
	{
		id: 'stores.care',
		group: 'stores',
		title: 'Updates, repair and DLC: only for games this plugin installed, never a guess, nothing left half-way',
		limitMs: 30_000,
		run: async () => {
			const r = asJson<{ bad?: string[]; installs?: number; gone?: number; nolist?: number; halves?: number; cut?: number }>(await backend.care_probe(breaks.stores === true));
			const bad = Array.isArray(r?.bad) ? r.bad : r?.bad ? [] : undefined; // (an empty list arrives as {})
			if (!r || !bad) return F('gave no answer', 'backend/care.lua probe', r ?? {});
			if (bad.length) return F(`the rules are not kept: ${bad.slice(0, 4).join('; ')}`, 'backend/care.lua newer, start', r);
			if (r.cut) return W('a question to Epic was cut off (Steam or the PC closed); what it left is cleaned up now', 'backend/epic.lua ask_start, ask_cut', r);
			if (r.halves) return W(`${r.halves} itch.io updates stopped while the old and the new version changed places; Resume puts it right`, 'gpe_fetch.exe Heal (backend/itch.lua), installs.json', r);
			return P(`rules kept; ${r.installs ?? 0} installs noted${r.nolist ? `, ${r.nolist} without a file list (no updates offered)` : ''}`, r);
		},
	},
	{
		id: 'stores.gamefiles',
		group: 'stores',
		title: 'Game files: every state says what is going on, a half-updated game cannot be started, "Update by itself" keeps its rules',
		run: async () => {
			const r = await probeGameFiles();
			if (r.bad.length) return F(r.bad.slice(0, 4).join('; '), 'frontend/gameFiles.tsx careView, frontend/storeUpdates.ts workBlocks, autoPick, statOf; frontend/importer.ts stopStart', r);
			const c = careState();
			const facts = { ...r, look: getUpdatesLook(), auto: getUpdatesAuto(), at: c.at, updates: c.list?.length ?? 0, missed: c.missed };
			if (!(globalThis as any).__gpeCareLook) return F('nothing looks for updates', 'frontend/storeUpdates.ts startStoreUpdates', facts);
			return c.missed?.length ? W(`${c.missed.map((m) => `${m.store}: ${m.why}`).join(', ')}, so its updates are not known`, 'Settings > Stores > Updates', facts) : P(`${r.states} states, all the same height; ${facts.updates} updates known`, facts);
		},
	},
	{
		id: 'saves.copies',
		group: 'stores',
		title: 'Earlier saves: a save is copied, brought back, and never lost when something goes wrong',
		limitMs: 60_000,
		run: async () => {
			const r = asJson<{ bad?: string[]; open?: number; error?: string }>(await backend.save_probe(breaks.stores === true));
			const bad = Array.isArray(r?.bad) ? r.bad : r?.bad ? [] : undefined; // (an empty list arrives as {})
			if (r?.error || !bad) return W('could not be tried: ' + (r?.error ?? 'no answer'), 'backend/savecopies.lua probe, helper()', r ?? {});
			if (bad.length) return F(`a save could be lost: ${bad.slice(0, 4).join('; ')}`, 'gpe_keep.exe Make / Restore / Heal / Guard (backend/savecopies.lua)', r);
			const use = (await saveJob('usage', {})) as unknown as { drive?: boolean; copies?: number; bytes?: number };
			const last = lastAutoCopy();
			Object.assign(r, { auto: getSaveCopiesAuto(), room: getSaveCopiesCap(), drive: use.drive, copies: use.copies, bytes: use.bytes, last: last && { at: last.at, why: last.why, stored: last.stored } });
			if (getSaveCopiesAuto() && !(globalThis as any).__gpeSaveWatch) return F('copies after playing are on, but nothing watches for a game that ends', 'frontend/saveCopies.tsx startSaveCopies', r);
			if (use.drive === false) return W('the drive with the copies of saved games is not connected, so no copies are made', 'Settings > Backups > Saved games', r);
			if (last?.why) return W(`the last automatic copy of a save failed: ${last.why}`, 'frontend/saveCopies.tsx copyAfterPlaying', r);
			return r.open ? W(`${r.open} restores were cut off and could not be finished or undone; the older save is still next to the save folder`, 'backend/savecopies.lua startup, cloudsaves/restores', r) : P('made-up save copied, brought back, another folder’s save taken, a cut-off restore undone, a damaged copy refused, another store’s folder found, an Xbox save put into Xbox’s own list; the size limit and another folder work', r);
		},
	},
	{
		id: 'ui.tips',
		group: 'settings window',
		title: 'Tooltips show all of their lines, everywhere in the plugin',
		run: async () => {
			const bad = probeTip(breaks.layers === true);
			return bad.length ? F(bad.slice(0, 4).join('; '), 'frontend/tooltip.ts isOurs, show', { bad }) : P('every part of the plugin uses our tooltip; a long text shows whole');
		},
	},
	{
		id: 'saves.menu',
		group: 'stores',
		title: '“Open save location” offers folders of the game only',
		run: async () => {
			const ids = Object.entries(importRecords()).filter(([, x]) => x.store === 'epic' || x.store === 'gog').map(([id]) => Number(id)).slice(0, 6);
			const odd: string[] = [];
			let n = 0;
			for (const id of ids) {
				for (const l of breaks.stores ? [{ path: 'your Epic account' }] : await getSaveLocations(id)) {
					n++;
					if (!/^[a-z]:[\\/]/i.test(l.path) || /[\\/]Steam Nativefier([\\/]|$)/i.test(l.path)) odd.push(l.path.replace(/^.*[\\/]([^\\/]+[\\/][^\\/]+)$/, '…/$1'));
				}
			}
			return odd.length ? F(`not a folder of the game: ${odd.slice(0, 3).join(', ')}`, 'frontend/saveLocation.ts getSaveLocations; backend/rpc_functions.lua find_save_locations', { odd }) : P(`${n} folders for ${ids.length} store games`);
		},
	},
	{
		id: 'menu.groups',
		group: 'game page',
		title: 'A game’s menu: Open folder and Artwork are sub-menus, nothing is lost',
		run: async () => {
			const all = ((globalThis as any).appStore?.allApps ?? []) as any[];
			const store = Object.entries(importRecords()).filter(([, x]) => x.made).map(([id]) => Number(id));
			const ids = [...new Set([...store.slice(0, 8), ...all.filter((a) => a.BIsShortcut?.()).slice(0, 4).map((a) => a.appid), ...all.filter((a) => !a.BIsShortcut?.() && a.app_type === 1).slice(0, 4).map((a) => a.appid)])];
			const bad: string[] = [];
			for (const id of ids) {
				const m = probeMenu(id);
				const p = menuPlan(id);
				if (m.top > 2) bad.push(`${id}: ${m.top} lines of ours beside Manage`);
				const folder = p.folders.length ? ['Open folder > Game', ...p.folders.map((e) => `Open folder > ${e.label}`)] : ['Open game folder'];
				const all = [...folder, ...p.art.map((e) => `Artwork > ${e.label}`), ...p.manage.map((e) => e.label), ...p.uninstall.map((e) => e.label)];
				const lost = all.filter((e) => m.names.filter((n) => n === e).length !== 1);
				if (!m.browsed) bad.push(`${id}: Steam’s “Browse local files” is gone and nothing opens the game’s folder`);
				if (lost.length) bad.push(`${id}: not there exactly once: ${lost.join(', ')}`);
				if (p.uninstall.length && m.manage[m.manage.length - 1] !== p.uninstall[0].label) bad.push(`${id}: Uninstall is not the last in Manage`);
			}
			const err = (globalThis as any).__gpeNativeMenu.status().lastError;
			if (err) bad.push(err);
			return bad.length ? F(bad.slice(0, 3).join('; '), 'frontend/nativeMenu.tsx items, manage', { bad }) : P(`${ids.length} games, at most two lines of ours`);
		},
	},
	{
		id: 'ach.copies',
		group: 'achievements',
		title: 'Two copies of one game keep their achievements apart',
		run: async () => {
			const r = asJson<{ bad?: string[]; error?: string }>(await backend.ach_copies_probe(breaks.stores === true));
			if (r?.error) return W('could not be tried: ' + r.error, 'backend/achievements.lua probe_copies', r);
			const bad = Array.isArray(r?.bad) ? r.bad : [];
			return bad.length ? F(bad.join('; '), 'backend/achievements.lua candidates, own_key; rpc_functions.lua ach_options', r) : P('a copy from a store reads its own unlocks only');
		},
	},
	{
		id: 'ach.files',
		group: 'achievements',
		title: 'The unlock files of every emulator are understood, and nothing locked counts as unlocked',
		run: async () => {
			const r = asJson<{ bad?: string[]; tried?: number; error?: string }>(await backend.ach_files_probe(breaks.stores === true));
			const bad = Array.isArray(r?.bad) ? r.bad : [];
			return r?.error || !r?.tried || bad.length ? F(r?.error ?? (bad.slice(0, 4).join('; ') || 'gave no answer'), 'backend/achfiles.lua parse', r ?? {}) : P(`${r.tried} kinds of file read as they should be`);
		},
	},
	{
		id: 'ach.sort',
		group: 'achievements',
		title: 'The library’s sort by achievement percentage knows non-Steam games, and Steam’s own numbers stay',
		run: () => {
			const r = probeSort();
			return r.bad.length ? F(r.bad.join('; '), 'frontend/achievementSort.ts startAchievementSort', r) : P(`five kinds of game sorted right; ${r.known} games read so far`, r);
		},
	},
	{
		id: 'ach.gog',
		group: 'achievements',
		title: 'Unlocks from a GOG account: paired with Steam’s list, never taken back, never mixed between accounts',
		run: async () => {
			const r = asJson<{ bad?: string[]; error?: string }>(await backend.gog_unlocks_probe(breaks.stores === true));
			const bad = Array.isArray(r?.bad) ? r.bad : [];
			if (r?.error || bad.length) return F(r?.error ?? bad.join('; '), 'backend/gogach.lua merge, backend/cloudsaves.lua Unlocks', r);
			return P('ten rules tried on made-up answers, two games at once among them');
		},
	},
	{
		id: 'stores.remove',
		group: 'stores',
		title: 'Removing several games at once takes only those the plugin added',
		run: () => {
			const recs = importRecords();
			const rec = { store: 'gog', id: '1', title: '__gpe_diag__' };
			try {
				recs['1'] = { ...rec, made: true } as any;
				recs['2'] = { ...rec, made: false, linked: true } as any;
				const got = removable([1, 2, 3]);
				return got.join() === '1' ? P('one of three made-up ones') : F(`it would take ${got.length} of three, only one is ours`, 'frontend/importer.ts removable', { got });
			} finally {
				delete recs['1'];
				delete recs['2'];
			}
		},
	},
	{
		id: 'ui.picking',
		group: 'settings',
		title: 'Picked games stay picked when another filter is chosen',
		run: () => {
			const no = { shift: false, ctrl: false };
			const [ctrl, shift] = [{ ...no, ctrl: true }, { ...no, shift: true }];
			const seen = [10, 11, 12, 13];
			const got: Array<[string, number[], number[]]> = [
				['a click', pickNext([1, 2], seen, 11, 2, no), [11]],
				['Ctrl adds', pickNext([1, 2], seen, 11, 2, ctrl), [1, 2, 11]],
				['Ctrl takes away', pickNext([1, 11], seen, 11, 2, ctrl), [1]],
				['Shift, from one in the list', pickNext([1, 10], seen, 12, 10, shift), [1, 10, 11, 12]],
				['Shift, from one outside the list', pickNext([1, 2], seen, 12, 2, shift), [1, 2, 12]],
				['Shift with nothing picked', pickNext([], seen, 12, null, shift), [12]],
				['Ctrl+A', pickAll([1, 11], seen), [1, 10, 11, 12, 13]],
			];
			const wrong = got.filter(([, a, b]) => a.join() !== b.join());
			return wrong.length ? F(wrong.map(([n]) => n).join(', '), 'frontend/picking.tsx pickNext, pickAll', { wrong }) : P(`${got.length} ways to pick`);
		},
	},
	{
		id: 'stores.ownfile',
		group: 'stores',
		title: 'itch.io games hosted elsewhere: the plugin takes the file the user downloaded',
		run: async () => {
			const ask = async (p: string) => asJson<any>(await backend.itch_own_file(p));
			const [exe, ini, gone] = [await ask('C:\\Windows\\explorer.exe'), await ask(breaks.stores ? 'C:\\Windows\\explorer.exe' : 'C:\\Windows\\win.ini'), await ask('C:\\Windows\\gpe-not-there.zip')];
			const none = asJson<any>(await backend.itch_new_files(Math.floor(Date.now() / 1000) + 3600));
			const data = { exe: exe.ok, ini: ini.why, gone: gone.why };
			if (!exe.ok || !(exe.size > 0)) return F('a program is not taken', 'backend/itch.lua own_file', data);
			if (ini.why !== 'kind' || gone.why !== 'gone') return F('a file that is no game download, or not there, is taken', 'backend/itch.lua own_file', data);
			if (!none.ok || (Array.isArray(none.files) && none.files.length)) return F('files from before are offered as new', 'backend/itch.lua new_files', data);
			return P('takes a program, refuses a text file and a missing one', data);
		},
	},
	{
		id: 'page.aboutown',
		group: 'game page',
		title: 'About starts open: a game’s own choice wins over the one for all games',
		run: () => {
			const id = 1;
			const was = getFeatureOverride(id, 'about');
			try {
				const got = (['on', 'off'] as const).map((v) => (setFeatureOverride(id, 'about', v), isAboutOpen(id)));
				return got[0] && !got[1] ? P('on and off are followed') : F('a game’s own choice is ignored', 'frontend/aboutStore.ts isAboutOpen', { got });
			} finally {
				setFeatureOverride(id, 'about', was);
			}
		},
	},
	{
		id: 'stores.address',
		group: 'stores',
		title: 'Add to Steam knows a game’s page in each shop, also its deeper pages',
		run: () => {
			const want: Array<[string, string]> = [
				['https://name.itch.io/game', 'itch game'],
				['https://name.itch.io/game/download/abc-123?x=1', 'itch game'],
				['https://name.itch.io/game/devlog/9/news', 'itch game'],
				['https://name.itch.io/', ''],
				['https://itch.io/games/free', ''],
				['https://www.gog.com/en/game/tyrian_2000', 'gog tyrian_2000'],
				['https://store.epicgames.com/en-US/p/some-game-1a2b3c', 'epic some-game-1a2b3c'],
				['https://store.epicgames.com/en-US/free-games', ''],
			];
			const wrong = want.filter(([u, w]) => {
				const t = shopTarget(breaks.stores ? u + '/x' : u);
				return (t ? `${t.store} ${t.slug}` : '') !== w;
			});
			return wrong.length ? F(wrong.map(([u]) => u).join(', '), 'frontend/storeAdd.ts shopTarget', { wrong }) : P(`${want.length} addresses`);
		},
	},
	{
		id: 'stores.connected',
		group: 'stores',
		title: 'Launchers connected to each other: a game of one never counts as a game of another',
		run: async () => {
			const r = asJson<{ bad?: string[]; error?: string }>(await backend.store_connect_probe(breaks.connected === true));
			const bad = Array.isArray(r?.bad) ? r.bad : [];
			if (bad.length) return F(bad.join('; '), 'backend/galaxy.lua gog_id, backend/stores.lua foreign_folder', r);
			if (r?.error) return S('could not try it: ' + r.error);
			return P('seven made-up entries in Galaxy, four folders in Epic’s list');
		},
	},
	{
		id: 'stores.comet',
		group: 'stores',
		title: 'GOG achievements without Galaxy: Comet is whole, and the launcher knows it and the switch',
		run: async () => {
			const r = asJson<{ bad?: string[]; present?: boolean; direct?: boolean; error?: string }>(await backend.comet_module(breaks.stores ? 'check_loose' : 'check'));
			if (!r || !Array.isArray(r.bad)) return F(r?.error ?? 'no answer', 'backend/comet.lua check', r);
			if (r.bad.length) return F(r.bad.join('; '), 'backend/comet.lua point, check; backend/importer.lua Comet (gpe_store.exe)', r);
			return P(`${r.present ? 'Comet is installed' : 'Comet is not installed'}; GOG games start ${r.direct ? 'without' : 'through'} Galaxy where it knows them`);
		},
	},
	{
		id: 'launch.store',
		group: 'stores',
		title: 'Launch options of store games: the words that start the game stay, yours come behind them',
		run: async () => {
			const split = breaks.stores ? (raw: string) => ({ head: '', user: raw }) : splitStore;
			const cases: [string, string, string][] = [
				['epic app1 launch ns it', 'epic app1 launch ns it', ''],
				['epic app1 launch ns it -- -windowed "a b"', 'epic app1 launch ns it', '-windowed "a b"'],
				['epic app1 launch ns it -windowed', 'epic app1 launch ns it', '-windowed'],
				['epic app1 launch - - -w', 'epic app1 launch - -', '-w'],
				['gog 12 launch "D:\\My Games\\X" -- -w', 'gog 12 launch "D:\\My Games\\X"', '-w'],
				['gog 12 launch', 'gog 12 launch', ''],
				['-epic -launch', '', '-epic -launch'],
			];
			const wrong = cases.filter(([raw, head, user]) => split(raw).head !== head || split(raw).user !== user).map((c) => c[0]);
			if (wrong.length) return F(`${wrong.length} of ${cases.length} made-up lines are taken apart wrongly: ${wrong[0]}`, 'frontend/launchOptions.ts splitStore');
			// the real ones: what we would write back has to name the same game
			let own = 0;
			const lost: string[] = [];
			for (const [id, rec] of Object.entries(importRecords()).filter(([, x]) => x.store === 'epic').slice(0, 40)) {
				const raw = (await readLaunch(Number(id))).options;
				const s = split(raw);
				if (s.user) own++;
				const back = split(joinStore(s.head, s.user));
				if (!s.head.toLowerCase().startsWith(`epic ${String(rec.app ?? rec.id).toLowerCase()} `) || back.head !== s.head || back.user !== s.user) lost.push(id);
			}
			return lost.length ? W(`${lost.length} Epic shortcut(s) no longer say which game to start`, 'the shortcut’s launch options; frontend/launchOptions.ts joinStore', { lost }) : P(`every Epic shortcut names its game; ${own} have options of their own`);
		},
	},
	{
		id: 'uninstall.tidy',
		group: 'downloads',
		title: 'An uninstall leaves no empty folder, and never touches a saved game',
		run: async () => {
			const r = breaks.stores ? { empty: true, saves: true, save: true } : asJson<any>(await backend.store_probe_tidy());
			if (r?.saves !== true || r?.save !== true) return F('a folder with a saved game in it was removed', 'backend/epic.lua tidy', r ?? {});
			return r.empty === false ? P('the empty one is gone, the saved game stayed') : F('a folder with nothing but our note stays behind', 'backend/epic.lua tidy', r);
		},
	},
	{
		id: 'module.legendary.sha',
		group: 'helpers',
		title: 'legendary matches its pinned checksum',
		limitMs: 30_000,
		run: async () => {
			const r = asJson<any>(await backend.epic_audit());
			if (r.sha === 'missing') return I('legendary is not downloaded');
			return r.sha === 'ok' ? P('the program is the pinned release', { sha: r.sha }) : F('the legendary program does not match the pinned checksum (changed or damaged)', 'backend/epic.lua MODULE.sha256; remove it under Settings > Modules and download again', { sha: r.sha });
		},
	},
	{
		id: 'module.legendary.signin',
		group: 'helpers',
		title: 'No sign-in file left by legendary',
		run: async () => {
			const r = asJson<any>(await backend.epic_audit());
			return r.user_files > 0 ? F(`${r.user_files} legendary sign-in file(s) are left in its config folder (they are deleted after every job)`, 'backend/itch.lua RunLegendary finally block; frontend: none', { user_files: r.user_files }) : P('no sign-in file is kept', { user_files: 0 });
		},
	},
	{
		id: 'module.legendary.installed',
		group: 'helpers',
		title: 'Games installed through legendary are whole',
		run: async () => {
			const r = asJson<any>(await backend.epic_audit());
			if (r.installed === 'none') return I('legendary has installed nothing yet');
			if (r.installed === 'bad') return F('legendary\'s list of installed games (installed.json) cannot be read', 'backend/epic.lua installed; <data>/legendary_config/installed.json', { installed: r.installed });
			const recs: { app: string; folder: boolean; exe: boolean }[] = r.records ?? [];
			const mine = Object.values(importRecords()).filter((x) => x.store === 'epic');
			const noFolder = recs.filter((x) => !x.folder).length;
			const noExe = recs.filter((x) => x.folder && !x.exe).length;
			const noShortcut = recs.filter((x) => !mine.some((m) => (m.app ?? m.id).toLowerCase() === x.app.toLowerCase())).length;
			const data = { games: recs.length, folder_missing: noFolder, program_missing: noExe, without_shortcut: noShortcut };
			if (noFolder || noExe) return W(`${noFolder} game folder(s) and ${noExe} program(s) listed by legendary are gone`, 'a folder deleted by hand; the list entry stays until Install or Uninstall', data);
			return noShortcut ? I(`${recs.length} game(s) installed; ${noShortcut} have no shortcut in the library`, data) : P(`${recs.length} game(s) installed, each with its folder, program and a shortcut`, data);
		},
	},
	{
		id: 'module.legendary.leftovers',
		group: 'helpers',
		title: 'No leftover Epic install files',
		run: async () => {
			const r = asJson<any>(await backend.epic_audit());
			const data = { reinstall_markers_on_installed_games: r.markers, jobs_not_cleared: r.stale_jobs, stale_job_files: r.stale_files };
			const n = (r.markers ?? 0) + (r.stale_jobs ?? 0) + (r.stale_files ?? 0);
			return n ? W(`${r.markers} reinstall marker(s) in installed games, ${r.stale_jobs} job(s) never cleared, ${r.stale_files} stale download file(s)`, 'backend/itch.lua status/clear, backend/epic.lua uninstall marker', data) : P('nothing left over', data);
		},
	},
	{
		id: 'module.legendary.routes',
		group: 'helpers',
		title: 'Every Epic shortcut has a launch route',
		run: async () => {
			const r = asJson<any>(await backend.epic_audit());
			const ours = new Set<string>(((r.records ?? []) as { app: string; folder: boolean; exe: boolean }[]).filter((x) => x.folder && x.exe).map((x) => x.app.toLowerCase()));
			const scan = lastImportScan();
			let viaLegendary = 0;
			let viaLauncher = 0;
			let notInstalled = 0;
			let lost = 0;
			for (const rec of Object.values(importRecords()).filter((x) => x.store === 'epic')) {
				const app = String(rec.app ?? rec.id ?? '').toLowerCase();
				if (!/^[a-z0-9]+$/.test(app)) {
					lost++; // gpe_store cannot name the game: it would pass an empty or odd id on its command line
					continue;
				}
				const hit = (scan?.games ?? []).some((y) => y.store === 'epic' && (y.app ?? y.id).toLowerCase() === app && y.installed);
				if (ours.has(app)) viaLegendary++;
				else if (hit) viaLauncher++;
				else notInstalled++;
			}
			const data = { via_legendary: viaLegendary, via_epic_launcher: viaLauncher, not_installed: notInstalled, unresolved: lost };
			if (!scan) return S('no scan of installed games yet');
			return lost ? W(`${lost} Epic shortcut(s) have no usable game id`, 'frontend/importer.ts add(); the record kept for the shortcut', data) : P(`${viaLegendary} through legendary, ${viaLauncher} through the Epic launcher, ${notInstalled} not installed`, data);
		},
	},
	{
		id: 'art.grid',
		group: 'artwork',
		title: "Steam's artwork folder is writable",
		run: async (c) => {
			const e = await c.env();
			if (!e.grid) return S('no Steam account folder was found');
			if (!e.grid.exists) return F('the artwork folder (userdata/<id>/config/grid) does not exist', 'backend/artwork.lua grid_dir; Steam creates it on first custom artwork', { exists: false });
			return e.grid.writable ? P('exists and is writable', e.grid) : F('the artwork folder cannot be written', 'backend/artwork.lua: folder permissions or Steam running elevated', e.grid);
		},
	},
	{
		id: 'diag.hears',
		group: 'diagnostics',
		title: 'The report hears what both halves of the plugin log',
		run: async () => {
			const t = Date.now();
			const word = `${PROBE} ${t}`;
			console.warn(`[GamePageEnhancer] ${word}`);
			await backend.diag_log_probe(word);
			const got = (await logSince(t - 1000)).filter((l) => l.text.includes(word)).map((l) => l.from);
			const deaf = (['window', 'backend'] as const).filter((x) => !got.includes(x));
			return deaf.length ? F(`nothing the ${deaf.join(' or the ')} half logs reaches the report: “no errors” in it means nothing`, 'frontend/diag/ring.ts (console wrapper), backend/journal.lua (must be loaded before anything that requires "logger")', { deaf }) : P('a line from each half came through');
		},
	},
	{
		id: 'err.recent',
		group: 'errors',
		title: 'What the plugin logged',
		limitMs: 15_000,
		run: async (c) => {
			const ERR = /threw|exception|TypeError|ReferenceError|uncaught|unhandled/i;
			const all = await c.log(0);
			const seen = all.filter((l) => l.level !== 'info' && !l.text.includes(PROBE)).map((l) => ({ kind: l.level === 'error' || ERR.test(l.text) ? 'error' : 'warn', text: l.text }));
			const groups = new Map<string, { kind: string; n: number; sample: string }>();
			for (const l of seen) {
				const k = l.kind + ' ' + normalise(l.text).slice(0, 140);
				const g = groups.get(k) ?? { kind: l.kind, n: 0, sample: l.text.slice(0, 220) };
				g.n++;
				groups.set(k, g);
			}
			const list = [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 30);
			const others = [...new Set(ringLines().filter((l) => l.kind === 'other').map((l) => /^\[plugin ([^\]]+)\]/.exec(l.text)?.[1] ?? '?'))];
			const errs = list.filter((x) => x.kind === 'error');
			const data = { log_lines_read: all.length, distinct: groups.size, groups: list, errors_from_other_plugins: others };
			if (errs.length) return F(`${errs.length} kind(s) of error in the log, first: ${errs[0].sample.slice(0, 150)} (x${errs[0].n})`, 'log/timeline.log shows what was done before it; the message names the file', data);
			if (list.length) return W(`${list.length} kind(s) of warning in the log, first: ${list[0].sample.slice(0, 150)} (x${list[0].n})`, 'log/timeline.log; each line says what failed', data);
			return others.length ? I(`nothing of ours; errors came from ${others.join(', ')}`, data) : P(`nothing in ${all.length} lines`, data);
		},
	},
);
