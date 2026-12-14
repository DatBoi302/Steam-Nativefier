import { useEffect, useState } from 'react';
import { cachedRelease, carryUnlocks, checkRelease, downloadRelease, getRow, notifyEmulatorData, onEmulatorData, replaceDll, saveStatus, scanGame, type Family, type SaveStatus } from './emulators';
import { createSettings } from './emulatorEmpty';
import { Btn, Icon, InfoDot } from './ui';
import { IssueIcon } from './emulatorBits';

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

const FAMILY_LABEL = 'The steam_emu.ini emulator';
const MARK: Record<string, string> = { ok: '✓', warn: '!', todo: '○', info: '·' };

export function SaveStatusLine({ real, shortcut, family, rel, refreshKey }: { real: number; shortcut: number; family?: Family; rel?: string; refreshKey?: unknown }) {
	const [st, setSt] = useState<SaveStatus | null>(null);
	const [tick, setTick] = useState(0);
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	const [armed, setArmed] = useState(false);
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
	const text = st.blocked ? (
		<>
			Unlocks cannot be recorded: {st.blocked === 'no_list' ? 'the achievement list is missing from steam_settings' : 'the emulator’s DLL is not in place'}
		</>
	) : st.target.bogus ? (
		<>
			Unlocks would be saved inside the game folder, in {where}
		</>
	) : st.earned !== undefined ? (
		<>
			Unlocks are saved to {where}
			{inside} · {st.earned} unlocked
		</>
	) : st.elsewhere?.source === 'saved copy' ? (
		<>
			{st.elsewhere.earned} unlocks kept from before; this emulator saves to {where}
		</>
	) : st.elsewhere ? (
		<>
			Unlocks exist in <code title={st.elsewhere.path}>{short(st.elsewhere.path)}</code>, but this emulator saves to {where}
		</>
	) : (
		<>
			Unlocks will be saved to {where}
			{inside} · {st.stub ? 'no unlock recorded yet' : 'nothing there yet'}
		</>
	);
	// an old emulator's unlocks can be copied into the save file this one reads (only when that file does not exist, the old one stays)
	const canCarry = st.family === 'gbe' && !!st.elsewhere && !st.target.bogus && !st.blocked && st.earned === undefined;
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
	// CODEX / RUNE write an empty list at the first start and rewrite it with every unlock they store. Still empty although the game was played
	// well after that (Steam's last-played time, an hour of margin) = this emulator does not record this game's unlocks: say so and offer gbe_fork.
	const played = Number((globalThis as any).appStore?.GetAppOverviewByAppID?.(shortcut)?.rt_last_time_played ?? 0);
	const stuck = !!st.stub && !!st.saved_at && played > st.saved_at + 3600;
	const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
	const dll = getRow(shortcut)?.installs?.find((i) => i.family === 'codex' && (!rel || i.rel === rel) && i.dll && !i.dll.loader)?.dll;
	const toGbe = async () => {
		if (!dll) return;
		if (!armed) {
			setArmed(true);
			setTimeout(() => setArmed(false), 4000);
			return;
		}
		setArmed(false);
		setBusy(true);
		setMsg('Getting the emulator…');
		try {
			let r = cachedRelease();
			if (!r?.downloaded) {
				await checkRelease();
				const d = await downloadRelease();
				if (!d.ok) throw new Error(d.error ?? 'could not download the emulator');
				r = cachedRelease();
			}
			if (!r?.tag || !r.downloaded) throw new Error('the emulator is not downloaded yet');
			const rep = await replaceDll(dll.path, r.tag);
			if (!rep.ok) throw new Error(rep.error ?? 'could not replace the DLL');
			const cs = await createSettings(dll.path, real);
			setMsg(cs.ok ? `Replaced with the emulator ${r.tag} (the old DLL is kept as .gpe-bak). The Set up card that appears finishes the job.` : `Replaced the DLL, but could not create steam_settings: ${cs.error ?? ''}`);
			await scanGame(shortcut);
			notifyEmulatorData();
		} catch (e) {
			setMsg('That did not work: ' + String((e as Error)?.message ?? e));
		}
		setBusy(false);
	};
	const tip = (st.checks ?? []).map((c) => `${MARK[c.state]} ${c.text}`).join('\n');
	const folder = st.dir_exists ? st.target.dir : st.target.dir.replace(/[\\/][^\\/]+$/, '');
	return (
		<>
		<div className={`gpe-emu-save ${stuck ? 'attention' : st.state}`}>
			<span className="gpe-emu-savedot" aria-hidden="true" />
			<span className="gpe-emu-savetext">
				{text}
				{msg && <> · {msg}</>}
			</span>
			<InfoDot text={tip} />
			{canCarry && (
				<Btn className="gpe-emu-fix" disabled={busy} onClick={() => void carry()} title="Copy unlocks to the emulator’s save; the old one stays">
					Copy {st.elsewhere!.earned} unlocks over
				</Btn>
			)}
			<button type="button" className="gpe-emu-savebtn" aria-label="Open the save folder" title={st.dir_exists ? 'Open the save folder' : 'The folder does not exist yet: opens its parent'} onClick={() => openFolder(folder)}>
				<Icon name="folder" size={14} />
			</button>
		</div>
		{stuck && (
			<div className="gpe-emu-issue warn">
				<IssueIcon sev="warn" />
				<span>
					{FAMILY_LABEL} has not recorded a single unlock since it first started on {day(st.saved_at!)}, though the game was last played on {day(played)}. If you earned achievements since, this emulator is not saving them for this game; the plugin's emulator usually does.
				</span>
				{dll && (
					<Btn className="gpe-emu-fix" variant="primary" tone="accent" disabled={busy} onClick={() => void toGbe()} title="Swaps the DLL for the plugin's emulator and creates steam_settings. The old DLL is kept as .gpe-bak; Undo puts it back. Games with Steam DRM or anti-cheat may refuse to start.">
						{armed ? 'Replace? Click again' : 'Replace the DLL'}
					</Btn>
				)}
			</div>
		)}
		</>
	);
};
