import { getLibraryDocument } from '../../dom';
import { getCurrentAppid } from '../../pageWatcher';
import { ringSince } from '../ring';
import { register } from '../runner';
import { F, I, P, S, W, type Check, type Ctx, type Result } from '../types';

const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A (throwaway, no match), B (a non-Steam game), C (a game from another store), F (a real Steam game). */
const KINDS: Record<string, { label: string; ns: boolean }> = {
	A: { label: 'a game with no match (the test shortcut)', ns: true },
	B: { label: 'a non-Steam game', ns: true },
	C: { label: 'a game from another store', ns: true },
	F: { label: 'a real Steam game', ns: false },
};
const LINKS = (ns: boolean): string => (ns ? 'data-gpe-links' : 'data-clb-links');
/** The info button is not required: only a matched game or a game with a store page gets one. */
const REQUIRED = (ns: boolean): string[] => [LINKS(ns), 'data-gpe-gameinfo', 'data-gpe-pb'];

interface Visit {
	appid: number;
	reached: boolean;
	seen: Record<string, number>; // marker -> ms after the page opened
	all: string[]; // every plugin marker on the page at the end
	warns: string[];
	ms: number;
}

/** A structural snapshot: tags, class tokens and data- attribute NAMES, never text, src or href. */
function snap(el: Element, depth: number, budget: { n: number }): unknown {
	if (depth < 0 || budget.n-- <= 0) return null;
	return { t: el.tagName.toLowerCase(), c: String(el.getAttribute('class') ?? '').slice(0, 120) || undefined, a: el.getAttributeNames().filter((a) => a.startsWith('data-')), ch: [...el.children].map((x) => snap(x, depth - 1, budget)).filter(Boolean) };
}

async function visit(c: Ctx, kind: string, appid: number): Promise<Visit> {
	const doc = getLibraryDocument();
	const t0 = Date.now();
	const required = REQUIRED(KINDS[kind].ns);
	g().SteamUIStore?.Navigate?.('/library/app/' + appid);
	const v: Visit = { appid, reached: false, seen: {}, all: [], warns: [], ms: 0 };
	const off = await c.log.mark();
	const mountWarns = async (): Promise<string[]> => (await c.log.from(off, 200)).filter((l) => /\[GamePageEnhancer\] mount /.test(l)).map((l) => l.replace(/^.*\[GamePageEnhancer\] /, ''));
	for (let i = 0; i < 90; i++) {
		await wait(i === 0 ? 400 : 200);
		if (getCurrentAppid() === appid) v.reached = true;
		for (const m of required) if (v.seen[m] === undefined && doc.querySelector(`[${m}]`)) v.seen[m] = Date.now() - t0;
		if (Object.keys(v.seen).length === required.length) break;
		// a host that never comes is explained by the plugin's own "mount ... not found" warning, which arrives when its 5 s search gives up
		if (i % 5 === 4 && (await mountWarns()).length) break;
		if (Date.now() - t0 > 12_000) break;
	}
	await wait(300);
	const marks = new Set<string>();
	for (const el of doc.querySelectorAll('*')) for (const a of el.getAttributeNames()) if (/^data-(gpe|clb)/.test(a)) marks.add(a);
	v.all = [...marks].sort();
	v.warns = await mountWarns();
	v.ms = Date.now() - t0;
	if (c.shared.literal === undefined) c.shared.literal = !!doc.querySelector('.ColumnContainer');
	const root = doc.querySelector('[data-gpe-pb-app]')?.parentElement?.parentElement?.parentElement ?? doc.body;
	c.shared['dom' + kind] = JSON.stringify(snap(root, 8, { n: 1500 }));
	return v;
}

const appFor = async (c: Ctx, kind: string): Promise<number | undefined> => (kind === 'A' ? (await c.throwaway()) ?? undefined : (await c.samples())[kind]);
const visits = (c: Ctx): Record<string, Visit | null> => (c.shared.visits ??= {});

/** One page visit per kind, shared by every `mount.*` check of that kind. */
async function ensureVisit(c: Ctx, kind: string): Promise<Visit | string> {
	const have = visits(c)[kind];
	if (have) return have;
	const appid = await appFor(c, kind);
	if (!appid) return kind === 'A' ? 'the test shortcut could not be made' : `no ${KINDS[kind].label} in this library`;
	const v = await visit(c, kind, appid);
	visits(c)[kind] = v;
	return v;
}

