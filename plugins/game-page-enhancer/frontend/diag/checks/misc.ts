import { asJson } from '../../bridge';
import { normalise, ringLines } from '../ring';
import { register } from '../runner';
import { F, I, P, S, W } from '../types';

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
				for (const card of a.cards) {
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
			const data = { data_mb: Math.round(mb), tools_mb: Math.round((h.tools_bytes ?? 0) / 1048576), biggest: h.biggest };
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
		id: 'helper.launch',
		group: 'helpers',
		title: 'Store launcher helper',
		run: async (c) => {
			const e = await c.env();
			const have = (e.helpers ?? []).filter((n: string) => /^gpe_(launch|store)/i.test(n));
			return have.length ? P(have.join(', '), { files: have }) : I('not built yet (it is made the first time a store game needs it)');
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
		id: 'err.recent',
		group: 'errors',
		title: 'What the plugin logged',
		limitMs: 15_000,
		run: async (c) => {
			// the plugin's console lines are in Millennium's log for this plugin: the newest 400 KB, and what the ring caught (uncaught errors, failed calls)
			const raw = await c.log.from(-400_000, 4000);
			const ERR = /threw|exception|TypeError|ReferenceError|uncaught|unhandled/i;
			const WARN = /could not|couldn.t|failed|not found|refused|timed out|did not|error/i;
			const seen = raw.filter((l) => l.includes('[GamePageEnhancer]') && WARN.test(l)).map((l) => ({ kind: ERR.test(l) ? 'error' : 'warn', text: l.replace(/^.*?\[GamePageEnhancer\] /, '') }));
			for (const l of ringLines()) if (l.kind !== 'other') seen.push({ kind: l.kind === 'uncaught' || l.kind === 'error' ? 'error' : 'warn', text: l.text });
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
			const data = { log_lines_read: raw.length, distinct: groups.size, groups: list, errors_from_other_plugins: others };
			if (errs.length) return F(`${errs.length} kind(s) of error in the log, first: ${errs[0].sample.slice(0, 150)} (x${errs[0].n})`, 'log/plugin.log; the message names the file', data);
			if (list.length) return W(`${list.length} kind(s) of warning in the log, first: ${list[0].sample.slice(0, 150)} (x${list[0].n})`, 'log/plugin.log; each line says what failed', data);
			return others.length ? I(`nothing of ours; another plugin raised errors: ${others.join(', ')}`, data) : P('nothing logged', data);
		},
	},
);
