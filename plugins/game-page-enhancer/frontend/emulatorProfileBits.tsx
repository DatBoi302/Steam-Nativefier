import { useEffect, useState } from 'react';
import { asJson } from './bridge';
import { applyChanges, mySteamIds, planFor, scanGame, type PlanItem } from './emulators';
import { getEmuProfile, type EmuProfile } from './prefs';
import { useUi, type Ui } from './settingsKit';

type Diff = Array<{ row: import('./emulators').Row; what: string[]; fams: import('./emulators').Family[] }>;

/** Pieces of the Emulators pages that were the emulator profile window: the profile's picture, one setting row and the Apply-to-games button. */

export const PIN = (
	<svg viewBox="0 0 24 24">
		<path d="M9 3h6l-1 6 3 3.2V15H7v-2.8L10 9z" />
		<path d="M12 15v6" />
	</svg>
);

// ---- the user's picture --------------------------------------------------------------------------------------------------------------

async function steamAvatarUrl(): Promise<string | null> {
	const me = mySteamIds();
	const fs = (globalThis as any).friendStore;
	for (const id of me ? [Number(me.accountid), me.accountid] : []) {
		try {
			const per = fs?.GetFriendState?.(id)?.persona;
			const u = per?.avatar_url_full || per?.avatar_url_medium;
			if (u) return String(u);
		} catch {
			/* try the next */
		}
	}
	try {
		const users = (await (globalThis as any).SteamClient?.User?.GetLoginUsers?.()) as Array<{ avatarUrl?: string; rtLastLogin?: number }> | undefined;
		if (users?.length) return ((me && users.find((u) => u.avatarUrl?.includes(me.id64))) || [...users].sort((a, b) => (b.rtLastLogin ?? 0) - (a.rtLastLogin ?? 0))[0])?.avatarUrl ?? null;
	} catch {
		/* none */
	}
	return null;
}

/** The picture the profile will give games: Steam's, or the chosen file; null when the profile leaves it alone. */
function useAvatar(p: EmuProfile): string | null {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		let dead = false;
		void (async () => {
			let u: string | null = null;
			if (p.avatarMode === 'steam') u = await steamAvatarUrl();
			else if (p.avatarMode === 'file' && p.avatarFile.trim()) {
				const r = asJson<{ ok: boolean; mime?: string; b64?: string }>(await backend.read_picture_file(p.avatarFile.trim()));
				u = r.ok && r.b64 ? `data:${r.mime};base64,${r.b64}` : null;
			}
			if (!dead) setUrl(u);
		})();
		return () => void (dead = true);
	}, [p.avatarMode, p.avatarFile]);
	return url;
}

/** The profile's picture (or the first letter of the name when it has none): the same one on the Emulators page and in the summary. */
export function ProfileAvatar({ p, cls = '' }: { p: EmuProfile; cls?: string }) {
	const url = useAvatar(p);
	const nm = p.username.trim() || 'P';
	return <div className={`gs-av ${cls}`}>{url ? <img src={url} alt="" draggable={false} /> : nm[0].toUpperCase()}</div>;
}

// ---- shared bits of the Emulators pages ----------------------------------------------------------------------------------------

export const unique = <T,>(a: T[]) => [...new Set(a)];
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Footer button: previews nothing itself; the confirm text says what happens, then every differing game is written (backups first). */
export function ApplyAll({ list, ask, label, idle, plain }: { list: Diff; ask: Ui['ask']; label?: string; idle?: boolean; plain?: boolean }) {
	const ui = useUi();
	const [busy, setBusy] = useState('');
	if (!list.length && !idle) return null;
	const run = async () => {
		if (!list.length) return;
		if (!(await ask({ title: `Apply the profile to ${list.length} game${list.length === 1 ? '' : 's'}?`, text: 'Their emulator files are changed to match the profile. Each file is copied to .gpe-bak first; every game’s page has Undo.', ok: `Apply to ${list.length}` }))) return;
		const p = getEmuProfile();
		let files = 0;
		let failed = 0;
		for (let i = 0; i < list.length; i++) {
			setBusy(`Writing ${i + 1} of ${list.length}…`);
			try {
				const items: PlanItem[] = (await planFor(list[i].row.dir, undefined, p)).filter((x) => x.changes.length);
				const res = await applyChanges(items.flatMap((x) => x.changes));
				files += res.written.length;
				failed += res.failed.length;
				await scanGame(list[i].row.appid);
			} catch {
				failed++; // the backend starts again after a reload: the other games still get their turn
			}
		}
		setBusy('');
		ui.saved(`Updated ${files} file${files === 1 ? '' : 's'}${failed ? `, ${failed} could not be written` : ''}`);
	};
	return (
		<button type="button" className={`gs-btn ${plain ? '' : 'pri'}`} disabled={!!busy || !list.length} onClick={() => void run()}>
			{busy || label || `Apply To ${list.length} Game${list.length === 1 ? '' : 's'}…`}
		</button>
	);
}
