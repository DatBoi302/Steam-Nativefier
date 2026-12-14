import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { type Install } from './emulators';
import { resolveSteamId3 } from './steamUser';
import { listState, syncList, type ListState } from './achievementLists';
import { clearAchievementCache } from './matchStore';
import { IssueIcon } from './emulatorBits';
import { Btn, Muted, TextInput } from './ui';

/** On the emulator card: a list (or AppID file) that belongs to another game, with the way to replace it after a second click. */
export function ListNotice({ appid, real, install, refreshKey, onMsg, onDone }: { appid: number; real: number; install: Install; refreshKey: unknown; onMsg: (m: string) => void; onDone: () => Promise<unknown> | void }) {
	const [state, setState] = useState<ListState>();
	const [armed, setArmed] = useState(false);
	const [busy, setBusy] = useState(false);
	const dir = install.settings!;
	useEffect(() => {
		let gone = false;
		listState(real, dir)
			.then((s) => !gone && setState(s))
			.catch((): void => {});
		return () => void (gone = true);
	}, [real, dir, refreshKey]);
	useEffect(() => setArmed(false), [real, dir]); // not on a rescan: that would undo the first click while the user reads
	const other = state?.matches === false && !!state.count;
	const file = Array.isArray(state?.appid_files) ? state!.appid_files![0] : undefined;
	if (!other && !file) return null;
	const run = async () => {
		setBusy(true);
		try {
			const r = await syncList(appid, real, dir, 'force');
			onMsg(r.ok ? 'Replaced. The old files are kept beside the new ones (.gpe-bak).' : r.error ?? 'Could not replace the files.');
			setState(await listState(real, dir));
			await onDone();
		} finally {
			setBusy(false);
			setArmed(false);
		}
	};
	const what = [other ? 'the achievement list is for another game' : '', file ? `steam_appid.txt says ${file.value}` : ''].filter(Boolean).join(' and ');
	return (
		<div className="gpe-emu-issues">
			<div className="gpe-emu-issue warn">
				<IssueIcon sev="warn" />
				<span>
					This game is matched to {real}, but {what}
					{install.rel !== '.' && ` (in ${install.rel})`}.
				</span>
				<Btn className="gpe-emu-fix" disabled={busy} onClick={() => (armed ? void run() : setArmed(true))} title="The old files are kept beside the new ones as .gpe-bak">
					{busy ? 'Replacing…' : armed ? 'Yes, replace' : 'Replace…'}
				</Btn>
				{armed && !busy && (
					<Btn className="gpe-emu-fix" onClick={() => setArmed(false)}>
						Cancel
					</Btn>
				)}
			</div>
		</div>
	);
}

type Forget = { ok: boolean; kept?: number; only_here?: number; error?: string };

/** At the bottom of "All settings": forgetting the unlocks the plugin keeps. Two steps and a typed number, never a single click. */
export function ForgetUnlocks({ appid, real }: { appid: number; real: number }) {
	const [info, setInfo] = useState<Forget>();
	const [typed, setTyped] = useState('');
	const [msg, setMsg] = useState('');
	const reset = () => {
		setInfo(undefined);
		setTyped('');
	};
	useEffect(reset, [real]);
	const ask = async (dry: boolean) => asJson<Forget>(await backend.forget_saved_unlocks(real, appid, (await resolveSteamId3()) ?? '', dry));
	const open = async () => {
		setMsg('');
		const r = await ask(true);
		if (!r.ok) return setMsg(r.error ?? 'Could not read the kept unlocks.');
		if (!r.kept) return setMsg('No unlocks are kept for this game.');
		setInfo(r);
	};
	const forget = async () => {
		const r = await ask(false);
		reset();
		clearAchievementCache();
		setMsg(r.ok ? `Forgot ${r.kept} unlock${r.kept === 1 ? '' : 's'}. The files are in the plugin’s trash folder.` : r.error ?? 'Could not forget the unlocks.');
	};
	const n = info?.kept ?? 0;
	const still = n - (info?.only_here ?? 0);
	return (
		<div className="gpe-forget" style={{ marginTop: 18 }}>
			<Muted>Troubleshooting</Muted>
			{!info ? (
				<div style={{ marginTop: 6 }}>
					<Btn onClick={() => void open()}>Forget saved unlocks…</Btn>
				</div>
			) : (
				<div style={{ marginTop: 6 }}>
					<Muted>
						The plugin keeps {n} unlock{n === 1 ? '' : 's'} for this game. {info.only_here ? `${info.only_here} of them ${info.only_here === 1 ? 'exists' : 'exist'} nowhere else and will no longer be shown. ` : ''}
						{still ? `${still} ${still === 1 ? 'is' : 'are'} also in the game’s own save, which is not touched, so ${still === 1 ? 'it comes' : 'they come'} back. ` : ''}Type {n} to confirm.
					</Muted>
					<div className="gpe-emu-bar" style={{ marginTop: 6 }}>
						<div style={{ width: 90 }}>
							<TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={String(n)} />
						</div>
						<Btn disabled={typed.trim() !== String(n)} onClick={() => void forget()}>
							Forget {n} unlock{n === 1 ? '' : 's'}
						</Btn>
						<Btn onClick={reset}>Cancel</Btn>
					</div>
				</div>
			)}
			{msg && <Muted style={{ marginTop: 6 }}>{msg}</Muted>}
		</div>
	);
}
