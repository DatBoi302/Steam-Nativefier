import { useEffect, useMemo, useState } from 'react';
import { clearNativeAchievements } from './nativeAchievements';
import { openInBrowser } from './openLink';
import { refreshCurrentPage } from './pageWatcher';
import { usePrefTick } from './prefBus';
import { findRetro, hasRetroAccount, refreshRetro, retroError, retroGames, type RetroGame, retroGameUrl, retroLink, retroSystems, setRetroLink } from './retro';
import { Select } from './ui';

/**
 * "Console game" in the page menu's Achievements tab: the user says which console game this shortcut starts (console first, because the site only
 * lists games per console; then a search in that list), and its achievements come from RetroAchievements (retro.ts). Nothing is guessed but the
 * console, from the file the shortcut opens, and that only fills in the field.
 */

/** What a file or a program says about the console; names are the site's own, and one it does not have is simply not filled in. */
const HINTS: [RegExp, RegExp][] = [
	[/\.(z64|n64|v64)\b|project64/i, /^nintendo 64$/i],
	[/\.(rvz|gcm|ciso)\b|dolphin/i, /^gamecube$/i],
	[/\.gba\b|mgba/i, /^game boy advance$/i],
	[/\.gbc\b/i, /^game boy color$/i],
	[/\.gb\b/i, /^game boy$/i],
	[/\.(sfc|smc)\b|snes9x|bsnes/i, /^snes/i],
	[/\.nes\b|mesen|fceux/i, /^nes/i],
	[/\.nds\b|melonds|desmume/i, /^nintendo ds$/i],
	[/\.cso\b|ppsspp/i, /^playstation portable$/i],
	[/pcsx2/i, /^playstation 2$/i],
	[/duckstation/i, /^playstation$/i],
	[/\.(gdi|cdi)\b|flycast/i, /^dreamcast$/i],
	[/\.(md|gen|smd)\b/i, /mega drive/i],
];
let lastSys = 0;

/** The program and start options of a shortcut (Steam answers in its own time; '' when it does not). */
function startLine(appid: number): Promise<string> {
	return new Promise((done) => {
		let h: { unregister?: () => void } | undefined;
		let over = false;
		const end = (s: string): void => {
			if (over) return;
			over = true;
			clearTimeout(t);
			setTimeout(() => h?.unregister?.(), 0);
			done(s);
		};
		const t = setTimeout(() => end(''), 3000);
		h = (globalThis as any).SteamClient?.Apps?.RegisterForAppDetails?.(appid, (d: any) => end(`${d?.strShortcutExe ?? ''} ${d?.strShortcutLaunchOptions ?? d?.strLaunchOptions ?? ''}`));
	});
}

