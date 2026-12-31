import { useEffect, useMemo, useState } from 'react';
import { addAchievements, addIcons, addStats, applyChanges, cachedRelease, carryUnlocks, getRow, getSchemaCount, getSteamStats, isOlderBuild, mySteamIds, onEmulatorData, planFor, replaceDll, saveStatus, scanGame, type Change, type Install, type PlanItem, type SaveStatus } from './emulators';
import { snapshotSaveAll } from './emulatorSnapshot';
import { folderName } from './emulatorGroup';
import { getEmuAutoSetup, getEmuProfile, getEmuSnapshots, type EmuProfile } from './prefs';
import { hasSteamKey } from './steamKey';
import { Btn } from './ui';

/**
 * The status notice of every emulator card ("N steps waiting"), and "Set up": every waiting step in one click. "Your profile" is a step of any
 * emulator the backend can plan changes for; the others are gbe_fork's own. The steps are worked out from the scan (nothing is shown for a step that is
 * already done), each one is the same backed-up, undoable write the single buttons used to make, and the order matters (the save path before
 * unlocks are copied, the achievement list before its stats, the DLL last). "Choose steps" lets the user untick any of them. The DLL update
 * is the only step that replaces a program file (not a text setting), so it is the only one marked optional.
 */

const sc = () => (globalThis as any).SteamClient;

/** The name gbe_fork ships with: replaced by the Steam name; any name the user typed in the install is left alone. */
const DEFAULT_NAMES = new Set(['', 'goldberg', 'gse orca', 'gse', 'gbe_fork', 'player', 'steamuser', 'codex', 'rune', 'username']);

/** The Steam persona name of the signed-in user (the name friends see), '' when unknown. */
export async function personaName(): Promise<string> {
	try {
		const me = mySteamIds();
		const users = (await sc()?.User?.GetLoginUsers?.()) as Array<{ personaName?: string; avatarUrl?: string; rtLastLogin?: number }> | undefined;
		if (!users?.length) return '';
		const mine = (me && users.find((u) => u.avatarUrl?.includes(me.id64))) || [...users].sort((a, b) => (b.rtLastLogin ?? 0) - (a.rtLastLogin ?? 0))[0];
		return (mine?.personaName ?? '').trim();
	} catch {
		return '';
	}
}

/** The profile from the settings; a blank name becomes the Steam name, but only where the install still has the emulator's own default name. */
async function setupProfile(inst: Install): Promise<EmuProfile> {
	const p = getEmuProfile();
	if (p.username.trim()) return p;
	if (!DEFAULT_NAMES.has((inst.values.username ?? '').trim().toLowerCase())) return p;
	const n = await personaName();
	return n ? { ...p, username: n } : p;
}

/**
 * What the profile would change, per copy (only copies with something to write). The one plan behind a card's status chip, badge,
 * "Apply profile" preview and notice, so they never disagree.
 */
export async function planProfile(appid: number, installs: Install[]): Promise<PlanItem[]> {
	const out: PlanItem[] = [];
	for (const inst of installs) {
		const plan = await planFor(getRow(appid)?.dir ?? inst.dir, inst.rel, await setupProfile(inst));
		out.push(...plan.filter((p) => p.rel === inst.rel && p.family === inst.family && p.changes.length));
	}
	return out;
}

type Step = { id: string; title: string; detail: string; optional?: boolean; run: () => Promise<string | void> };

const FIXES = new Set(['Use normal save folder', 'Remove them']);

function fixChanges(inst: Install, labels: (l: string) => boolean): Change[] {
	return inst.issues.filter((i) => i.fix && labels(i.fix.label)).flatMap((i) => i.fix!.changes);
}

/** Does the steps in order, one failing never stops the rest; returns the message for the widget. */
async function runSteps(list: Step[], appid: number, onMsg: (m: string) => void, onDone: () => Promise<void> | void): Promise<void> {
	const notes: string[] = [];
	const failed: string[] = [];
	for (const s of list) {
		onMsg(`${s.title}…`);
		try {
			const n = await s.run();
			notes.push(n ? `${s.title}: ${n}` : s.title);
		} catch (e) {
			failed.push(`${s.title} (${String((e as Error)?.message ?? e)})`);
		}
	}
	try {
		await scanGame(appid);
		await onDone();
	} catch {
		/* the backend is restarting: the next scan shows the state */
	}
	if (getEmuSnapshots() && !failed.length) await snapshotSaveAll(appid, (getRow(appid)?.installs ?? []).filter((i) => !i.shadowed));
	onMsg(failed.length ? `Not done: ${failed.join('; ')}. The rest is set up; Undo restores the changed files.` : `Set up: ${notes.join(' · ')}. Undo restores the changed files.`);
}

