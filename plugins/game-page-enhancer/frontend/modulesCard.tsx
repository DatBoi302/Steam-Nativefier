import { useCallback, useEffect, useRef, useState } from 'react';
import { breaks } from './diag/breaks';
import { asJson } from './bridge';
import { checkRelease, downloadRelease, steamlessDownload } from './emulators';
import { Sw, useUi } from './settingsKit';
import { getUpdateChecks, setUpdateChecks } from './prefs';
import { checkUpdates, getUpdateState, restartSteam, skipUpdate, subscribeUpdates, unskipUpdate, updateModule, updatePlugin, UPD_NAMES, type UpdId, type UpdItem } from './updates';
import { BrandOnce } from './brandIcon';
import { openInBrowser } from './openLink';
import { installStylizerZip } from './stylizerSettings';
import { LEGENDARY_NAME, MODULE_NAMES, mb, type ModuleId } from './moduleNames';
import { PLUGIN_VERSION } from './prefs';
import { cometReady, cometService, downloadComet, downloadLegendary } from './epicModule';
import { Fold } from './ui';
import { Sym, SYMBOLS } from './symbols';


/** One line drawing per module (24 x 24): a tape, a chip, a download, an opened box. */
const GLYPH: Record<string, string> = {
	stylizer: 'M3 6h18v12H3zM7 15l1.5-3h7l1.5 3M9 9.5h.01M15 9.5h.01',
	gbe: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
	legendary: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14',
	comet: 'M14.500 4.500l1.700 3.500 3.800.6-2.800 2.700.7 3.800-3.400-1.800-3.400 1.800.7-3.800L9 8.600l3.800-.6zM9.500 14.500 4 20M7 11.500l-3 3',
	unpacker: 'M4 9l8-5 8 5v8l-8 4-8-4zM4 9l8 4 8-4M12 13v8',
};

/**
 * Settings → Backup & about → Modules: the optional downloads in one place (install / remove). Remove deletes only that
 * module's program folder (backend/modules.lua names each one exactly); saved covers, originals, snapshots, backups and
 * sounds are never touched. "Pretend no modules" makes every module report "not installed" to see the plugin as a new user does.
 */

type Mod = { id: ModuleId | 'legendary' | 'comet'; installed: boolean; version?: string; bytes?: number; download?: number; unpacked?: number; need?: boolean; service?: string };
type List = { ok: boolean; pretend_fresh?: boolean; modules?: Mod[]; error?: string };

const INFO: Record<ModuleId | 'legendary' | 'comet', { name: string; /** in the row */ sub: string; /** when opened */ text: string; keeps: string }> = {
	stylizer: {
		name: MODULE_NAMES.stylizer,
		sub: 'Covers that look like VHS tape boxes',
		text: 'Makes a tape box out of any picture. You find it under Change Artwork in a game’s menu.',
		keeps: 'Your covers and original pictures stay.',
	},
	gbe: {
		name: MODULE_NAMES.gbe,
		sub: 'Steam features for non-Steam games',
		text: 'Gives a game achievements, the overlay and its own profile. It is copied into a game only when you ask for it.',
		keeps: 'Games that use it keep working, with their backups.',
	},
	legendary: {
		name: LEGENDARY_NAME,
		sub: 'Epic games without the Epic launcher',
		text: 'Downloads, updates and starts your Epic games from inside Steam. A free program (GPL-3.0) from its official project, checked before it is used.',
		keeps: 'Installed games and your saves stay.',
	},
	comet: {
		name: 'GOG achievements: Comet',
		sub: 'GOG achievements without GOG Galaxy',
		text: 'Lets GOG games unlock achievements on your account. A free program (Apache-2.0) from its official project, checked before it is used. Windows may ask once for permission.',
		keeps: 'Achievements you earned stay in your GOG account.',
	},
	steamless: {
		name: MODULE_NAMES.steamless,
		sub: 'For games the Steam API module cannot load in',
		text: 'Takes the copy-protection wrapper off a game’s exe, so the Steam API module can load.',
		keeps: 'Unpacked games and their backups stay.',
	},
};

