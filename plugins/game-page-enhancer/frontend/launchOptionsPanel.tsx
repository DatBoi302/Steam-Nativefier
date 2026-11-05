import { useEffect, useRef, useState } from 'react';
import { detectEngines, hasChip, readLaunch, setsFor, toggleChip, writeLaunch, type ChipSet } from './launchOptions';
import { EngineChips } from './launchChips';
import { isGlobalOff, setGlobalOff } from './launchGlobal';
import { getLaunchGlobal, getLaunchGlobalScope } from './prefs';
import { isShortcutApp } from './matchStore';
import { getGameMonitor, setGameMonitor } from './prefs';
import { listMonitors, loadMonitorNames, monitorKey, monitorLabel, type Monitor } from './gameWindow';
import { InfoDot, Muted, Select, TextInput } from './ui';

/**
 * "Launch Options" in a game's Page Settings: the text Steam adds after the game's exe, with one-click chips for the flags the game's engine
 * understands (found from the files in its folder). The text is Steam's own record, so it shows in the game's Properties as well.
 */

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
	useEffect(() => {
		let alive = true;
		setLoaded(false);
		void readLaunch(appid).then(async (cur) => {
			if (!alive) return;
			setOpts(cur.options);
			setSaved(cur.options);
			setSets(setsFor(await detectEngines(cur.folder)));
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
				const next = (isShortcutApp(appid) ? d?.strShortcutLaunchOptions ?? d?.strLaunchOptions : d?.strLaunchOptions) ?? '';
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
		writeLaunch(appid, next);
		setSaved(next);
	};
	return (
		<div>
			<TextInput
				value={opts}
				placeholder={loaded ? 'No launch options' : 'Reading…'}
				spellCheck={false}
				onChange={(e) => setOpts(e.target.value)}
				onBlur={() => commit(opts.trim())}
				onKeyDown={(e) => {
					if (e.key === 'Enter') commit(opts.trim());
				}}
				onClear={() => commit('')}
			/>
			{getLaunchGlobal().trim() !== '' && (
				<div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
					<button
						type="button"
						className={`gpe-toggle ${off ? '' : 'on'}`}
						title="Your global launch options, added while this game launches"
						onClick={() => {
							setGlobalOff(appid, !off);
							setOff(!off);
						}}
					>
						Add the Options for Every Game
					</button>
					<Muted>{getLaunchGlobalScope() === (isShortcutApp(appid) ? 'steam' : 'nonsteam') ? 'Set to apply to the other kind of game only.' : getLaunchGlobal()}</Muted>
				</div>
			)}
			{loaded && sets.length === 1 && sets[0].id === 'generic' && <EngineChips value={opts} onChange={commit} label="Engine not recognised; flags of" />}
			{sets.map((set) => (
				<div key={set.id} style={{ marginTop: 8 }}>
					<Muted style={{ marginBottom: 4 }}>{set.id === 'generic' ? 'Common flags (the game’s engine was not recognised; not every game accepts these)' : `${set.name} flags`}</Muted>
					<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'flex-start' }}>
						{set.chips.map((chip) => (
							<button key={chip.label} type="button" title={`${chip.hint ? chip.hint + ': ' : ''}${chip.words.join(' ')}`} className={`gpe-toggle ${hasChip(opts, chip) ? 'on' : ''}`} onClick={() => commit(toggleChip(opts, chip, set.chips))}>
								{chip.label}
							</button>
						))}
					</div>
				</div>
			))}
			{monitors.length > 1 && (
				<div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
					<Muted style={{ margin: 0, flex: 'none' }}>Open on monitor</Muted>
					<InfoDot text="A few seconds after the game starts, its window is moved to the monitor you pick. Works for windowed and borderless games; 'Wherever Windows puts it' leaves it alone." />
					<div style={{ width: 260, maxWidth: '100%' }}>
						<Select<string>
							label="Open on monitor"
							options={[{ data: '', label: 'Wherever Windows puts it' }, ...monitors.map((m) => ({ data: monitorKey(m), label: monitorLabel(m, monitors) }))]}
							value={mon}
							onChange={(v) => {
								setGameMonitor(appid, v);
								setMon(v);
							}}
						/>
					</div>
				</div>
			)}
		</div>
	);
}
