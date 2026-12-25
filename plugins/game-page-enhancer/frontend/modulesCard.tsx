import { useCallback, useEffect, useState } from 'react';
import { asJson } from './bridge';
import { checkRelease, downloadRelease, steamlessDownload } from './emulators';
import { Sw, useNav, useUi } from './settingsKit';
import { getUpdateChecks, setUpdateChecks } from './prefs';
import { checkUpdates, getUpdateState, restartSteam, skipUpdate, subscribeUpdates, unskipUpdate, updateModule, updatePlugin, UPD_NAMES, type UpdId, type UpdItem } from './updates';
import { BrandLogo } from './brandIcon';
import { openInBrowser } from './openLink';
import { Releases } from './emulatorsTab';
import { installStylizerZip } from './stylizerSettings';
import { LEGENDARY_NAME, MODULE_NAMES, mb, sizeLine, type ModuleId } from './moduleNames';
import { PLUGIN_VERSION } from './prefs';
import { cometReady, cometService, downloadComet, downloadLegendary } from './epicModule';
import { Fold } from './ui';
import { SYMBOLS } from './symbols';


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

const INFO: Record<ModuleId | 'legendary' | 'comet', { name: string; text: string; keeps: string }> = {
	stylizer: {
		name: MODULE_NAMES.stylizer,
		text: 'Makes VHS tape box covers from any picture.',
		keeps: 'Covers you applied, saved covers, exports and your original pictures stay.',
	},
	gbe: {
		name: MODULE_NAMES.gbe,
		text: 'Lets non-Steam games use Steam features such as achievements: “Replace DLL” copies it into a game.',
		keeps: 'Games that already use it keep working, and their backups and Undo stay.',
	},
	legendary: {
		name: LEGENDARY_NAME,
		text: 'Installs Epic games from inside Steam, without the Epic launcher. A separate free program (GPL-3.0), downloaded from its official project and checked before it is used.',
		keeps: 'Games it installed, and your saved games, stay.',
	},
	comet: {
		name: 'GOG achievements: Comet',
		text: 'Lets GOG games that work with it earn achievements without GOG Galaxy. A separate free program (Apache-2.0), downloaded from its official project and checked before it is used. Without GOG Galaxy on this PC, Windows asks once for permission.',
		keeps: 'Achievements you earned are in your GOG account and stay.',
	},
	steamless: {
		name: MODULE_NAMES.steamless,
		text: 'Removes the copy-protection wrapper some game exes have, so the Steam API module can load.',
		keeps: 'Exes it already unpacked, and their backups, stay.',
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

/** One line for the Modules card: what is installed, what is available. */
function updText(it: UpdItem | undefined, installedLabel: string): string {
	if (!it) return installedLabel;
	if (it.restart) return `${installedLabel} · ${it.latest} installed, restart Steam to use it`;
	if (it.update && it.skipped) return `${installedLabel} · ${it.latest} skipped`;
	if (it.update) return `${installedLabel} · ${it.latest} available${it.size ? ` (${mb(it.size)} download)` : ''}`;
	if (it.pinned) return `${installedLabel} · newest release`;
	if (it.latest) return `${installedLabel} · up to date`;
	return it.why === 'none' ? `${installedLabel} · no update info yet` : it.why === 'offline' ? `${installedLabel} · could not check` : installedLabel;
}

export function ModulesCard() {
	const ui = useUi();
	const nav = useNav();
	const [openId, setOpenId] = useState('');
	const [list, setList] = useState<List | null>(null);
	const [busy, setBusy] = useState('');
	const [msg, setMsg] = useState('');
	const refresh = useCallback(async () => {
		try {
			setList(asJson<List>(await backend.modules_list()));
		} catch (e) {
			setList({ ok: false, error: String(e) });
		}
	}, []);
	useEffect(() => void refresh(), [refresh]);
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

	const install = (m: Mod) => {
		if (m.id === 'stylizer') return nav.go('lib.sty'); // the Stylizer's own page has the download progress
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
	const pluginItem = upd.items.plugin;
	const release = (id: string) => RELEASES[id];
	const rows: Array<{ id: string; name: string; text: string; state: string; mod?: Mod; item?: UpdItem; keeps: string; notes?: string }> = [
		{ id: 'plugin', name: UPD_NAMES.plugin, text: 'This plugin: game pages, stores, artwork and everything else in this window.', state: busy === 'plugin' ? 'Working…' : updText(pluginItem, `Version ${upd.current || pluginItem?.installed || PLUGIN_VERSION}`), item: pluginItem, keeps: 'An update replaces only the plugin file; your settings, covers and downloads stay.', notes: pluginItem?.update ? pluginItem.notes : undefined },
		...(list?.modules ?? []).flatMap((m) => {
			const i = INFO[m.id];
			if (!i) return [];
			const onDisk = m.bytes ? `${mb(m.bytes)} on disk` : '';
			const sizes = m.id === 'steamless' ? 'under 1 MB' : sizeLine(m.download, m.installed ? undefined : m.unpacked).replace(/\.$/, '');
			const state = busy === m.id ? 'Working…' : m.installed ? updText(m.id === 'legendary' || m.id === 'comet' ? undefined : upd.items[m.id], [m.need ? 'Needs one Windows permission' : 'Installed', m.version, onDisk].filter(Boolean).join(' · ')) : ['Not Installed', sizes].filter(Boolean).join(', ');
			return [{ id: m.id, name: i.name, text: i.text, state, mod: m, item: m.id === 'legendary' || m.id === 'comet' ? undefined : upd.items[m.id], keeps: i.keeps }];
		}),
	];
	return (
		<div className="gwm">
			<div className="gwm-bar">
				{pending.length > 0 && <b>{pending.length} update{pending.length === 1 ? '' : 's'}</b>}
				{pending.length > 0 && (
					<button type="button" className="gs-btn pri" disabled={!!busy} onClick={updateAll}>
						Update All
					</button>
				)}
				{restart && (
					<button type="button" className="gs-btn pri" onClick={restartSteam}>
						Restart Steam
					</button>
				)}
				<button type="button" className="gs-btn" disabled={!!busy} onClick={() => void run('check', async () => ((await checkUpdates(true, false)).ok ? 'Checked just now.' : 'Could not check right now.'))}>
					{busy === 'check' ? 'Checking…' : 'Check Now'}
				</button>
				<i className="gs-sp" />
				<span className="gwm-auto">Check for updates automatically</span>
				<Sw on={auto} label="Check for updates automatically" onChange={(v) => (setAuto(v), setUpdateChecks(v))} />
			</div>
			{msg && <p className="gwm-msg">{msg}</p>}
			<div className="gwm-list">
				{rows.map((r) => {
					const it = r.item;
					const open = openId === r.id;
					const upBtn = !busy && it?.update && !it.skipped && !it.restart;
					return (
						<div key={r.id} className={`gw-sf gwm-m ${open ? 'open' : ''}`} data-r={`mod-${r.id}`}>
							<div className="gwm-h">
								<button type="button" className="gwm-tg" aria-expanded={open} onClick={() => setOpenId(open ? '' : r.id)}>
									<span className="gwm-ic" aria-hidden="true">{r.id === 'plugin' ? <BrandLogo /> : <svg viewBox="0 0 24 24"><path d={GLYPH[r.id] ?? GLYPH.unpacker} /></svg>}</span>
									<span className="gwm-tx">
										<b>{r.name}</b>
										<small>{r.state}</small>
									</span>
									<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SYMBOLS.fold} /></svg>
								</button>
								{!busy && r.mod && !r.mod.installed && (
									<button type="button" className="gs-btn pri" disabled={fresh} title={fresh ? 'Turn off “Pretend no modules” (Developer) first' : undefined} onClick={() => install(r.mod!)}>
										Install
									</button>
								)}
								{upBtn && (
									<button type="button" className="gs-btn pri" onClick={() => doUpdate(r.id as UpdId)} title={it?.notes || undefined}>
										Update
									</button>
								)}
								{!busy && it?.restart && (
									<button type="button" className="gs-btn pri" onClick={restartSteam}>
										Restart Steam
									</button>
								)}
								{!busy && it?.update && it.skipped && (
									<button type="button" className="gs-btn" onClick={() => unskipUpdate(r.id as UpdId)} title="Offer this version again">
										Unskip
									</button>
								)}
								{!busy && r.mod?.need && (
									<button type="button" className="gs-btn pri" onClick={() => void run(r.id, allowComet)} title="Games look for Comet through a small Windows service. Windows asks once.">
										Allow
									</button>
								)}
								{!busy && r.mod?.installed && (
									<button type="button" className="gs-btn gh" onClick={() => void remove(r.mod!)} title={r.keeps}>
										Remove…
									</button>
								)}
							</div>
							<Fold>
								{open && (
									<div className="gwm-d">
										<section>
											<h4>What It Does</h4>
											<p>{r.text}</p>
											<h4>Removing It</h4>
											<p>{r.mod ? r.keeps : 'The plugin itself cannot be removed from here.'}</p>
											<div className="gwm-act">
												{r.id === 'stylizer' && r.mod?.installed && (
													<>
														<button type="button" className="gs-btn" disabled={!!busy} onClick={() => void installStylizerZip().then((m) => (setMsg(m), void refresh()))}>
															Install From A File…
														</button>
														<button type="button" className="gs-btn gh" onClick={() => nav.go('lib.sty')}>
															Manage The Module
														</button>
													</>
												)}
												{r.id === 'stylizer' && !r.mod?.installed && (
													<button type="button" className="gs-btn" disabled={!!busy} onClick={() => void installStylizerZip().then((m) => (setMsg(m), void refresh()))}>
														Install From A File…
													</button>
												)}
												{!busy && it?.update && !it.skipped && (
													<button type="button" className="gs-btn gh" onClick={() => skipUpdate(r.id as UpdId)} title="Do not offer this version again">
														Skip This Version
													</button>
												)}
												{release(r.id) && (
													<button type="button" className="gs-btn gh" onClick={(e) => openInBrowser(e as never, release(r.id)!)}>
														Release Page
													</button>
												)}
											</div>
										</section>
										<section>
											{r.notes ? (
												<>
													<h4>What’s New In {pluginItem?.latest}</h4>
													<p>{r.notes}</p>
												</>
											) : it?.update && it.notes ? (
												<>
													<h4>What’s New In {it.latest}</h4>
													<p>{it.notes}</p>
												</>
											) : r.id === 'gbe' ? (
												<>
													<h4>Newest Release</h4>
													<Releases detail />
												</>
											) : (
												<>
													<h4>Updates</h4>
													<p>{r.state}.</p>
												</>
											)}
										</section>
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
