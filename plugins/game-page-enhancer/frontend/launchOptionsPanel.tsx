import { useEffect, useRef, useState } from 'react';
import { detectEngines, hasChip, joinStore, readLaunch, setsFor, splitStore, toggleChip, writeLaunch, type ChipSet } from './launchOptions';
import { EngineChips } from './launchChips';
import { isGlobalOff, setGlobalOff } from './launchGlobal';
import { getLaunchGlobal, getLaunchGlobalScope } from './prefs';
import { isShortcutApp } from './matchStore';
import { getGameMonitor, setGameMonitor } from './prefs';
import { passesNoOptions } from './importer';
import { listMonitors, loadMonitorNames, monitorKey, monitorLabel, programFolder, type Monitor } from './gameWindow';
import { canLaunchFix, hasLaunchFix, onLaunchFix, setLaunchFix } from './launchFix';
import { InfoDot, Switch, TextInput } from './ui';

/**
 * "Launch Options" in a game's Page Settings: the text Steam adds after the game's exe, with one-click chips for the flags the game's engine
 * understands (found from the files in its folder). The text is Steam's own record, so it shows in the game's Properties as well.
 */

/** The launch fix (launchFix.ts) turned on or off by hand; only there for a game it can do something for. */
function LaunchFix({ appid }: { appid: number }) {
	const [can, setCan] = useState(hasLaunchFix(appid));
	const [on, setOn] = useState(hasLaunchFix(appid));
	const [busy, setBusy] = useState(false);
	const [msg, setMsg] = useState('');
	useEffect(() => {
		let alive = true;
		const see = (): void => setOn(hasLaunchFix(appid));
		setMsg('');
		setCan(hasLaunchFix(appid));
		see();
		void canLaunchFix(appid).then((c) => alive && setCan(c)).catch(() => undefined);
		const off = onLaunchFix(see);
		return () => {
			alive = false;
			off();
		};
	}, [appid]);
	if (!can) return null;
	const turn = async (v: boolean): Promise<void> => {
		setBusy(true);
		setMsg('');
		setMsg(await setLaunchFix(appid, v).catch(() => 'That did not work.'));
		setBusy(false);
	};
	return (
		<>
			<div className="gm-sw" data-gpe-launchfix={on ? 'on' : 'off'}>
				<span className="gm-dot">
					Launch fix
					<InfoDot text="For a game that closes by itself right after starting. A small helper then starts it with its Steam AppID. Your saves come along when you turn it on or off." />
				</span>
				<Switch label="Launch fix" checked={on} disabled={busy} onChange={(v) => void turn(v)} />
			</div>
			{msg && <p className="gm-mut" role="status" style={{ margin: '2px 0 0' }}>{msg}</p>}
		</>
	);
}