/** Games already set up automatically this session (and when): a step that keeps failing must not be retried on every visit. */
const autoSetupDone = new Map<number, number>();

type StepContext = { appid: number; realId?: number; keyed: boolean; statCount: number | null; status: SaveStatus | null };

/** The steps only a gbe_fork install has, and only where its DLL reads it. */
const isLiveGbe = (i: Install) => i.family === 'gbe' && !!i.settings && i.live !== false;

/** The profile step: the same for every emulator. */
function profileSteps(plan?: PlanItem): Step[] {
	if (!plan?.changes.length) return [];
	const names = plan.changes.map((c) => c.label.toLowerCase());
	const name = plan.changes.find((c) => c.setting === 'username')?.new;
	return [
		{
			id: 'profile',
			title: 'Your profile',
			detail: `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}${name ? ` (name: ${name})` : ''}`,
			run: async () => {
				const r = await applyChanges(plan.changes);
				if (!r.ok) throw new Error(r.failed[0]?.error ?? 'could not write');
			},
		},
	];
}

/** What one gbe_fork install still needs beyond the profile. */
function gbeSteps(inst: Install, { appid, realId, keyed, statCount, status }: StepContext): Step[] {
	if (!isLiveGbe(inst) || !inst.settings) return [];
	const needsList = !inst.has_achievements && !inst.no_achievements && !!realId;
	const needsStats = !inst.has_stats && (inst.has_achievements || needsList);
	const settings = inst.settings;
	const out: Step[] = [];
	const paths = fixChanges(inst, (l) => FIXES.has(l));
	if (paths.length) {
		const savePath = paths.some((c) => c.label === 'local_save_path');
		out.push({
			id: 'paths',
			title: savePath ? 'Save unlocks outside the game folder' : 'Remove template values',
			detail: savePath ? 'the template’s example save path goes, so the normal save folder is used' : paths.map((c) => c.label).join(', '),
			run: async () => {
				const r = await applyChanges(paths);
				if (!r.ok) throw new Error(r.failed[0]?.error ?? 'could not write');
			},
		});
	}
	const ifaces = fixChanges(inst, (l) => l === 'Create it');
	if (ifaces.length) {
		out.push({
			id: 'interfaces',
			title: 'Interfaces file',
			detail: 'made from the original DLL, so the game gets the interface versions it expects',
			run: async () => {
				const r = await applyChanges(ifaces);
				if (!r.ok) throw new Error(r.failed[0]?.error ?? 'could not write');
			},
		});
	}
	if (needsList && realId) {
		out.push({
			id: 'achievements',
			title: 'Achievement list',
			detail: 'from Steam’s list of the game, with the pictures',
			run: async () => {
				const r = await addAchievements(realId, settings);
				if (!r.ok) throw new Error(r.error ?? 'Steam lists no achievements for this game');
				let note = `${r.count} achievements`;
				if (r.icons?.length) {
					const d = await addIcons(settings, r.icons, () => undefined);
					note += d.failed ? `, ${d.failed} pictures missing` : '';
				}
				return note;
			},
		});
	}
	if (needsStats && realId && !(keyed && statCount === 0)) {
		if (keyed) {
			out.push({
				id: 'stats',
				title: 'Stats',
				detail: statCount ? `${statCount} stats from Steam, so counter achievements can reach their goal` : 'from Steam, so counter achievements can reach their goal',
				run: async () => {
					const r = await addStats(realId, settings);
					if (!r.ok) return `no stats added (${r.error ?? 'Steam answered nothing'})`;
					return `${r.count} stats`;
				},
			});
		} else if (!inst.allow_unknown_stats) {
			const main = inst.files.find((f) => f.role === 'main');
			if (main) {
				out.push({
					id: 'stats',
					title: 'Accept any stat',
					detail: 'no Steam key in Settings, so the emulator accepts whatever stats the game defines',
					run: async () => {
						const r = await applyChanges([{ path: main.path, name: main.name, label: 'allow_unknown_stats', setting: 'unknown_stats', old: '0', new: '1', kind: 'ini', sec: 'main::stats', key: 'allow_unknown_stats' }]);
						if (!r.ok) throw new Error(r.failed[0]?.error ?? 'could not write');
					},
				});
			}
		}
	}
	if (status?.elsewhere && status.family === 'gbe' && !status.blocked && status.earned === undefined && realId) {
		const from = status.elsewhere.path.replace(/\\/g, '/').split('/').slice(-3).join('/');
		out.push({
			id: 'unlocks',
			title: `Copy ${status.elsewhere.earned} unlocks over`,
			detail: status.elsewhere.source === 'saved copy' ? 'kept by the plugin from before' : `from ${from}; the old file stays where it is`,
			run: async () => {
				const dir = getRow(appid)?.dir;
				const r = await carryUnlocks(realId, appid, dir ?? inst.dir);
				if (!r.ok) throw new Error(r.error ?? 'could not copy');
				return `${r.count} unlocks copied`;
			},
		});
	}
	const rel = cachedRelease();
	if (inst.dll && !inst.dll.loader && rel?.tag && rel.downloaded && isOlderBuild(inst, rel)) {
		const dll = inst.dll;
		out.push({
			id: 'dll',
			title: 'Newer emulator DLL',
			detail: `Emulator ${rel.tag}; replaces the DLL file (the old one is kept, Undo puts it back)`,
			optional: true,
			run: async () => {
				const r = await replaceDll(dll.path, rel.tag!);
				if (!r.ok) throw new Error(r.error ?? 'could not replace the DLL');
			},
		});
	}
	return out;
}

