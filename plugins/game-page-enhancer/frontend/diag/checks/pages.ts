import { getLibraryDocument } from '../../dom';
import { getCurrentAppid } from '../../pageWatcher';
import { getOverride } from '../../matchStore';
import { getAchievementsEnabled, getLinksScope, getNewsEnabled, inScope } from '../../prefs';
import { getPlaybarLayout } from '../../playbarHost';
import { ringSince } from '../ring';
import { register } from '../runner';
import { F, I, P, S, W, type Check, type Ctx, type Result } from '../types';

const g = (): any => globalThis as any;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A (throwaway, no match), B (a non-Steam game), C / D / E (a GOG / Epic / itch.io game), F (a real Steam game). */
const KINDS: Record<string, { label: string; ns: boolean }> = {
	A: { label: 'a game with no match (the test shortcut)', ns: true },
	B: { label: 'a non-Steam game', ns: true },
	C: { label: 'a GOG game', ns: true },
	D: { label: 'an Epic game', ns: true },
	E: { label: 'an itch.io game', ns: true },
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
	/** the play bar items on the page (data-gpe-pb values) */
	pb: string[];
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
	const v: Visit = { appid, reached: false, seen: {}, all: [], warns: [], pb: [], ms: 0 };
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
	v.pb = [...new Set([...doc.querySelectorAll('[data-gpe-pb]')].map((e) => e.getAttribute('data-gpe-pb') ?? ''))].filter(Boolean);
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
	if (!appid) return kind === 'A' ? 'the test shortcut could not be made' : `not covered on this PC: no game of this kind in the library (${KINDS[kind].label})`;
	const v = await visit(c, kind, appid);
	visits(c)[kind] = v;
	return v;
}

const missingResult = (c: Ctx, v: Visit, want: string[], what: string, kind: string): Result => {
	const miss = want.filter((m) => v.seen[m] === undefined && !v.all.includes(m));
	const data = { page: kind, present: want.filter((m) => !miss.includes(m)), missing: miss, settle_ms: Math.max(0, ...want.map((m) => v.seen[m] ?? 0)), warnings: v.warns.slice(0, 5) };
	if (!miss.length) return P(`${what} present after ${data.settle_ms} ms`, data);
	const failed: string[] = c.shared.failedBags ?? [];
	return v.warns.length || failed.length
		? F(`${what} missing (${miss.join(', ')})${v.warns.length ? '; the plugin said: ' + v.warns[0] : ''}${failed.length ? `; ${failed.length} Steam class groups do not resolve (sel.bags)` : ''}`, 'frontend/dom.ts mount* (findElement on Steam class names); see sel.bags and data/selectors.json', data)
		: W(`${what} missing (${miss.join(', ')}) and the plugin gave no reason; the feature may be switched off in Settings`, 'frontend/dom.ts, the feature file named by the marker', data);
};

/** One part of a game page: its marker(s) and the reason it is NOT expected on this page (null: expected). Decided from settings and data, never from what happened to show up. */
type Part = { id: string; label: string; marks: string[]; skip: (x: { ns: boolean; matched: boolean; appid: number; kind: string }) => string | null; soft?: string };
const PARTS: Part[] = [
	{ id: 'links', label: 'links box', marks: ['data-gpe-links', 'data-clb-links'], skip: ({ ns }) => (getLinksScope() === 'all' || (getLinksScope() === 'nonsteam') === ns ? null : 'the links box is set to the other kind of game') },
	{ id: 'gameinfo', label: 'game info', marks: ['data-gpe-gameinfo'], skip: () => null },
	{ id: 'playbar', label: 'play bar', marks: ['data-gpe-pb'], skip: () => null },
	{ id: 'news', label: 'news', marks: ['data-gpe-news'], skip: ({ ns, matched }) => (!getNewsEnabled() ? 'news is switched off' : !ns ? 'Steam shows its own news' : !matched ? 'no Steam match, so no news' : null) },
	{ id: 'ach', label: 'achievements', marks: ['data-gpe-ach'], skip: ({ ns }) => (!ns ? 'Steam draws its own' : !getAchievementsEnabled() ? 'achievements are switched off' : null), soft: 'shown only when a save or list exists' },
	{ id: 'emu', label: 'emulator card', marks: ['data-gpe-emu'], skip: ({ ns }) => (ns ? null : 'non-Steam games only'), soft: 'shown for games with emulator files, or when set to show' },
	{ id: 'match', label: 'match card', marks: ['data-gpe-match', 'data-gpe-notonsteam'], skip: ({ ns, matched, kind }) => (!ns ? 'non-Steam games only' : matched ? 'matched: no "find this game" panel' : 'CDE'.includes(kind) ? 'a store game has its own page' : null) },
	{ id: 'info', label: 'info button', marks: ['data-gpe-info'], skip: ({ ns, matched }) => (!ns ? 'Steam pages have no info button' : !matched ? 'no match and no store page' : null) },
	{ id: 'burger', label: 'page menu', marks: ['data-gpe-burger'], skip: ({ ns, appid }) => (inScope('tidy', ns, appid) ? null : 'tidy buttons are switched off for this page') },
	{ id: 'foldall', label: 'fold all', marks: ['data-gpe-collapse-all'], skip: ({ ns, appid }) => (inScope('fold', ns, appid) ? null : 'folding is switched off for this page') },
];
/** Play bar items that always have data; the others (achievements, version, players) depend on what is known about the game. */
const PB_SURE = ['dateadded'];