export function LaunchOptions({ appid }: { appid: number }) {
	const [opts, setOpts] = useState('');
	const [saved, setSaved] = useState('');
	const [sets, setSets] = useState<ChipSet[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [off, setOff] = useState(isGlobalOff(appid));
	const [monitors, setMonitors] = useState<Monitor[]>([]);
	const [mon, setMon] = useState(getGameMonitor(appid));
	useEffect(() => {
		setMon(getGameMonitor(appid));
		void loadMonitorNames().then(() => listMonitors().then(setMonitors));
	}, [appid]);
	const head = useRef(''); // the words of ours in front of a store game's options: kept, never shown
	useEffect(() => {
		let alive = true;
		setLoaded(false);
		void readLaunch(appid).then(async (cur) => {
			if (!alive) return;
			const own = splitStore(cur.options);
			head.current = own.head;
			setOpts(own.user);
			setSaved(own.user);
			setSets(setsFor(await detectEngines((await programFolder(appid)) || cur.folder)));
			setLoaded(true);
		});
		return () => {
			alive = false;
		};
	}, [appid]);
	// Steam's own Properties window can change the text too: follow it while the box is not being edited
	const live = useRef({ opts: '', saved: '' });
	live.current = { opts, saved };
	useEffect(() => {
		let handle: { unregister?: () => void } | undefined;
		try {
			handle = (globalThis as any).SteamClient?.Apps?.RegisterForAppDetails?.(appid, (d: { strLaunchOptions?: string; strShortcutLaunchOptions?: string }) => {
				const own = splitStore((isShortcutApp(appid) ? d?.strShortcutLaunchOptions ?? d?.strLaunchOptions : d?.strLaunchOptions) ?? '');
				head.current = own.head;
				const next = own.user;
				const cur = live.current;
				if (next !== cur.saved && cur.opts === cur.saved) {
					setOpts(next);
					setSaved(next);
				}
			});
		} catch {
			/* no live updates */
		}
		return () => {
			try {
				handle?.unregister?.();
			} catch {
				/* gone */
			}
		};
	}, [appid]);
	const commit = (next: string) => {
		setOpts(next);
		if (next === saved) return;
		writeLaunch(appid, joinStore(head.current, next));
		setSaved(next);
	};
	const [more, setMore] = useState(false);
	const globalText = getLaunchGlobal().trim();
	const deaf = passesNoOptions(appid);
	const flat = sets.flatMap((set) => set.chips.map((chip) => ({ set, chip })));
	const QUICK = 4;
	const vis = more ? flat : flat.slice(0, QUICK);
	const [hero, setHero] = useState('');
	useEffect(() => {
		let on = true;
		const tryUrl = (u: string) => new Promise<boolean>((ok) => { const i = new Image(); i.onload = () => ok(true); i.onerror = () => ok(false); i.src = u; });
		void (async (): Promise<void> => {
			const base = `https://steamloopback.host/customimages/${appid >>> 0}_hero`;
			for (const u of [base + '.png', base + '.jpg', `https://shared.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`]) if (await tryUrl(u)) return void (on && setHero(u));
		})();
		return () => { on = false; };
	}, [appid]);
	return (
		<div>
			<TextInput
				value={opts}
				placeholder={loaded ? 'Options, e.g. -windowed' : 'Reading…'}
				spellCheck={false}
				onChange={(e) => setOpts(e.target.value)}
				onBlur={() => commit(opts.trim())}
				onKeyDown={(e) => {
					if (e.key === 'Enter') commit(opts.trim());
				}}
				onClear={() => commit('')}
			/>
			{deaf && (
				<p className="gm-mut" style={{ margin: '6px 0 0' }}>
					{deaf === 'epic' ? 'The Epic launcher starts this game and passes nothing on. Set options there: Settings, then this game.' : 'GOG Galaxy starts this game and passes nothing on. Set options there: Manage installation, Configure.'}
				</p>
			)}
			{loaded && sets.length === 1 && sets[0].id === 'generic' && more && <EngineChips value={opts} onChange={commit} label="Engine not recognised; flags of" />}
			{flat.length > 0 && (
				<div className="gm-chips">
					{vis.map(({ set, chip }) => (
						<button key={set.id + chip.label} type="button" title={`${chip.hint ? chip.hint + ': ' : ''}${chip.words.join(' ')}`} className={`gm-chip${hasChip(opts, chip) ? ' on' : ''}`} aria-pressed={hasChip(opts, chip)} onClick={() => commit(toggleChip(opts, chip, set.chips))}>
							{hasChip(opts, chip) ? '✓ ' : ''}
							{chip.label}
						</button>
					))}
					{flat.length > QUICK && (
						<button type="button" className="gm-lk" onClick={() => setMore((m) => !m)}>
							{more ? 'Fewer' : `More (${flat.length - QUICK})`}
						</button>
					)}
				</div>
			)}
			{monitors.length > 1 && (
				<>
					<p className="gm-mut gm-dot" style={{ margin: '12px 0 0' }}>
						Open on
						<InfoDot text="A few seconds after the game starts, its window is moved to the monitor you pick. Works for windowed and borderless games; 'Windows Decides' leaves it alone." />
					</p>
					<span className="gm-mons" role="radiogroup" aria-label="Open on monitor">
						{[{ k: '', t: 'Windows Decides' }, ...monitors.map((m) => ({ k: monitorKey(m), t: monitorLabel(m, monitors) }))].map((o, i) => (
							<button
								key={o.k || 'auto'}
								type="button"
								role="radio"
								aria-checked={mon === o.k}
								className={`gm-mon${mon === o.k ? ' on' : ''}`}
								onClick={() => {
									setGameMonitor(appid, o.k);
									setMon(o.k);
								}}
							>
								<span className="gm-scr" style={i === 0 && hero ? { backgroundImage: `url(${hero})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
									{i === 0 ? '' : i}
								</span>
								<span className="gm-one">{o.t.replace(' monitor', '')}</span>
							</button>
						))}
					</span>
				</>
			)}
			<div className="gm-sw" style={{ marginTop: 10 }}>
				<span title="Your global launch options, added while this game launches">Add my options for every game</span>
				{globalText ? (
					<Switch label="Add my options for every game" checked={!off} onChange={(v) => (setGlobalOff(appid, !v), setOff(!v))} />
				) : (
					<button type="button" className="gm-lk" onClick={() => void import('./settingsWindow').then((m) => m.openSettingsWindow('steam.launch'))}>
						Set Them
					</button>
				)}
			</div>
			{globalText && <p className="gm-mut" style={{ margin: '2px 0 0' }}>{getLaunchGlobalScope() === (isShortcutApp(appid) ? 'steam' : 'nonsteam') ? 'Set to apply to the other kind of game only.' : globalText}</p>}
			{isShortcutApp(appid) && <LaunchFix appid={appid} />}
		</div>
	);
}