const entries: Check[] = [];
for (const kind of Object.keys(KINDS)) {
	const ns = KINDS[kind].ns;
	const missingResult = (c: Ctx, v: Visit, want: string[], what: string): Result => {
		const miss = want.filter((m) => v.seen[m] === undefined && !v.all.includes(m));
		const data = { page: kind, present: want.filter((m) => !miss.includes(m)), missing: miss, settle_ms: Math.max(0, ...want.map((m) => v.seen[m] ?? 0)), warnings: v.warns.slice(0, 5) };
		if (!miss.length) return P(`${what} present after ${data.settle_ms} ms`, data);
		const failed: string[] = c.shared.failedBags ?? [];
		return v.warns.length || failed.length
			? F(`${what} missing (${miss.join(', ')})${v.warns.length ? '; the plugin said: ' + v.warns[0] : ''}${failed.length ? `; ${failed.length} Steam class groups do not resolve (sel.bags)` : ''}`, 'frontend/dom.ts mount* (findElement on Steam class names); see sel.bags and data/selectors.json', data)
			: W(`${what} missing (${miss.join(', ')}) and the plugin gave no reason; the feature may be switched off in Settings`, 'frontend/dom.ts, the feature file named by the marker', data);
	};
	entries.push(
		{
			id: `page.open.${kind}`,
			group: 'pages',
			title: `Page opens: ${KINDS[kind].label}`,
			limitMs: 20_000,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				if (typeof v === 'string') return S(v);
				c.shared['file' + kind] = { [`data/dom-${kind}.json`]: c.shared['dom' + kind] };
				return { ...(v.reached ? P(`opened, settled in ${v.ms} ms`, { page: kind, ms: v.ms }) : F('the router never reported the page', 'frontend/pageWatcher.ts', { page: kind })), files: c.shared['file' + kind] };
			},
		},
		{
			id: `mount.links.${kind}`,
			group: 'pages',
			title: `Links box: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				return typeof v === 'string' ? S(v) : missingResult(c, v, [LINKS(ns)], 'the links box');
			},
		},
		{
			id: `mount.left.${kind}`,
			group: 'pages',
			title: `Left column: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				return typeof v === 'string' ? S(v) : missingResult(c, v, ['data-gpe-gameinfo'], 'the game info section');
			},
		},
		{
			id: `mount.playbar.${kind}`,
			group: 'pages',
			title: `Play bar: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				return typeof v === 'string' ? S(v) : missingResult(c, v, ['data-gpe-pb'], 'the play bar parts');
			},
		},
	);
}
register(...entries);

register(
	{
		id: 'sel.literal',
		group: 'selectors',
		title: 'Readable class names still in Steam',
		run: (c) =>
			c.shared.literal === undefined
				? S('no game page was inspected')
				: c.shared.literal
					? P('Steam still adds readable class names')
					: I('Steam no longer adds readable class names (expected since Dec 2026): the plugin resolves hashed names instead'),
	},
	{
		id: 'page.errors',
		group: 'pages',
		title: 'No errors while the pages were open',
		limitMs: 12_000,
		run: async (c) => {
			const lines = (await c.log.from(Number(c.shared.logOff ?? 0), 1000)).filter((l) => l.includes('[GamePageEnhancer]') && /threw|exception|TypeError|ReferenceError|could not|failed|not found|refused|timed out|did not|error/i.test(l));
			const errs = lines.filter((l) => /threw|exception|TypeError|ReferenceError/i.test(l));
			const uncaught = ringSince(Number(c.shared.runStartedAt ?? 0)).filter((l) => l.kind === 'uncaught' || l.kind === 'error');
			const data = { warnings: lines.length, errors: errs.length + uncaught.length, first: (errs[0] ?? uncaught[0]?.text ?? lines[0] ?? '').slice(0, 200) };
			if (errs.length || uncaught.length) return F(`${data.errors} error(s) while the pages were open, first: ${data.first}`, 'log/plugin.log has the lines', data);
			return lines.length ? W(`${lines.length} warning(s) while the pages were open, first: ${data.first}`, 'log/plugin.log has the lines', data) : P('none', data);
		},
	},
);