const entries: Check[] = [];
for (const kind of Object.keys(KINDS)) {
	const ns = KINDS[kind].ns;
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
				return typeof v === 'string' ? S(v) : missingResult(c, v, [LINKS(ns)], 'the links box', kind);
			},
		},
		{
			id: `mount.left.${kind}`,
			group: 'pages',
			title: `Left column: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				return typeof v === 'string' ? S(v) : missingResult(c, v, ['data-gpe-gameinfo'], 'the game info section', kind);
			},
		},
		{
			id: `page.parts.${kind}`,
			group: 'pages',
			title: `Page parts one by one: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				if (typeof v === 'string') return S(v);
				const x = { ns, appid: v.appid, matched: !ns || !!getOverride(v.appid), kind };
				const wantMissing: string[] = [];
				const notExpected: string[] = [];
				const soft: string[] = [];
				const present: string[] = [];
				for (const p of PARTS) {
					const here = p.marks.some((m) => v.seen[m] !== undefined || v.all.includes(m));
					const why = p.skip(x);
					if (here) present.push(p.id);
					else if (why) notExpected.push(`${p.id} (${why})`);
					else if (p.soft) soft.push(`${p.id} (${p.soft})`);
					else wantMissing.push(p.marks[0]);
				}
				const layout = getPlaybarLayout(ns ? 'nonsteam' : 'steam');
				const items = PB_SURE.filter((i) => layout.order.includes(i) && !layout.hidden.has(i));
				const hiddenItems = [...layout.hidden];
				const noItems = items.filter((i) => !v.pb.includes(i));
				const data = { page: kind, present, not_expected: notExpected, expected_but_missing: wantMissing.map((m) => m.replace('data-gpe-', '')), play_bar: v.pb, play_bar_missing: noItems, play_bar_hidden_by_user: hiddenItems, depends_on_data: soft };
				if (wantMissing.length || noItems.length) {
					const r = missingResult(c, v, wantMissing, 'a page part', kind);
					const extra = noItems.length ? `play bar item(s) not shown: ${noItems.join(', ')}` : '';
					return { ...r, status: r.status === 'P' ? 'W' : r.status, detail: [wantMissing.length ? r.detail : '', extra].filter(Boolean).join('; '), hint: r.hint ?? 'frontend/playbarHost.ts, the feature file of the missing part', data };
				}
				return P(`${present.length} parts present` + (notExpected.length ? `, ${notExpected.length} not expected here (${notExpected.map((n) => n.split(' ')[0]).join(', ')})` : ''), data);
			},
		},
		{
			id: `mount.playbar.${kind}`,
			group: 'pages',
			title: `Play bar: ${KINDS[kind].label}`,
			run: async (c) => {
				const v = await ensureVisit(c, kind);
				return typeof v === 'string' ? S(v) : missingResult(c, v, ['data-gpe-pb'], 'the play bar parts', kind);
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
