import { ADVANCED, placement, TOPICS } from '../../emuTopics';
import { under, type State } from '../../emuPages';
import { breaks } from '../breaks';
import { getLibraryDocument } from '../../dom';
import { differences, OWN_FAMILY, type Install } from '../../emulators';
import { ALL_ROWS, choose, chosen, ROWS, SAME } from '../../profileRows';
import { EMU_PROFILE_DEFAULT } from '../../prefs';
import { register } from '../runner';
import { F, P, S } from '../types';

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

/** Break: `emumake`. */
register({
	id: 'emu.differs',
	group: 'emulator profile',
	title: 'A game whose settings folder is still empty, or lacks an extra setting, does not count as matching the profile',
	run: () => {
		const own = OWN_FAMILY;
		const p = { ...EMU_PROFILE_DEFAULT, username: 'Diag', offline: 'off' as const, extra: { [`${own}|configs.main.ini|main::stats|record_playtime`]: '1' } };
		const inst = (x: Partial<Install>): Install => ({ family: own, label: '', dir: '', rel: '.', settings: 'x', files: [], loose: [], values: {}, issues: [], ...x });
		const main = (v?: string): Partial<Install> => ({ values: { username: 'diag', offline: false }, ini: { 'configs.main.ini': v === undefined ? {} : { 'main::stats|record_playtime': v } } });
		const all: Array<[string, Partial<Install>, string]> = [
			['an empty folder', { makes: ['configs.user.ini', 'configs.main.ini'] }, 'name, offline, record_playtime'],
			['an older build without config files', {}, ''],
			['an extra setting missing', main(), 'record_playtime'],
			['an extra setting that differs', main('0'), 'record_playtime'],
			['the same in other words', main('true'), ''],
		];
		const bad = all.map(([n, x, must]) => [n, differences(inst(x), p).join(', '), must]).filter(([, is, must]) => is !== must);
		return bad.length ? F(bad.map(([n, is]) => `${n}: ${is || 'matches'}`).join('; '), 'frontend/emulators.ts differences, backend/emulators.lua plan') : P(`${all.length} cases`);
	},
});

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
		// a game that needs a fix and differs as well is under both filters: the profile's "Review 56" and the filter then say the same
		const made = [['fix', ['language']], ['older', []], ['differ', ['name']], ['ok', []]].map(([kind, what]) => ({ row: { appid: 0, name: '' }, kind, what, text: '', blockers: [] }) as unknown as State);
		const n = (breaks.emudiffer ? made.filter((s) => s.kind === 'differ') : under(made, 'differ')).length;
		if (n !== 2 || under(made, 'fix').length !== 1 || under(made, 'all').length !== 4) return F(`2 of 4 made-up games differ from the profile, the filter lists ${n}`, 'frontend/emuPages.tsx under');
		for (const ids of SAME) {
			if (ids.slice(1).some((o) => !ROWS[ids[0]]?.also?.includes(o))) return F(`${ids[0]} does not share its box`, 'frontend/profileRows.tsx SAME');
			const v = ids[0].endsWith('BuildId') ? '7' : 'on';
			const on = choose({ ...EMU_PROFILE_DEFAULT, extra: {} }, ids, v);
			const gone = choose(on, ids, null);
			if (ids.some((id) => chosen(on, id) !== v || chosen(gone, id) !== null)) return F(`${ids.join(' and ')} share one box, but not every one of them gets the value`, 'frontend/profileRows.tsx choose');
		}
		const adv = ADVANCED.parts.reduce((n, p) => n + p.items.length, 0);
		const data = { options: ALL_ROWS.length, topics: TOPICS.length, advanced: adv };
		return bad.length ? F(`${bad.length} problem(s): ${bad.slice(0, 4).join('; ')}`, 'frontend/emuTopics.ts', { ...data, bad }) : P(`${ids.length} options, each shown once; ${adv} under Advanced`, data);
	},
});

register({
	id: 'emu.page',
	group: 'emulator profile',
	title: 'The emulator profile: a topic opens at its top, its columns start level, and back returns to where you were',
	limitMs: 20_000,
	run: async () => {
		const w = globalThis as any;
		if (w.__gpeSettings?.isOpen?.()) return S('the settings window is open');
		const doc = getLibraryDocument();
		const all = (sel: string) => Array.from(doc.querySelectorAll<HTMLElement>(sel));
		const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
		w.__gpeSettings.open('emu.prof');
		try {
			for (let i = 0; i < 40 && !all('.gwe-tp').length; i++) await pause(100);
			const n = all('.gwe-tp').length;
			const rows = all('.gwe-front .gwe-rows > [data-r]').length;
			if (n < TOPICS.length || rows < 10 || rows > 20) return F(`${rows} settings and ${n} topics under the profile`, 'frontend/emuTopics.ts FRONT');
			if (!doc.querySelector('.gwe-front [data-r=achAutoLists]')) return F('the achievement settings are not on the page', 'frontend/emuProfile.tsx');
			const body = doc.querySelector<HTMLElement>('.gw-body')!;
			const hold = doc.createElement('div'); // the page may fit: make it long enough to scroll
			let first: DOMRect | undefined;
			hold.style.cssText = 'flex:none;height:1500px';
			body.appendChild(hold);
			try {
				for (let i = 0; i < n; i++) {
					body.scrollTop = 180;
					await pause(60);
					all('.gwe-tp')[i].click();
					await pause(330);
					for (let k = 0; k < 20 && doc.querySelector('.gw-main .gpe-ghosts, .gw-main [data-gpe-moving]'); k++) await pause(50); // the page is still moving in
					const name = doc.querySelector('.gwe-seg [aria-checked=true]')?.textContent;
					if (body.scrollTop) return F(`${name} opens ${body.scrollTop} px down`, 'frontend/emuProfile.tsx show');
					const bar = doc.querySelector('.gwe-bar2 .gs-btn')!.getBoundingClientRect();
					first ??= bar;
					const off = Math.max(Math.abs(bar.left - first.left), Math.abs(bar.top - first.top));
					if (off > 2) return F(`the way back jumps ${Math.round(off)} px between the topics`, 'extra.css gwe-bar2');
					const roll = doc.querySelector<HTMLElement>('.gwe-roll');
					if (roll) {
						const pic = () => Math.round(doc.querySelector('.gwe-pane .gwe-est')!.getBoundingClientRect().top);
						const at = pic();
						roll.scrollTop = 120;
						if (breaks.emupane) roll.parentElement!.style.translate = '0 -40px';
						if (!roll.scrollTop || pic() !== at || roll.querySelector('.gwe-est')) return F(`the picture of ${name} moves with the list`, 'extra.css gwe-epg');
						roll.scrollTop = 0;
					}
					const tops = all('.gwe-cols > *, .gwe-epg > *').map((e) => Math.round(e.getBoundingClientRect().top));
					const side = new Set(all('.gwe-cols > *, .gwe-epg > *').map((e) => Math.round(e.getBoundingClientRect().left))).size > 1;
					if (side && new Set(tops).size > 1) return F(`the columns of ${name} start at ${tops.join(' and ')}`, 'extra.css gwe-cols');
					doc.querySelector<HTMLElement>('.gwe-bar2 .gs-btn')!.click();
					await pause(120);
					if (Math.abs(body.scrollTop - 180) > 2) return F(`back from ${name} the page stands at ${body.scrollTop} instead of 180`, 'frontend/emuProfile.tsx show');
				}
			} finally {
				hold.remove();
			}
			return P(`${rows} settings under the profile, ${n} topics open at their top`);
		} finally {
			w.__gpeSettings.close();
		}
	},
});
