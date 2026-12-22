import type { Out, Status } from './types';

export const SCHEMA = 1;
export interface Meta {
	runid: string;
	plugin: string;
	steam: string;
	windows: string;
	lang: string;
	dpr: number;
	fingerprint: string;
	startedAt: number;
	durationMs: number;
	cancelled: boolean;
	/** checks that should have run and did not (cancelled, or the time was up) */
	notRun: string[];
	/** the developer's run: every check */
	full: boolean;
	cleanup: { ok: boolean; left: string[] };
}

export const count = (o: Out[]): Record<Status, number> => {
	const c: Record<Status, number> = { P: 0, I: 0, W: 0, F: 0, S: 0 };
	for (const x of o) c[x.status]++;
	return c;
};

/** A short stable hash of what makes two PCs comparable (no personal data in it). */
export function fingerprint(...parts: unknown[]): string {
	let h = 2166136261;
	for (const ch of parts.map(String).join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
	return h.toString(16).padStart(8, '0');
}

const cell = (s: unknown): string => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();

/** summary.md: what an agent reads first. Failures and warnings only, then the skipped checks and why. */
export function summary(m: Meta, o: Out[], before: string[] = []): string {
	const c = count(o);
	const bad = o.filter((x) => x.status === 'F' || x.status === 'W').sort((a, b) => (a.status === b.status ? 0 : a.status === 'F' ? -1 : 1));
	const L: string[] = [
		`Steam Nativefier diagnostics v${SCHEMA} | plugin ${m.plugin} | Steam ${m.steam} | ${m.windows} | ${m.lang} | scale ${m.dpr} | fingerprint ${m.fingerprint} | run ${m.runid}`,
		`VERDICT: ${c.F} FAIL, ${c.W} WARN, ${c.P} PASS, ${c.I} INFO, ${c.S} SKIP${m.notRun.length ? ` (INCOMPLETE: ${m.notRun.length} checks did not run, ${m.cancelled ? 'it was cancelled' : 'the time was up'})` : ''}`,
		`Cleanup: ${m.cleanup.ok ? 'ok' : 'NOT DONE: ' + m.cleanup.left.join('; ')}`,
		'',
	];
	if (bad.length) {
		L.push('## Failures and warnings', '', '| status | id | what was seen | where to look |', '|---|---|---|---|');
		for (const x of bad) L.push(`| ${x.status} | ${x.id} | ${cell(x.detail)} | ${cell(x.hint)} |`);
	} else L.push('## Failures and warnings', '', 'None.');
	if (m.notRun.length) L.push('', '## Not run (says nothing about them)', '', m.notRun.join(', '));
	const wrong = before.filter((l) => /Z (ERROR|warning) /.test(l)).length;
	L.push('', `## Before this run (${wrong} errors and warnings this session; all of it in log/timeline.log, earlier sessions in log/history.log)`, '', ...(before.length ? before.slice(-25).map((l) => '- ' + cell(l)) : ['Nothing: the report was made right after Steam started. log/history.log may still tell.']));
	// what this PC could not show: a kind of game it does not have, a store not signed in, a part the user switched off
	const gaps: string[] = [];
	for (const x of o) {
		if (x.status === 'S' && /^not covered/.test(x.detail ?? '')) gaps.push(`${x.id}: ${cell(x.detail).replace(/^not covered on this PC: /, '')}`);
		for (const k of ['not_expected', 'not_covered'] as const) {
			const v = x.data?.[k];
			if (Array.isArray(v) && v.length) gaps.push(`${x.id}: ${v.map(cell).join('; ')}`);
		}
	}
	if (gaps.length) L.push('', '## Not covered on this PC (nothing is wrong, it just was not tried)', '', ...gaps.map((g) => `- ${g}`));
	const skipped = o.filter((x) => x.status === 'S' && !/^not covered/.test(x.detail ?? ''));
	if (skipped.length) {
		L.push('', '## Skipped (NOT proven)', '');
		for (const x of skipped) L.push(`- ${x.id}: ${cell(x.detail)}`);
	}
	const info = o.filter((x) => x.status === 'I');
	if (info.length) {
		L.push('', '## Info (expected, nothing to do)', '');
		for (const x of info) L.push(`- ${x.id}: ${cell(x.detail)}`);
	}
	L.push('', 'Full data: report.json (checks[].data), data/*.json, log/*.log. Check ids: Docs/Diagnostics.md in the plugin repository.');
	return L.join('\n');
}

export function reportJson(m: Meta, o: Out[], redacted: unknown): string {
	return JSON.stringify(
		{
			schema_version: SCHEMA,
			run: { id: m.runid, startedAt: new Date(m.startedAt).toISOString(), durationMs: m.durationMs, cancelled: m.cancelled, full: m.full, not_run: m.notRun, consent: { gameNames: false } },
			env: { plugin: m.plugin, steam: m.steam, windows: m.windows, lang: m.lang, scale: m.dpr, fingerprint: m.fingerprint },
			verdict: count(o),
			checks: o.map((x) => ({ id: x.id, group: x.group, status: x.status, ms: x.ms, detail: x.detail, hint: x.hint, data: x.data })),
			cleanup: m.cleanup,
			redacted,
		},
		null,
		1,
	);
}

/** The public issue: only the verdict line, versions and the failing ids. Nothing personal; the zip itself is attached by the user. */
export function issueUrl(m: Meta, o: Out[]): string {
	const c = count(o);
	const bad = o.filter((x) => x.status === 'F' || x.status === 'W').map((x) => `${x.status} ${x.id}`);
	const body = [
		`Plugin ${m.plugin}, Steam ${m.steam}, ${m.windows}, language ${m.lang}, fingerprint ${m.fingerprint}`,
		`Diagnostics: ${c.F} fail, ${c.W} warn, ${c.P} pass, ${c.I} info, ${c.S} skip${m.notRun.length ? `, ${m.notRun.length} not run` : ''}`,
		bad.length ? 'Failing: ' + bad.slice(0, 12).join(', ') : 'Nothing failed.',
		'',
		'What went wrong (in your words):',
		'',
		'(Drag the diagnostics zip into this box if you want to share it.)',
	].join('\n');
	return 'https://github.com/' + REPO + '/issues/new?title=' + encodeURIComponent(`Diagnostics report: ${c.F} fail, ${c.W} warn`) + '&body=' + encodeURIComponent(body);
}
const REPO = 'DatBoi302/Steam-Nativefier';
