import { useState } from 'react';
import { addAchievements, addIcons, applyChanges, cachedRelease, checkRelease, downloadRelease, replaceDll, scanGame, type Change, type Install, type Row } from './emulators';
import { getOverride } from './matchStore';
import { Drop } from './motion';
import { Btn, Muted } from './ui';

/**
 * "Achievement check" of the Emulators tab: which games CANNOT record an unlock yet, found from the library scan alone (nothing is read or written
 * until a button is pressed). A game with an emulator's files but Steam's own DLL, a game with no achievement list, a save path that would put the
 * unlocks inside the game folder: each is one line with the games it concerns and one button that fixes them all, with the same backed-up writes
 * as the single-game buttons (Undo is on every game's page). Nothing here replaces a DLL or writes a file without a second click.
 */

export type BlockerId = 'stub' | 'dll' | 'path' | 'list';
export type Blocker = { id: BlockerId; text: string; fixable: boolean };

const PATH_FIXES = new Set(['Use normal save folder', 'Remove them']);

/** The install the game really runs: the live one, else the first that is not shadowed. */
export function liveInstall(row: Row): Install | undefined {
	return row.installs.find((i) => i.live !== false && !i.shadowed) ?? row.installs[0];
}

const fixesOf = (inst: Install, labels: (l: string) => boolean): Change[] => inst.issues.filter((i) => i.fix && labels(i.fix.label)).flatMap((i) => i.fix!.changes);

/** What keeps this game from saving an unlock (empty: nothing the scan can see). */
export function blockersOf(row: Row): Blocker[] {
	const inst = liveInstall(row);
	if (!inst) return [];
	const out: Blocker[] = [];
	if (inst.stub?.state === 'packed') out.push({ id: 'stub', text: 'The game exe is wrapped in Steam’s copy protection (SteamStub): the emulator DLL cannot run until it is unpacked', fixable: false });
	if (inst.dll?.kind === 'steam') {
		out.push({ id: 'dll', text: 'Steam’s own DLL is still in place, so the emulator is not running and nothing unlocks', fixable: inst.family === 'gbe' && !!inst.settings && !inst.dll.loader });
	} else if (inst.family === 'gbe' && inst.dll?.kind === 'other') {
		out.push({ id: 'dll', text: 'The DLL beside steam_settings is not the plugin’s emulator, so the emulator is not running', fixable: false });
	}
	if (fixesOf(inst, (l) => PATH_FIXES.has(l)).length) out.push({ id: 'path', text: 'The config still holds the template’s example save path: unlocks would be saved inside the game folder', fixable: true });
	if (inst.family === 'gbe' && inst.settings && !inst.has_achievements) {
		// a game without achievements on Steam misses nothing
		if (!inst.no_achievements) out.push({ id: 'list', text: 'No achievement list (steam_settings/achievements.json): nothing can unlock', fixable: !!getOverride(row.appid) });
	}
	return out;
}

export const TITLES: Record<BlockerId, { title: string; hint: string; action?: string }> = {
	dll: { title: 'Steam’s own DLL is still in place', hint: 'The emulator’s files are there, but the game loads Steam’s original DLL, so no unlock is ever saved.', action: 'Replace The DLL' },
	list: { title: 'No achievement list', hint: 'The emulator only unlocks what steam_settings/achievements.json names. Needs the game’s Steam match.', action: 'Add The Lists' },
	path: { title: 'Unlocks would save inside the game folder', hint: 'The template’s example save path is still in the config; removing it brings back the normal save folder.', action: 'Fix The Save Paths' },
	stub: { title: 'Wrapped in Steam’s copy protection', hint: 'Open the game’s page: its Emulator widget can unpack the exe.' },
};

const go = (appid: number) => (globalThis as any).SteamUIStore?.Navigate?.(`/library/app/${appid}`);

export type Result = { done: number; failed: string[] };

export async function runFixPaths(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`Save paths: ${i + 1} of ${rows.length}…`);
		const inst = liveInstall(rows[i]);
		const changes = inst ? fixesOf(inst, (l) => PATH_FIXES.has(l)) : [];
		const r = await applyChanges(changes);
		if (r.ok) res.done++;
		else res.failed.push(`${rows[i].name} (${r.failed[0]?.error ?? 'could not write'})`);
		await scanGame(rows[i].appid);
	}
	return res;
}

export async function runAddLists(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`Achievement lists: ${i + 1} of ${rows.length} (${rows[i].name})…`);
		const inst = liveInstall(rows[i]);
		const real = getOverride(rows[i].appid);
		if (!inst?.settings || !real) {
			res.failed.push(`${rows[i].name} (no Steam match)`);
			continue;
		}
		const r = await addAchievements(real, inst.settings);
		if (!r.ok) {
			res.failed.push(`${rows[i].name} (${r.error ?? 'Steam lists none'})`);
			continue;
		}
		if (r.icons?.length) await addIcons(inst.settings, r.icons, () => undefined);
		res.done++;
		await scanGame(rows[i].appid);
	}
	return res;
}