/** The release page of each module (the same repositories the update check reads). */
const RELEASES: Record<string, string> = {
	plugin: 'https://github.com/DatBoi302/Steam-Nativefier/releases',
	stylizer: 'https://github.com/DatBoi302/Steam-VHS/releases',
	gbe: 'https://github.com/Detanup01/gbe_fork/releases',
	legendary: 'https://github.com/legendary-gl/legendary/releases',
	comet: 'https://github.com/imLinguin/comet/releases',
	steamless: 'https://github.com/atom0s/Steamless/releases',
};

/** What stands at the end of a row: a word and its colour. */
function stateOf(it: UpdItem | undefined): [text: string, tone: 'ok' | 'new' | ''] {
	if (it?.restart) return ['Restart to finish', 'new'];
	if (it?.update) return it.skipped ? [`${it.latest} skipped`, ''] : [`${it.latest} is out`, 'new'];
	if (it?.why === 'offline') return ['Could not check', ''];
	return [it?.latest && !it.pinned ? 'Up to date' : 'Installed', 'ok'];
}

export function ModulesCard() {
	const ui = useUi();
	const [openId, setOpenId] = useState('');
	const [bursts, setBursts] = useState(0); // the plugin's icon comes apart as its line opens
	const [list, setList] = useState<List | null>(null);
	const [busy, setBusy] = useState('');
	const [msg, setMsg] = useState('');
	const [deaf, setDeaf] = useState(false); // the backend does not answer: said here, or the modules would only be missing
	const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const gone = useRef(false);
	const refresh = useCallback(async () => {
		clearTimeout(again.current);
		const late = setTimeout((): void => void (!gone.current && setDeaf(true)), 6000);
		try {
			const r = asJson<List>(await backend.modules_list());
			if (gone.current) return;
			setList(r);
			setDeaf(false);
		} catch {
			if (gone.current) return;
			setDeaf(true);
			clearTimeout(again.current);
			again.current = setTimeout((): void => void refresh(), 5000); // comes back by itself when the backend does
		} finally {
			clearTimeout(late);
		}
	}, []);
	useEffect(() => {
		gone.current = false;
		void refresh();
		return () => {
			gone.current = true;
			clearTimeout(again.current);
		};
	}, [refresh]);
	const mute = deaf && !breaks.noanswer;
	const [upd, setUpd] = useState(getUpdateState());
	const [auto, setAuto] = useState(getUpdateChecks());
	useEffect(() => {
		const off = subscribeUpdates(() => setUpd(getUpdateState()));
		void checkUpdates(false, false); // the backend's cached answer (6 h), no toast
		return off;
	}, []);

	const run = async (id: string, fn: () => Promise<string>) => {
		setBusy(id);
		setMsg('');
		try {
			setMsg(await fn());
		} catch (e) {
			setMsg(String(e));
		} finally {
			setBusy('');
			await refresh();
			void checkRelease().catch(() => {}); // the emulator pages read "downloaded" from here
		}
	};

	/** After the download, and behind "Allow": the Windows permission where it is needed, then GOG's files, so the first game does not wait. */
	const allowComet = async () => {
		const c = asJson<{ service?: string; signedIn?: boolean }>(await backend.comet_module('module'));
		if (c.service === 'none') {
			setMsg('Windows asks for permission once: games look for Comet through a small Windows service.');
			const no = await cometService(true);
			if (no) return `${no} Comet is installed, but games cannot find it yet: press Allow to try again.`;
		}
		if (c.signedIn) void cometReady();
		return `${INFO.comet.name} is ready.`;
	};

	const install = (m: Mod): void => {
		if (m.id === 'stylizer') return void installStylizerZip().then((t) => (setMsg(t), void refresh())); // its own page, with the download, is cut
		void run(m.id, async () => {
			if (m.id === 'comet') {
				const c = await downloadComet((p) => setMsg(`Downloading ${p}%`));
				return c.ok ? allowComet() : c.error ?? 'Download failed.';
			}
			const r = m.id === 'legendary' ? await downloadLegendary((p) => setMsg(`Downloading ${p}%`)) : m.id === 'gbe' ? await downloadRelease() : await steamlessDownload();
			return r.ok ? `${INFO[m.id].name} installed.` : r.error ?? 'Download failed.';
		});
	};

	const doUpdate = (id: UpdId) => {
		void run(id, async () => {
			if (id === 'plugin') {
				const r = await updatePlugin(setMsg);
				if (!r.ok) return r.error ?? 'The update did not work.';
				void checkUpdates(true, false);
				const yes = await ui.ask({ title: 'Restart Steam now?', text: `${UPD_NAMES.plugin} ${r.version ?? ''} is installed. Steam has to restart to use it. Cancel to restart later; your settings, covers and downloads are untouched.`, ok: 'Restart' });
				if (yes) restartSteam();
				return yes ? 'Restarting Steam…' : `${UPD_NAMES.plugin} ${r.version ?? ''} is installed. It runs after the next Steam restart.`;
			}
			const r = await updateModule(id, setMsg);
			await checkUpdates(true, false);
			return r.ok ? `${UPD_NAMES[id]} updated.` : r.error ?? 'The update did not work.';
		});
	};

	const remove = async (m: Mod) => {
		const i = INFO[m.id];
		if (!(await ui.ask({ title: `Remove ${i.name}?`, text: `Deletes its program files${m.bytes ? ` (${mb(m.bytes)})` : ''}. ${i.keeps} You can install it again any time.`, ok: 'Remove', danger: true }))) return;
		void run(m.id, async () => {
			const r = asJson<{ ok: boolean; error?: string }>(await backend.module_remove(m.id));
			if (r.ok && m.service === 'ours') {
				setMsg('Windows asks for permission to take the small service away as well.');
				const no = await cometService(false);
				if (no) return `${i.name} removed. ${no} Its Windows service is still there; it does nothing on its own.`;
			}
			return r.ok ? `${i.name} removed. ${i.keeps}` : r.error ?? 'Could not remove it.';
		});
	};

	if (list && !list.ok) return <p className="gwm-err">{list.error}</p>;
	const fresh = !!list?.pretend_fresh;
	const ids: UpdId[] = ['plugin', ...((list?.modules ?? []).map((m) => m.id).filter((x) => x !== 'legendary' && x !== 'comet') as UpdId[])];
	const pending = ids.filter((id) => upd.items[id]?.update && !upd.items[id]?.skipped && !upd.items[id]?.restart);
	const restart = ids.some((id) => upd.items[id]?.restart);
	const updateAll = (): void =>
		void run('all', async () => {
			let n = 0;
			for (const id of pending) {
				const r = await updateModule(id as Exclude<UpdId, 'plugin'>, setMsg).catch((): { ok: boolean } => ({ ok: false }));
				if (r.ok) n++;
			}
			await checkUpdates(true, false);
			return `${n} of ${pending.length} updated.`;
		});
	const plugin = upd.items.plugin;
	const rows: Array<{ id: string; name: string; sub: string; text: string; keeps: string; ver: string; size: string; mod?: Mod; item?: UpdItem }> = [
		{ id: 'plugin', name: UPD_NAMES.plugin, sub: 'This plugin', text: 'Game pages, stores, artwork and everything else in this window.', keeps: 'An update never touches your settings, covers or downloads.', ver: upd.current || plugin?.installed || PLUGIN_VERSION, size: '', item: plugin },
		...(list?.modules ?? []).flatMap((x) => {
			const i = INFO[x.id];
			if (!i) return [];
			const down = x.id === 'steamless' ? '<1 MB' : mb(x.download);
			return [{ id: x.id, ...i, ver: x.installed ? (x.version ?? '').replace(/^release-/, '').replace(/_/g, '-') : '', size: x.installed ? mb(x.bytes) : down, mod: x, item: x.id === 'legendary' || x.id === 'comet' ? undefined : upd.items[x.id] }];
		}),
	];
	return (
		<div className="gwm">
			<div className="gwm-bar">
				<h2>Modules</h2>
				<span className="gwm-msg" role="status" data-tip={!mute && msg.length > 70 ? msg : undefined}>{mute ? 'The plugin is not answering. Restart Steam if this stays.' : msg}</span>
				{pending.length > 0 && (
					<button type="button" className="gs-btn sm pri" disabled={!!busy} onClick={updateAll}>
						Update All
					</button>
				)}
				{(restart || mute) && (
					<button type="button" className="gs-btn sm pri" onClick={restartSteam}>
						Restart Steam
					</button>
				)}
				<span className="gwm-auto">Check for updates automatically</span>
				<Sw on={auto} label="Check for updates automatically" onChange={(v) => (setAuto(v), setUpdateChecks(v))} />
				<button type="button" className={`gs-btn gs-ic gwm-ck ${busy === 'check' ? 'busy' : ''}`} disabled={!!busy} aria-label="Check now" data-tip="Check now" onClick={() => void run('check', async () => ((await checkUpdates(true, false)).ok ? 'Checked just now.' : 'Could not check right now.'))}>
					<Sym name="refresh" />
				</button>
			</div>
			<div className="gwm-list gw-sf">
				{rows.map((r) => {
					const it = r.item;
					const open = openId === r.id;
					const here = !r.mod || r.mod.installed;
					const [word, tone] = here ? (r.mod?.need ? (['Needs permission', 'new'] as const) : stateOf(it)) : (['Not installed', ''] as const);
					const doing = busy === r.id;
					const news = it?.update && it.notes ? it.notes : '';
					const act = doing ? null : !here ? (
						<button type="button" className="gs-btn sm pri" disabled={fresh} data-tip={fresh ? 'Turn off “Pretend no modules” (Developer) first' : undefined} onClick={() => install(r.mod!)}>
							Install
						</button>
					) : it?.restart ? (
						<button type="button" className="gs-btn sm pri" onClick={restartSteam}>
							Restart Steam
						</button>
					) : r.mod?.need ? (
						<button type="button" className="gs-btn sm pri" data-tip="Windows asks once, for a small service games look for" onClick={() => void run(r.id, allowComet)}>
							Allow
						</button>
					) : it?.update && !it.skipped ? (
						<button type="button" className="gs-btn sm pri" onClick={() => doUpdate(r.id as UpdId)}>
							Update
						</button>
					) : null;
					return (
						<div key={r.id} className={`gwm-m gw-line ${open ? 'open' : ''} ${here ? '' : 'off'}`} data-r={`mod-${r.id}`}>
							<div className="gwm-h gw-lh has" onClick={(e) => !(e.target as HTMLElement).closest('.gwm-end button') && (setOpenId(open ? '' : r.id), !open && r.id === 'plugin' && setBursts((n) => n + 1))}>
								<button type="button" className="gwm-tg gw-arr" aria-expanded={open} aria-label={`About ${r.name}`}>
									<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SYMBOLS.fold} /></svg>
								</button>
								<span className="gwm-ic" aria-hidden="true">{r.id === 'plugin' ? <BrandOnce place="modules" burst={bursts} /> : <svg viewBox="0 0 24 24"><path d={GLYPH[r.id] ?? GLYPH.unpacker} /></svg>}</span>
								<b>{r.name}</b>
								<small>{r.sub}</small>
								<span className="gwm-n">{r.ver}</span>
								<span className="gwm-n">{r.size}</span>
								<span className="gwm-end">
									{act ?? (
										<em className={doing ? '' : tone}>
											{!doing && tone === 'ok' && <Sym name="check" size={14} />}
											{doing ? 'Working…' : word}
										</em>
									)}
								</span>
							</div>
							<Fold>
								{open && (
									<div className="gwm-d gw-kids">
										<div className="gwm-tx">
											{news ? <p className="gwm-new"><b>New in {it!.latest}</b> {news}</p> : <p>{r.text}</p>}
											<p className="gwm-kp"><Sym name="shield" size={14} />{r.keeps}</p>
										</div>
										<div className="gwm-act">
											{RELEASES[r.id] && (
												<button type="button" className="gs-btn sm" onClick={(e) => openInBrowser(e as never, RELEASES[r.id])}>
													<Sym name="external" size={14} /> Release Page
												</button>
											)}
											{r.id === 'stylizer' && (
												<button type="button" className="gs-btn sm" disabled={!!busy} onClick={() => void installStylizerZip().then((x) => (setMsg(x), void refresh()))}>
													<Sym name="folder" size={14} /> From A File…
												</button>
											)}
											{it?.update && (
												<button type="button" className="gs-btn sm" disabled={!!busy} onClick={() => (it.skipped ? unskipUpdate : skipUpdate)(r.id as UpdId)}>
													{it.skipped ? 'Offer It Again' : 'Skip This Version'}
												</button>
											)}
											{r.mod?.installed && (
												<button type="button" className="gs-btn sm" disabled={!!busy} onClick={() => void remove(r.mod!)}>
													<Sym name="trash" size={14} /> Remove…
												</button>
											)}
										</div>
									</div>
								)}
							</Fold>
						</div>
					);
				})}
			</div>
		</div>
	);
}
