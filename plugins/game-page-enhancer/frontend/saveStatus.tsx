import { useEffect, useState } from 'react';
import { carryUnlocks, getRow, notifyEmulatorData, onEmulatorData, saveStatus, type Family, type SaveStatus } from './emulators';
import { Btn, Icon, InfoDot } from './ui';

/**
 * "Unlocks are saved to ..." under the live emulator card and at the top of the Achievements location panel: where the emulator behind
 * this game writes its unlocks (worked out from its own config), whether that is where this plugin reads them, and the short checklist
 * behind it (DLL in place, achievement list there, save path sane, save file written) as the info dot's text.
 */

const sc = () => (globalThis as any).SteamClient;

function openFolder(path: string) {
	try {
		sc().System.OpenLocalDirectoryInSystemExplorer(path.replace(/\//g, '\\'));
	} catch (e) {
		console.warn('[GamePageEnhancer] could not open ' + path + ': ' + String(e));
	}
}

/** `...\GSE Saves\2929250`: the last three segments. */
const short = (p: string) => {
	const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
	return parts.length > 3 ? '…\\' + parts.slice(-3).join('\\') : parts.join('\\');
};

const MARK: Record<string, string> = { ok: '✓', warn: '!', todo: '○', info: '·' };

export function SaveStatusLine({ real, shortcut, family, rel, refreshKey }: { real: number; shortcut: number; family?: Family; rel?: string; refreshKey?: unknown }) {
	const [st, setSt] = useState<SaveStatus | null>(null);
	const [tick, setTick] = useState(0);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	// any fix / rescan of the game's emulator (here or in the other widget showing this line) re-reads the status
	useEffect(() => onEmulatorData(() => setTick((n) => n + 1)), []);
	useEffect(() => {
		let dead = false;
		const dir = getRow(shortcut)?.dir;
		if (!dir || !real) return undefined;
		void saveStatus(real, shortcut, dir)
			.then((r) => !dead && setSt(r))
			.catch(() => undefined);
		return () => {
			dead = true;
		};
	}, [real, shortcut, refreshKey, tick]);
	if (!st?.ok || !st.found || !st.state || st.state === 'unknown' || !st.target) return null;
	// only the install the backend picked as live (another card of the same game shows nothing)
	if ((family && st.family !== family) || (rel && st.rel !== rel)) return null;
	const where = <code title={st.target.dir}>{short(st.target.dir)}</code>;
	// the line always says where unlocks go and what is there; the amber dot (and the checklist behind the info dot) carries the warnings the card
	// already lists above it
	const inside = st.inside_game && !st.target.bogus ? ' (inside the game folder)' : '';
	const text = st.target.bogus ? (
		<>
			Unlocks would be saved inside the game folder, in {where}
		</>
	) : st.earned !== undefined ? (
		<>
			Unlocks are saved to {where}
			{inside} · {st.earned} unlocked
		</>
	) : st.elsewhere ? (
		<>
			Unlocks exist in <code title={st.elsewhere.path}>{short(st.elsewhere.path)}</code>, but this emulator saves to {where}
		</>
	) : (
		<>
			Unlocks will be saved to {where}
			{inside} · nothing there yet
		</>
	);
	// an old emulator's unlocks can be copied into the save file this one reads (only when that file does not exist, the old one stays)
	const canCarry = st.family === 'gbe' && !!st.elsewhere && !st.target.bogus && st.earned === undefined;
	const carry = async () => {
		const dir = getRow(shortcut)?.dir;
		if (!dir) return;
		setBusy(true);
		try {
			const r = await carryUnlocks(real, shortcut, dir);
			setMsg(r.ok ? '' : r.error ?? 'Could not copy the unlocks.'); // on success the line itself now says how many are saved
			setTick((n) => n + 1);
			if (r.ok) notifyEmulatorData(); // the Set up box offers the same copy: it has to drop it at once
		} catch (e) {
			setMsg('That did not work: ' + String(e));
		}
		setBusy(false);
	};
	const tip = (st.checks ?? []).map((c) => `${MARK[c.state]} ${c.text}`).join('\n');
	const folder = st.dir_exists ? st.target.dir : st.target.dir.replace(/[\\/][^\\/]+$/, '');
	return (
		<div className={`gpe-emu-save ${st.state}`}>
			<span className="gpe-emu-savedot" aria-hidden="true" />
			<span className="gpe-emu-savetext">
				{text}
				{msg && <> · {msg}</>}
			</span>
			<InfoDot text={tip} />
			{canCarry && (
				<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void carry()} title={`Copies the ${st.elsewhere!.earned} unlocks into the save file this emulator reads. The old file is not changed.`}>
					Copy {st.elsewhere!.earned} unlocks over
				</Btn>
			)}
			<button type="button" className="gpe-emu-savebtn" aria-label="Open the save folder" title={st.dir_exists ? 'Open the save folder' : 'The folder does not exist yet: opens its parent'} onClick={() => openFolder(folder)}>
				<Icon name="folder" size={14} />
			</button>
		</div>
	);
};