const Pic = ({ src, size }: { src?: string; size: number }) => <img alt="" src={src || undefined} onError={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')} style={{ flex: 'none', width: size, height: size, objectFit: 'cover', borderRadius: 3, background: 'rgba(0,0,0,.3)' }} />;

export function RetroCard({ appid, name, onBack, onChange }: { appid: number; name: string; onBack?: () => void; onChange: () => void }) {
	const tick = usePrefTick();
	const link = retroLink(appid);
	const [edit, setEdit] = useState(false);
	const ready = useMemo(() => hasRetroAccount(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
	const settings = (): void => void import('./settingsWindow').then((m) => m.openSettingsWindow('ach.retro'));
	const set = (g: RetroGame | null, sys = 0, sysName = ''): void => {
		if (!g) clearNativeAchievements(appid);
		setRetroLink(appid, g && { id: g.id, title: g.title, sys, sysName, icon: g.icon || undefined });
		setEdit(false);
		onChange();
		void (g ? refreshRetro(appid, true) : Promise.resolve(false)).then(() => (onChange(), refreshCurrentPage()));
	};
	return (
		<div className="gm-card" data-gpe-retro={link ? 'linked' : ready ? 'pick' : 'account'}>
			<h3>
				Console game
				{link && !edit && <span className="gm-ok">✓ Linked</span>}
			</h3>
			{link && !edit ? (
				<>
					<div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
						<Pic src={link.icon} size={56} />
						<div style={{ minWidth: 0 }}>
							<b>{link.title}</b>
							<p className="gm-mut">{link.sysName}</p>
						</div>
					</div>
					{retroError(link.id) && <p className="gm-mut">{retroError(link.id)}</p>}
					{!ready && <p className="gm-mut">Add your RetroAchievements account to see new unlocks.</p>}
					<div className="gm-btns">
						{ready ? (
							<button type="button" className="gm-btn2" onClick={() => setEdit(true)}>
								Change
							</button>
						) : (
							<button type="button" className="gm-btn2" onClick={settings}>
								Add account
							</button>
						)}
						<button type="button" className="gm-btn2" onClick={(e) => openInBrowser(e, retroGameUrl(link.id))}>
							View online ↗
						</button>
						<button type="button" className="gm-lk" onClick={() => set(null)}>
							Remove
						</button>
					</div>
				</>
			) : !ready ? (
				<>
					<p className="gm-mut">Old console games can have achievements too, from the free site RetroAchievements. Your emulator unlocks them, this page shows them.</p>
					<div className="gm-btns">
						<button type="button" className="gm-btn2" onClick={settings}>
							Add account
						</button>
						{onBack && (
							<button type="button" className="gm-lk" onClick={onBack}>
								Back
							</button>
						)}
					</div>
				</>
			) : (
				<Finder appid={appid} name={name} start={link?.sys} onPick={set} onBack={edit ? () => setEdit(false) : onBack} />
			)}
		</div>
	);
}

const ROWS = 4;
function Finder({ appid, name, start, onPick, onBack }: { appid: number; name: string; start?: number; onPick: (g: RetroGame, sys: number, sysName: string) => void; onBack?: () => void }) {
	const [systems, setSystems] = useState<{ id: number; name: string }[]>([]);
	const [sys, setSys] = useState(start ?? lastSys);
	const [games, setGames] = useState<RetroGame[] | null>(null);
	const [q, setQ] = useState(name.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim());
	const [msg, setMsg] = useState('');
	useEffect(() => {
		let on = true;
		void Promise.all([retroSystems(), start ? '' : startLine(appid)]).then(([r, line]) => {
			if (!on) return;
			if (!r.ok) return setMsg(r.error);
			setSystems(r.data);
			const want = HINTS.find(([file]) => file.test(line))?.[1];
			const hit = want && r.data.find((s) => s.name.split('/').some((n) => want.test(n.trim())));
			if (hit) setSys(hit.id);
		});
		return () => {
			on = false;
		};
	}, [appid, start]);
	useEffect(() => {
		if (!sys) return undefined;
		let on = true;
		setGames(null);
		setMsg('');
		void retroGames(sys).then((r) => on && (r.ok ? setGames(r.data) : setMsg(r.error)));
		return () => {
			on = false;
		};
	}, [sys]);
	const hits = useMemo(() => (games ? findRetro(games, q, ROWS) : []), [games, q]);
	const sysName = systems.find((s) => s.id === sys)?.name ?? '';
	const note = msg || (!sys ? 'Choose the console first.' : !games ? 'Loading its games…' : !q.trim() ? 'Type the name of the game.' : !hits.length ? `No game with achievements found for “${q.trim()}”.` : '');
	return (
		<div className="gm-edit">
			<Select label="Console" options={[...(sys ? [] : [{ data: 0, label: 'Choose the console' }]), ...systems.map((s) => ({ data: s.id, label: s.name }))]} value={sys} onChange={(v) => (setSys(v), (lastSys = v))} disabled={!systems.length} />
			<input className="gm-in" value={q} placeholder="Name of the game" aria-label="Name of the game" onChange={(e) => setQ(e.target.value)} />
			{/* as tall as a full list from the start: nothing moves while typing */}
			<div style={{ minHeight: ROWS * 43 + 2 }}>
				{note ? (
					<p className="gm-mut">{note}</p>
				) : (
					<div className="gpe-suggest" style={{ marginTop: 0 }}>
						{hits.map((g) => (
							<div key={g.id} className="gpe-suggest-row" role="button" tabIndex={0} onClick={() => onPick(g, sys, sysName)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(g, sys, sysName))}>
								<Pic src={g.icon} size={32} />
								<div style={{ flex: 1, minWidth: 0 }}>
									<div title={g.title} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
										{g.title}
									</div>
									<div className="gpe-muted" style={{ fontSize: 11 }}>
										{g.n} achievements
									</div>
								</div>
								<span className="gpe-suggest-action">Use</span>
							</div>
						))}
					</div>
				)}
			</div>
			{onBack && (
				<div className="gm-btns">
					<button type="button" className="gm-lk" onClick={onBack}>
						Back
					</button>
				</div>
			)}
		</div>
	);
}