export async function runReplaceDlls(rows: Row[], onProgress: (m: string) => void): Promise<Result> {
	const res: Result = { done: 0, failed: [] };
	onProgress('Getting the emulator…');
	let rel = cachedRelease();
	if (!rel?.downloaded) {
		await checkRelease();
		const d = await downloadRelease();
		if (!d.ok) return { done: 0, failed: [d.error ?? 'Could not download the emulator.'] };
		rel = cachedRelease();
	}
	if (!rel?.tag || !rel.downloaded) return { done: 0, failed: ['The emulator is not downloaded yet.'] };
	for (let i = 0; i < rows.length; i++) {
		onProgress(`DLLs: ${i + 1} of ${rows.length} (${rows[i].name})…`);
		const inst = liveInstall(rows[i]);
		if (!inst?.dll) continue;
		const r = await replaceDll(inst.dll.path, rel.tag);
		if (!r.ok) {
			res.failed.push(`${rows[i].name} (${r.error ?? 'could not replace the DLL'})`);
			continue;
		}
		res.done++;
		// the original DLL is now a backup beside it: the interfaces file can be made from it
		const row = await scanGame(rows[i].appid);
		const after = row && liveInstall(row);
		const ifaces = after ? fixesOf(after, (l) => l === 'Create it') : [];
		if (ifaces.length) await applyChanges(ifaces);
		await scanGame(rows[i].appid);
	}
	return res;
}

export function AchievementCheck({ rows }: { rows: Row[] }) {
	const [armed, setArmed] = useState<BlockerId | null>(null);
	const [busy, setBusy] = useState('');
	const [msg, setMsg] = useState('');
	const withBlockers = rows.map((r) => ({ row: r, list: blockersOf(r) }));
	const blocked = withBlockers.filter((x) => x.list.length);
	const ready = rows.length - blocked.length;
	const order: BlockerId[] = ['dll', 'list', 'path', 'stub'];
	const groups = order.map((id) => ({ id, items: withBlockers.filter((x) => x.list.some((b) => b.id === id)) })).filter((g) => g.items.length);

	const run = async (id: BlockerId) => {
		if (armed !== id) {
			setArmed(id);
			setTimeout(() => setArmed((a) => (a === id ? null : a)), 4000);
			return;
		}
		setArmed(null);
		const todo = groups
			.find((g) => g.id === id)!
			.items.filter((x) => x.list.find((b) => b.id === id)?.fixable)
			.map((x) => x.row);
		if (!todo.length) return;
		setMsg('');
		const on = (m: string) => setBusy(m);
		let r: Result;
		try {
			r = id === 'dll' ? await runReplaceDlls(todo, on) : id === 'list' ? await runAddLists(todo, on) : await runFixPaths(todo, on);
		} catch (e) {
			r = { done: 0, failed: [String((e as Error)?.message ?? e)] };
		}
		setBusy('');
		const what = id === 'dll' ? 'DLL' : id === 'list' ? 'list' : 'save path';
		setMsg(`${r.done} ${what}${r.done === 1 ? '' : 's'} done${r.failed.length ? `; not done: ${r.failed.slice(0, 6).join('; ')}${r.failed.length > 6 ? ` and ${r.failed.length - 6} more` : ''}` : ''}. Every changed file is kept as a .gpe-bak; Undo is on each game’s page.`);
	};

	if (!rows.length) return null;
	return (
		<div className="gpe-emu-card" style={{ margin: '8px 4px' }}>
			<div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
				<span style={{ fontWeight: 600 }}>Achievement check</span>
				<span className={`gpe-emu-status ${blocked.length ? 'diff' : 'ok'}`} style={{ marginLeft: 0 }}>
					{blocked.length ? `${blocked.length} cannot save unlocks yet` : 'every game can save unlocks'}
				</span>
				<Muted style={{ flex: 1, minWidth: 200 }}>
					{ready} of {rows.length} games have everything the scan can check (an emulator DLL, an achievement list, a sane save path).
				</Muted>
			</div>
			{groups.map((g) => {
				const t = TITLES[g.id];
				const fixable = g.items.filter((x) => x.list.find((b) => b.id === g.id)?.fixable);
				return (
					<div key={g.id} style={{ borderTop: '1px solid rgba(255,255,255,.07)', marginTop: 10, paddingTop: 8 }}>
						<div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
							<b style={{ fontSize: 13 }}>{t.title}</b>
							<span style={{ opacity: 0.6, fontSize: 12 }}>
								{g.items.length} game{g.items.length === 1 ? '' : 's'}
							</span>
							<span style={{ flex: 1 }} />
							{t.action && fixable.length > 0 && (
								<Btn tone={armed === g.id ? 'amber' : undefined} disabled={!!busy} onClick={() => void run(g.id)} title={t.hint}>
									{busy ? 'Working…' : armed === g.id ? `${t.action} in ${fixable.length}? Click again` : `${t.action} (${fixable.length})`}
								</Btn>
							)}
						</div>
						<Muted style={{ margin: '2px 0 4px' }}>{t.hint}</Muted>
						<Drop className="gpe-drop-s" head="Show the games">
							<div className="gpe-emu-previewlist">
								{g.items.map((x) => {
									const b = x.list.find((y) => y.id === g.id)!;
									return (
										<div key={x.row.appid} style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '2px 0' }} title={b.text}>
											<a style={{ cursor: 'pointer' }} onClick={() => go(x.row.appid)}>
												{x.row.name}
											</a>
											<span style={{ opacity: 0.55, fontSize: 11 }}>{b.fixable ? '' : g.id === 'list' ? 'needs a Steam match first' : 'fix it on the game’s page'}</span>
										</div>
									);
								})}
							</div>
						</Drop>
					</div>
				);
			})}
			{(busy || msg) && <Muted style={{ marginTop: 8 }}>{busy || msg}</Muted>}
		</div>
	);
}
