import { useCallback, useEffect, useState } from 'react';
import { asJson } from './bridge';
import { checkRelease, downloadRelease, steamlessDownload } from './emulators';
import { SettingRow } from './settings';
import { useNav, useUi } from './settingsKit';
import { Btn } from './ui';

/**
 * Settings → Backup & about → Modules: the optional downloads in one place (install / remove). Remove deletes only that
 * module's program folder (backend/modules.lua names each one exactly); saved covers, originals, snapshots, backups and
 * sounds are never touched. "Pretend no modules" makes every module report "not installed" to see the plugin as a new user does.
 */

type Mod = { id: 'stylizer' | 'gbe' | 'steamless'; installed: boolean; version?: string; bytes?: number };
type List = { ok: boolean; pretend_fresh?: boolean; modules?: Mod[]; error?: string };

const INFO: Record<Mod['id'], { name: string; text: string; keeps: string }> = {
	stylizer: {
		name: 'Stylizer',
		text: 'Makes VHS tape box covers from any picture. About 130 MB download.',
		keeps: 'Covers you applied, saved covers, exports and your original pictures stay.',
	},
	gbe: {
		name: 'Goldberg emulator (gbe_fork)',
		text: 'The emulator DLLs that “Replace DLL” copies into a game. About 20 MB.',
		keeps: 'Games that already use it keep working, and their backups and Undo stay.',
	},
	steamless: {
		name: 'Steamless',
		text: 'Removes the SteamStub wrapper from a game exe. Under 1 MB.',
		keeps: 'Exes it already unpacked, and their backups, stay.',
	},
};

const mb = (b?: number) => (b ? (b < 1048576 ? '<1 MB' : `${Math.round(b / 1048576)} MB`) : '');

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
	return (
		<>
			{(list?.modules ?? []).map((m) => {
				const i = INFO[m.id];
				if (!i) return null;
				const state = busy === m.id ? 'Working…' : m.installed ? ['Installed', m.version, mb(m.bytes)].filter(Boolean).join(' · ') : 'Not installed';
				return (
					<SettingRow key={m.id} label={i.name} description={i.text}>
						<div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
							<span style={{ fontSize: 12, opacity: 0.8 }}>{state}</span>
							{!busy && !m.installed && (
								<Btn variant="primary" disabled={fresh} title={fresh ? 'Turn off “Pretend no modules” first' : undefined} onClick={() => install(m)}>
									Install
								</Btn>
							)}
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