/** The steps of every copy, one line per kind of step: running it does it in each folder that needs it. */
function mergeSteps(perInstall: Array<{ inst: Install; steps: Step[] }>): Step[] {
	const copies = perInstall.length;
	const byId = new Map<string, Array<{ inst: Install; step: Step }>>();
	for (const { inst, steps } of perInstall) for (const step of steps) byId.set(step.id, [...(byId.get(step.id) ?? []), { inst, step }]);
	const order = ['paths', 'interfaces', 'achievements', 'stats', 'profile', 'unlocks', 'dll'];
	return order.flatMap((id) => {
		const parts = byId.get(id);
		if (!parts) return [];
		const first = parts[0].step;
		if (copies < 2) return [first];
		const where = parts.length === copies ? `all ${copies} folders` : parts.map((p) => folderName(p.inst)).join(', ');
		return [
			{
				...first,
				detail: id === 'unlocks' ? first.detail : `${first.detail} (${where})`,
				run: async () => {
					const notes = new Set<string>();
					const failed: string[] = [];
					for (const p of parts) {
						try {
							const n = await p.step.run();
							if (n) notes.add(n);
						} catch (e) {
							failed.push(`${folderName(p.inst)}: ${String((e as Error)?.message ?? e)}`);
						}
					}
					if (failed.length) throw new Error(failed.join(', '));
					return [...notes].join(', ') || undefined;
				},
			},
		];
	});
}

/** Are all the answers in that the steps depend on? (pure, so Run diagnostics can try every order the answers may come in) */
export function setupReady(a: { plans: unknown; needsStatus: boolean; status: unknown; needsStats: boolean; statsAnswered: boolean }): boolean {
	return a.plans !== null && (!a.needsStatus || !!a.status) && (!a.needsStats || a.statsAnswered);
}

