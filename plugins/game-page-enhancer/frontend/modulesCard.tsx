import { useCallback, useEffect, useState } from 'react';
import { asJson } from './bridge';
import { checkRelease, downloadRelease, steamlessDownload } from './emulators';
import { SettingRow } from './settings';
import { Sw, useNav, useUi } from './settingsKit';
import { getUpdateChecks, setUpdateChecks } from './prefs';
import { checkUpdates, getUpdateState, restartSteam, skipUpdate, subscribeUpdates, unskipUpdate, updateModule, updatePlugin, UPD_NAMES, type UpdId, type UpdItem } from './updates';
import { Btn } from './ui';
import { MODULE_NAMES, mb, sizeLine, type ModuleId } from './moduleNames';

/**
 * Settings → Backup & about → Modules: the optional downloads in one place (install / remove). Remove deletes only that
 * module's program folder (backend/modules.lua names each one exactly); saved covers, originals, snapshots, backups and
 * sounds are never touched. "Pretend no modules" makes every module report "not installed" to see the plugin as a new user does.
 */

type Mod = { id: ModuleId; installed: boolean; version?: string; bytes?: number; download?: number; unpacked?: number };
type List = { ok: boolean; pretend_fresh?: boolean; modules?: Mod[]; error?: string };

const INFO: Record<ModuleId, { name: string; text: string; keeps: string }> = {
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
	steamless: {
		name: MODULE_NAMES.steamless,
		text: 'Removes the copy-protection wrapper some game exes have, so the Steam API module can load.',
		keeps: 'Exes it already unpacked, and their backups, stay.',
	},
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

	const install = (m: Mod) => {
		if (m.id === 'stylizer') return nav.go('lib', 'stylizer'); // its own card has the download, the zip picker and the progress
		void run(m.id, async () => {
			const r = m.id === 'gbe' ? await downloadRelease() : await steamlessDownload();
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
			return r.ok ? `${i.name} removed. ${i.keeps}` : r.error ?? 'Could not remove it.';
		});
	};

	const pretend = (on: boolean): void => {
		void run('fresh', async () => {
			const r = asJson<{ ok: boolean; on: boolean }>(await backend.modules_pretend_fresh(on));
			return r.on ? 'Every module now shows as not installed. Nothing was deleted.' : 'Modules show as they really are again.';
		});
	};

	if (list && !list.ok) return <div style={{ fontSize: 12, color: '#f09a96' }}>{list.error}</div>;
	const fresh = !!list?.pretend_fresh;
	const updButtons = (id: UpdId) => {
		const it = upd.items[id];
		if (busy) return null;
		if (it?.restart)
			return (
				<Btn variant="primary" onClick={restartSteam}>
					Restart Steam
				</Btn>
			);
		if (!it?.update) return null;
		return it.skipped ? (
			<Btn onClick={() => unskipUpdate(id)} title="Offer this version again">
				Unskip
			</Btn>
		) : (
			<>
				<Btn variant="primary" className="gpe-upd-go" onClick={() => doUpdate(id)} title={it.notes || undefined}>
					Update to {it.latest}
				</Btn>
				<Btn className="gpe-upd-skip" onClick={() => skipUpdate(id)} title="Do not offer this version again">
					Skip this version
				</Btn>
			</>
		);
	};
	const pluginItem = upd.items.plugin;
	return (
		<>
			<SettingRow label={UPD_NAMES.plugin} description={pluginItem?.update && pluginItem.notes ? pluginItem.notes : 'This plugin. An update replaces only the plugin file; your settings, covers and downloads stay.'}>
				<div className="gpe-upd-row" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
					<span style={{ fontSize: 12, opacity: 0.8 }}>{busy === 'plugin' ? 'Working…' : updText(pluginItem, `Version ${upd.current || pluginItem?.installed || ''}`.trim())}</span>
					{updButtons('plugin')}
				</div>
			</SettingRow>
			<SettingRow label="Check for updates" description="Looks for newer versions of the plugin and the modules below, at start and every 6 hours. Nothing is installed without your click.">
				<div className="gpe-upd-row" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
					<Sw
						on={auto}
						label="Check for updates automatically"
						onChange={(v) => {
							setAuto(v);
							setUpdateChecks(v);
						}}
					/>
					<Btn disabled={!!busy} onClick={() => void run('check', async () => ((await checkUpdates(true, false)).ok ? 'Checked just now.' : 'Could not check right now.'))}>
						{busy === 'check' ? 'Checking…' : 'Check now'}
					</Btn>
				</div>
			</SettingRow>
			{(list?.modules ?? []).map((m) => {
				const i = INFO[m.id];
				if (!i) return null;
				const onDisk = m.bytes ? `${mb(m.bytes)} on disk` : '';
				const state = busy === m.id ? 'Working…' : m.installed ? updText(upd.items[m.id], ['Installed', m.version, onDisk].filter(Boolean).join(' · ')) : 'Not installed';
				// the package's own sizes from its live release data (on disk only before install: once installed the measured size shows)
				const sizes = m.id === 'steamless' ? 'Under 1 MB.' : sizeLine(m.download, m.installed ? undefined : m.unpacked);
				return (
					<SettingRow key={m.id} label={i.name} description={`${i.text}${sizes ? ` ${sizes.replace(/\.?$/, '.')}` : ''}`}>
						<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
							<span style={{ fontSize: 12, opacity: 0.8 }}>{state}</span>
							{!busy && !m.installed && (
								<Btn variant="primary" disabled={fresh} title={fresh ? 'Turn off “Pretend no modules” first' : undefined} onClick={() => install(m)}>
									Install
								</Btn>
							)}
							{m.installed && updButtons(m.id)}
							{!busy && m.installed && (
								<Btn tone="red" onClick={() => void remove(m)} title={i.keeps}>
									Remove
								</Btn>
							)}
						</div>
					</SettingRow>
				);
			})}
			<SettingRow label="Pretend no modules are installed" description="For testing: the plugin acts as if it was just installed. Nothing is moved or deleted. Reopen a game page to see it.">
				<Btn disabled={!!busy || !list} onClick={() => pretend(!fresh)}>
					{fresh ? 'Turn off' : 'Turn on'}
				</Btn>
			</SettingRow>
			{msg && <div style={{ fontSize: 12, opacity: 0.7, margin: '2px 0 8px' }}>{msg}</div>}
		</>
	);
}
