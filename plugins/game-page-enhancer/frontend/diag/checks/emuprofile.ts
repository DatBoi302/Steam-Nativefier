import { ADVANCED, placement, TOPICS } from '../../emuTopics';
import { ALL_ROWS, ROWS } from '../../profileRows';
import { register } from '../runner';
import { F, P } from '../types';

/**
 * The emulator profile page must keep every option the old window had, once each, none lost. `problems` is the rule; the check also feeds it a
 * copy with one id doubled and one dropped, and fails if the rule does not notice (so a pass means the rule can fail).
 */
export function problems(ids: string[], counts: Record<string, number>): string[] {
	const out: string[] = [];
	for (const id of ids) {
		const n = counts[id] ?? 0;
		if (n === 0) out.push(`${id} is not shown anywhere`);
		else if (n > 1) out.push(`${id} is shown ${n} times`);
	}
	return out;
}

register({
	id: 'emu.options',
	group: 'emulator profile',
	title: 'Every profile option is shown once, and none is lost',
	run: () => {
		const ids = Object.keys(ROWS).sort();
		const pl = placement();
		const bad = [...problems(ids, pl.counts), ...pl.unknown.map((u) => `${u} is shown but is not an option`), ...pl.missing.map((m) => `topic names an option that does not exist: ${m}`)];
		const doubled = { ...pl.counts, [ids[0]]: 2, [ids[1]]: 0 };
		if (problems(ids, doubled).length < 2) return F('the rule did not notice a doubled and a dropped option', 'frontend/diag/checks/emuprofile.ts');
		const adv = ADVANCED.parts.reduce((n, p) => n + p.items.length, 0);
		const data = { options: ALL_ROWS.length, topics: TOPICS.length, advanced: adv };
		return bad.length ? F(`${bad.length} problem(s): ${bad.slice(0, 4).join('; ')}`, 'frontend/emuTopics.ts', { ...data, bad }) : P(`${ids.length} options, each shown once; ${adv} under Advanced`, data);
	},
});