/** `installs`: every copy on the card, primary first. `plans`: the card's profile plan (null until the backend has answered). */
export function SetupPanel({ appid, installs, plans, realId, onMsg, onDone, busy, setBusy }: { appid: number; installs: Install[]; plans: PlanItem[] | null; realId?: number; onMsg: (m: string) => void; onDone: () => Promise<void> | void; busy: boolean; setBusy: (b: boolean) => void }) {
	const [status, setStatus] = useState<SaveStatus | null>(null);
	const [statusFailed, setStatusFailed] = useState(false);
	const [statCount, setStatCount] = useState<number | null>(null);
	const [statsAsked, setStatsAsked] = useState(0); // the AppID whose stats Steam has answered for (or failed to): until then a "Stats" step is a guess
	const [choose, setChoose] = useState(false);
	const [off, setOff] = useState<Record<string, boolean>>({});
	const [dataTick, setDataTick] = useState(0);
	useEffect(() => onEmulatorData(() => setDataTick((n) => n + 1)), []);
	const keyed = hasSteamKey();
	const primary = useMemo(() => installs.find(isLiveGbe), [installs]); // unlocks are copied once per game (by this one), not once per folder

	useEffect(() => {
		const dir = getRow(appid)?.dir;
		if (!primary || !realId || !dir) return undefined;
		let dead = false;
		void saveStatus(realId, appid, dir)
			.then((s) => !dead && setStatus(s))
			.catch(() => !dead && setStatusFailed(true)); // no status: the unlock step just does not show
		return () => {
			dead = true;
		};
	}, [primary, appid, realId, dataTick]);

	/** Of the family of the first live install, and live itself. */
	const works = (i: Install) => !!primary && i.family === primary.family && !!i.settings && i.live !== false;
	const needsStats = installs.some((i) => works(i) && !i.has_stats && (i.has_achievements || (!i.no_achievements && !!realId)));
	useEffect(() => {
		if (!needsStats || !keyed || !realId) return undefined;
		let dead = false;
		void getSteamStats(realId)
			.then((r) => !dead && setStatCount(r.ok ? (r.count ?? 0) : null))
			.catch(() => undefined)
			.finally(() => !dead && setStatsAsked(realId)); // a failed question is an answer too, or the notice would never show
		return () => {
			dead = true;
		};
	}, [needsStats, keyed, realId]);

	// Does Steam list achievements for this game at all? Asked once per game and session; when the answer is not what the scan knew, the game is read again.
	const noList = installs.find((i) => works(i) && !i.has_achievements);
	const [listAsked, setListAsked] = useState(0);
	useEffect(() => {
		if (!noList || !realId) return undefined;
		let dead = false;
		void getSchemaCount(realId)
			.then(async (n) => {
				if (!noList.no_achievements === !n) await scanGame(appid);
			})
			.catch(() => undefined)
			.finally(() => !dead && setListAsked(realId));
		return () => {
			dead = true;
		};
	}, [!!noList, realId, appid]);

	/** Everything the steps are worked out from is in. Before that nothing is offered and nothing runs by itself: a step that a late answer takes back was never one. */
	const ready = (!noList || !realId || listAsked === realId) && setupReady({ plans, needsStatus: !!primary && !!realId && !!getRow(appid)?.dir, status: status ?? statusFailed, needsStats: needsStats && keyed && !!realId, statsAnswered: statsAsked === realId });
	const stepsOf = (list: Install[]) =>
		mergeSteps(
			list.map((inst) => ({
				inst,
				steps: [
					...gbeSteps(inst, { appid, realId, keyed, statCount, status: inst === primary ? status : null }),
					...profileSteps(plans?.find((p) => p.rel === inst.rel && p.family === inst.family)),
				],
			})),
		);
	const steps = useMemo<Step[]>(() => (ready ? stepsOf(installs) : []), [ready, installs, realId, keyed, statCount, plans, status, appid]);

	// "Set Up Automatically" (Emulators settings): once per game per ten minutes, when the plan and the save status are known; never the optional
	// DLL step, and never a copy whose DLL does not read it
	useEffect(() => {
		if (!getEmuAutoSetup() || busy || !ready || (primary && realId && status === null)) return;
		const list = stepsOf(installs.filter((i) => i.live !== false)).filter((s) => !s.optional);
		if (!list.length || Date.now() - (autoSetupDone.get(appid) ?? 0) < 10 * 60_000) return;
		autoSetupDone.set(appid, Date.now());
		setBusy(true);
		void runSteps(list, appid, onMsg, onDone).finally(() => setBusy(false));
	}, [ready, steps, plans, status, realId, appid, busy]);

	if (steps.length === 0) return null;

	const chosen = steps.filter((s) => !off[s.id]);
	const run = async () => {
		if (!chosen.length) return;
		setBusy(true);
		await runSteps(chosen, appid, onMsg, onDone);
		setBusy(false);
		setChoose(false);
		setOff({});
	};

	return (
		<div className="gpe-emu-setup">
			<div className="gpe-emu-setup-head">
				<span className="gpe-emu-setup-title">{steps.length === 1 ? '1 step waiting' : `${steps.length} steps waiting`}</span>
				<span className="gpe-emu-setup-sub">one click does them all; Undo takes the file changes back</span>
			</div>
			<div className="gpe-emu-setup-list">
				{steps.map((s) => (
					<label key={s.id} className={`gpe-emu-step ${choose ? 'pick' : ''}`}>
						{choose ? <input type="checkbox" checked={!off[s.id]} disabled={busy} onChange={(e) => setOff((o) => ({ ...o, [s.id]: !e.target.checked }))} /> : <span className="gpe-emu-step-dot" aria-hidden="true" />}
						<span className="gpe-emu-step-name">
							{s.title}
							{s.optional && <span className="gpe-emu-step-opt">optional</span>}
						</span>
						<span className="gpe-emu-step-detail">{s.detail}</span>
					</label>
				))}
			</div>
			<div className="gpe-emu-setup-bar">
				<Btn variant="primary" tone="accent" disabled={busy || !chosen.length} onClick={() => void run()} title="Does every step above, each one backed up first">
					{busy ? 'Setting up…' : `Set up (${chosen.length})`}
				</Btn>
				<Btn disabled={busy} aria-expanded={choose} onClick={() => (setOff({}), setChoose((c) => !c))}>
					{choose ? 'All steps' : 'Choose steps'}
				</Btn>
			</div>
		</div>
	);
}
